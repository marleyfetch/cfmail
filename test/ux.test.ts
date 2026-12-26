import { env } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vitest";
import { getMessage } from "../src/db";
import { storeInbound } from "../src/inbound";
import { bytes, call, deliver, sessionCookie } from "./helpers";

const ours = (local: string) => `${local}@${env.DOMAIN}`;
const post = async (path: string, fields: [string, string][], cookie = "") =>
  call(path, {
    method: "POST",
    headers: { cookie: `${await sessionCookie()}${cookie}`, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
const flashOf = (res: Response) => {
  const c = res.headers.get("set-cookie")?.match(/(?:^|, )(flash=[^;]+)/)?.[1];
  return c ? `; ${c}` : "";
};
const page = async (path: string, cookie = "") =>
  (await call(path, { headers: { cookie: `${await sessionCookie()}${cookie}` } })).text();

let n = 0;
const receive = (extra = "", subject = `Message ${++n}`) =>
  storeInbound(
    env,
    bytes(`From: Ana Petrosyan <ana@example.org>
To: ${ours("hello")}, bob@example.org
${extra}Subject: ${subject}
Message-ID: <ux-${n}-${Math.random()}@example.org>
Content-Type: text/plain

Body of ${subject}.
`),
  );

afterEach(() => vi.restoreAllMocks());

it("asks before revoking an API key", async () => {
  await call("/api/keys", {
    method: "POST",
    headers: { cookie: await sessionCookie(), "content-type": "application/json" },
    body: JSON.stringify({ name: "ci" }),
  });
  const html = await page("/settings");

  expect(html).toMatch(/<button type="button"[^>]*popovertarget="revoke-[^"]+"[^>]*>Revoke<\/button>/);
  expect(html).toMatch(/<div popover="auto" id="revoke-[^"]+"[^>]*role="alertdialog"[\s\S]*?Revoke “ci”\?[\s\S]*?<button type="submit"[^>]*>Revoke key<\/button>/);
});

it("asks before deleting forever and before emptying the trash", async () => {
  const id = await receive();
  await post(`/m/${id}/move`, [["folder", "trash"]]);

  expect(await page(`/m/${id}`)).toMatch(/popovertarget="delete-forever"[\s\S]*?<div popover="auto" id="delete-forever"/);
  expect(await page("/?folder=trash")).toMatch(/popovertarget="empty-trash"[\s\S]*?Delete everything in Trash forever\?/);
});

it("asks before discarding a message being written", async () => {
  expect(await page("/compose")).toMatch(/popovertarget="discard"[\s\S]*?Discard this message\?/);
});

it("shows what a move did and undoes it", async () => {
  const id = await receive();

  const res = await post(`/m/${id}/move`, [["folder", "trash"]]);
  const html = await page("/?folder=inbox", flashOf(res));
  expect(html).toMatch(/role="status"[\s\S]*?Moved to Trash[\s\S]*?<form method="post" action="\/restore"/);

  await post("/restore", [["restore", `${id}:inbox`]]);
  expect(await getMessage(env, id)).toMatchObject({ folder: "inbox" });
});

it("acts on several selected messages at once", async () => {
  const a = await receive();
  const b = await receive();

  const res = await post("/bulk", [["id", a], ["id", b], ["action", "archive"]]);
  expect(res.status).toBe(303);
  expect((await getMessage(env, a))!.folder).toBe("archive");
  expect((await getMessage(env, b))!.folder).toBe("archive");
  expect(await page("/", flashOf(res))).toContain("2 messages archived");

  await post("/bulk", [["id", a], ["action", "unread"]]);
  expect((await getMessage(env, a))!.is_read).toBe(0);
});

it("lets each message in the list be selected", async () => {
  const id = await receive();
  expect(await page("/")).toMatch(new RegExp(`<input type="checkbox" name="id" value="${id}"`));
});

it("stars a message and lists it under Starred", async () => {
  const id = await receive("", "Keep this one");

  await post(`/m/${id}/star`, []);
  expect((await getMessage(env, id))!.is_starred).toBe(1);
  expect(await page("/?folder=starred")).toContain("Keep this one");

  await post(`/m/${id}/star`, []);
  expect((await getMessage(env, id))!.is_starred).toBe(0);
});

it("empties the trash", async () => {
  const id = await receive();
  await post(`/m/${id}/move`, [["folder", "trash"]]);

  const res = await post("/trash/empty", []);
  expect(res.headers.get("location")).toBe("/?folder=trash");
  expect(await getMessage(env, id)).toBeNull();
});

it("prefills reply all with everyone except us", async () => {
  const id = await receive("Cc: carol@example.org\n");
  const html = await page(`/compose?reply=${id}&all=1`);

  expect(html).toMatch(/name="to"[^>]*value="ana@example.org"/);
  expect(html).toMatch(/name="cc"[^>]*value="bob@example.org, carol@example.org"/);
});

it("prefills a forward", async () => {
  const id = await receive("", "Itinerary");
  const html = await page(`/compose?forward=${id}`);

  expect(html).toMatch(/name="subject"[^>]*value="Fwd: Itinerary"/);
  expect(html).toMatch(/name="to"[^>]*value=""/);
  expect(html).toContain("---------- Forwarded message ----------");
  expect(html).toContain("Body of Itinerary.");
});

it("confirms a send and returns to where you were", async () => {
  vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "<ux-sent@cf.example>" });
  const parent = await receive();

  const res = await post("/compose", [
    ["from", ours("hello")],
    ["to", "ana@example.org"],
    ["subject", "Re: x"],
    ["text", "Thanks."],
    ["reply", parent],
  ]);
  expect(res.headers.get("location")).toBe(`/m/${parent}`);
  expect(await page(`/m/${parent}`, flashOf(res))).toMatch(/Sending…[\s\S]*?Undo/);
  await deliver();
});

it("sends Bcc", async () => {
  const send = vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "<ux-bcc@cf.example>" });
  await post("/compose", [
    ["from", ours("hello")],
    ["to", "ana@example.org"],
    ["bcc", "boss@example.org"],
    ["subject", "Hi"],
    ["text", "Hello."],
  ]);
  await deliver();
  expect(send.mock.calls[0][0]).toMatchObject({ bcc: ["boss@example.org"] });
});

it("marks attachments in the list and puts the unread count in the title", async () => {
  await storeInbound(
    env,
    bytes(`From: ana@example.org
To: ${ours("hello")}
Subject: With file
Message-ID: <ux-att@example.org>
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="b"

--b
Content-Type: text/plain

See attached.
--b
Content-Type: text/plain; name="a.txt"
Content-Disposition: attachment; filename="a.txt"

hi
--b--
`),
  );
  const html = await page("/");
  expect(html).toMatch(/<title>Inbox \(\d+\) · cfmail<\/title>/);
  expect(html).toMatch(/With file[\s\S]*?aria-label="Has attachments"|aria-label="Has attachments"[\s\S]*?With file/);
});

it("puts the folders behind a menu button", async () => {
  expect(await page("/?folder=archive")).toMatch(/<button[^>]*popovertarget="folders"[^>]*aria-label="Folders"[^>]*><svg[\s\S]*?<\/svg><\/button>[\s\S]*?<ul id="folders" popover="auto">/);
});
