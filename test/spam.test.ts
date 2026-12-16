import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { getMessage } from "../src/db";
import { storeInbound } from "../src/inbound";
import { bytes, call, sessionCookie } from "./helpers";

const page = async (path: string, cookie = "") =>
  (await call(path, { headers: { cookie: `${await sessionCookie()}${cookie}` } })).text();
const post = async (path: string, fields: [string, string][] = []) =>
  call(path, {
    method: "POST",
    headers: { cookie: await sessionCookie(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
const receive = (from: string) =>
  storeInbound(
    env,
    bytes(`From: ${from}
To: hello@${env.DOMAIN}
Subject: Cheap watches
Message-ID: <${crypto.randomUUID()}@example.org>
Content-Type: text/plain

Buy now
`),
  );
const folderOf = async (id: string) => (await getMessage(env, id))!.folder;

it("moves a reported message to Spam and sends the sender's next mail there", async () => {
  const id = await receive("Deals <deals@spam.example>");
  const res = await post(`/m/${id}/spam`);
  expect(res.headers.get("location")).toBe("/?folder=inbox");
  expect(await folderOf(id)).toBe("spam");
  expect(await folderOf(await receive("DEALS@spam.example"))).toBe("spam");
  expect(await folderOf(await receive("friend@spam.example"))).toBe("inbox");
});

it("moves it back with Not spam and stops blocking the sender", async () => {
  const id = await receive("news@maybe.example");
  await post(`/m/${id}/spam`);
  const res = await post(`/m/${id}/notspam`);
  expect(res.headers.get("location")).toBe("/?folder=spam");
  expect(await folderOf(id)).toBe("inbox");
  expect(await folderOf(await receive("news@maybe.example"))).toBe("inbox");
});

it("stops blocking the sender when reporting is undone", async () => {
  const id = await receive("oops@fine.example");
  const res = await post(`/m/${id}/spam`);
  const flash = res.headers.get("set-cookie")!.match(/flash=[^;]+/)![0];
  const fields = [...(await page("/", `; ${flash}`)).matchAll(/name="(restore|unblock)" value="([^"]+)"/g)].map(
    (m): [string, string] => [m[1], m[2]],
  );
  await post("/restore", fields);
  expect(await folderOf(id)).toBe("inbox");
  expect(await folderOf(await receive("oops@fine.example"))).toBe("inbox");
});

it("reports and clears selected messages from the list", async () => {
  const a = await receive("a@bulk.example");
  const b = await receive("b@bulk.example");
  await post("/bulk", [["id", a], ["id", b], ["action", "spam"], ["back", "/"]]);
  expect([await folderOf(a), await folderOf(b)]).toEqual(["spam", "spam"]);
  expect(await folderOf(await receive("b@bulk.example"))).toBe("spam");
  await post("/bulk", [["id", a], ["id", b], ["action", "notspam"], ["back", "/?folder=spam"]]);
  expect([await folderOf(a), await folderOf(b)]).toEqual(["inbox", "inbox"]);
  expect(await folderOf(await receive("b@bulk.example"))).toBe("inbox");
});

it("offers Report spam outside Spam and Not spam inside it", async () => {
  const id = await receive("x@ui.example");
  let html = await page(`/m/${id}`);
  expect(html).toContain('href="/?folder=spam"');
  expect(html).toMatch(/data-key="!"[^>]*>\s*Report spam\s*</);
  expect(html).not.toContain(`action="/m/${id}/notspam"`);
  await post(`/m/${id}/spam`);
  html = await page(`/m/${id}`);
  expect(html).toMatch(new RegExp(`action="/m/${id}/notspam">\\s*<button[^>]*>\\s*Not spam\\s*<`));
  expect(html).not.toContain(`action="/m/${id}/spam"`);
});

it("lists blocked senders in Settings and unblocks them", async () => {
  await post(`/m/${await receive("listed@settings.example")}/spam`);
  expect(await page("/settings")).toContain("listed@settings.example");
  await post("/settings/unblock", [["address", "listed@settings.example"]]);
  expect(await page("/settings")).not.toContain("listed@settings.example");
  expect(await folderOf(await receive("listed@settings.example"))).toBe("inbox");
});
