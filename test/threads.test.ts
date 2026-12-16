import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { getMessage, listMessages } from "../src/db";
import { storeInbound } from "../src/inbound";
import { bytes, call, sessionCookie } from "./helpers";

const ours = `hello@${env.DOMAIN}`;
const page = async (path: string) => (await call(path, { headers: { cookie: await sessionCookie() } })).text();
const post = async (path: string, fields: [string, string][]) =>
  call(path, {
    method: "POST",
    headers: { cookie: await sessionCookie(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
const receive = (id: string, subject: string, parents = "") =>
  storeInbound(
    env,
    bytes(`From: Ana Petrosyan <ana@example.org>
To: ${ours}
Subject: ${subject}
Message-ID: <${id}@example.org>
${parents ? `In-Reply-To: <${parents.split(" ").at(-1)}@example.org>\nReferences: ${parents.split(" ").map((p) => `<${p}@example.org>`).join(" ")}\n` : ""}Content-Type: text/plain

${subject} body
`),
  );
const conversation = async (tag: string) => {
  const first = await receive(`${tag}-1`, `Trip ${tag}`);
  const second = await receive(`${tag}-2`, `Re: Trip ${tag}`, `${tag}-1`);
  const third = await receive(`${tag}-3`, `Re: Trip ${tag}`, `${tag}-1 ${tag}-2`);
  return [first, second, third];
};
const rowsOf = (html: string) => [...html.matchAll(/<li(?: class="[^"]*")?>[\s\S]*?<\/li>/g)].map((m) => m[0]).filter((r) => r.includes('href="/m/'));

it("shows a conversation as one row that opens its newest message", async () => {
  const [, , newest] = await conversation("a");
  const html = await page("/?folder=inbox");
  const rows = rowsOf(html).filter((r) => r.includes("Trip a"));
  expect(rows).toHaveLength(1);
  expect(rows[0]).toContain(`href="/m/${newest}"`);
  expect(rows[0]).toMatch(/class="count"[^>]*>\s*3\s*</);
});

it("keeps listing single messages over the API", async () => {
  await conversation("b");
  const { messages } = await listMessages(env, { q: "subject:b" });
  expect(messages.filter((m) => m.subject.endsWith("Trip b"))).toHaveLength(3);
});

it("marks the row unread while any message in it is unread, and opening reads them all", async () => {
  const [first, , newest] = await conversation("c");
  let row = rowsOf(await page("/?folder=inbox")).find((r) => r.includes("Trip c"))!;
  expect(row).toMatch(/^<li class="unread"/);
  await page(`/m/${newest}`);
  expect((await getMessage(env, first))!.is_read).toBe(1);
  row = rowsOf(await page("/?folder=inbox")).find((r) => r.includes("Trip c"))!;
  expect(row).not.toMatch(/^<li class="unread"/);
});

it("archives the whole conversation from the list, and Undo brings it all back", async () => {
  const ids = await conversation("d");
  const res = await post("/bulk", [["id", ids[2]], ["action", "archive"], ["back", "/"]]);
  for (const id of ids) expect((await getMessage(env, id))!.folder).toBe("archive");
  const flash = res.headers.get("set-cookie")!.match(/flash=[^;]+/)![0];
  const undo = (await (await call("/", { headers: { cookie: `${await sessionCookie()}; ${flash}` } })).text()).match(
    /name="restore" value="[^"]+"/g,
  )!;
  expect(undo).toHaveLength(3);
});

it("archives the whole conversation from the reader", async () => {
  const ids = await conversation("e");
  await post(`/m/${ids[2]}/move`, [["folder", "archive"]]);
  for (const id of ids) expect((await getMessage(env, id))!.folder).toBe("archive");
});

it("moves only the conversation's messages in the same folder", async () => {
  const [first, second, third] = await conversation("f");
  await env.DB.prepare("UPDATE messages SET folder = 'archive' WHERE id IN (?, ?)").bind(second, third).run();
  await post(`/m/${third}/move`, [["folder", "trash"]]);
  expect((await getMessage(env, first))!.folder).toBe("inbox");
  expect((await getMessage(env, second))!.folder).toBe("trash");
});

it("counts unread conversations, not messages", async () => {
  await env.DB.prepare("UPDATE messages SET is_read = 1").run();
  await conversation("g");
  expect(await page("/")).toMatch(/Inbox<\/span>\s*<span class="count">\s*1\s*<span class="sr"> unread/);
});
