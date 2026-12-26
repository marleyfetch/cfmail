import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { storeInbound } from "../src/inbound";
import { bytes, call, createKey, sessionCookie } from "./helpers";

const ours = (local: string) => `${local}@${env.DOMAIN}`;
const post = async (path: string, fields: Record<string, string>) =>
  call(path, {
    method: "POST",
    headers: { cookie: await sessionCookie(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
const page = async (path: string) => (await call(path, { headers: { cookie: await sessionCookie() } })).text();
const save = (address: string, fields: Record<string, string> = {}) => post("/settings/identities", { address, name: "", signature: "", ...fields });
const mail = (from: string) => ({ from, to: "ana@example.org", subject: "Hi", text: "Hello." });
const mockSend = () => vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: `<${crypto.randomUUID()}@cf.example>` });
const fromOf = (send: ReturnType<typeof mockSend>, n = 0) => (send.mock.calls[n][0] as unknown as EmailMessageBuilder).from;
const bodyIn = (html: string) => html.match(/<textarea id="text"[^>]*>([\s\S]*?)<\/textarea>/)![1];
const fromIn = (html: string) => html.match(/<input id="from"[^>]*value="([^"]*)"/)![1];
const receive = (to = ours("sales")) =>
  storeInbound(env, bytes(`From: Ana <ana@example.org>
To: ${to}
Subject: Prices
Message-ID: <${crypto.randomUUID()}@example.org>
Content-Type: text/plain

How much?
`));

beforeEach(() => env.DB.prepare("DELETE FROM identities").run());
afterEach(() => vi.restoreAllMocks());

it("sends with the address's display name, whatever its case", async () => {
  await save(ours("Hello"), { name: "Tigran K" });
  const send = mockSend();
  await post("/compose", mail(ours("hello")));
  await post("/compose", mail(ours("HELLO")));
  await post("/compose", mail(ours("other")));

  expect(fromOf(send, 0)).toEqual({ email: ours("hello"), name: "Tigran K" });
  expect(fromOf(send, 1)).toEqual({ email: ours("HELLO"), name: "Tigran K" });
  expect(fromOf(send, 2)).toBe(ours("other"));
  const sent = await env.DB.prepare("SELECT from_name FROM messages WHERE folder = 'sent' AND from_addr = ?").bind(ours("hello")).first();
  expect(sent).toEqual({ from_name: "Tigran K" });
});

it("uses the display name for mail sent over REST, without adding the signature", async () => {
  await save(ours("hello"), { name: "Tigran K", signature: "Sent with care" });
  const send = mockSend();
  const { key } = await createKey();
  await call("/api/send", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ ...mail(ours("hello")), to: ["ana@example.org"] }),
  });
  expect(send.mock.calls[0][0]).toMatchObject({ from: { email: ours("hello"), name: "Tigran K" }, text: "Hello." });
});

it("starts a new message from the default address, with its signature", async () => {
  expect(fromIn(await page("/compose"))).toBe(ours("hello"));

  await save(ours("me"), { signature: "Tigran\r\n+374", is_default: "1" });
  const html = await page("/compose");
  expect(fromIn(html)).toBe(ours("me"));
  expect(bodyIn(html)).toBe("\n\n\n-- \nTigran\n+374");
});

it("keeps one default at a time", async () => {
  await save(ours("a"), { is_default: "1" });
  await save(ours("b"), { is_default: "1" });
  expect(fromIn(await page("/compose"))).toBe(ours("b"));
  await save(ours("b"));
  expect(fromIn(await page("/compose"))).toBe(ours("hello"));
});

it("signs a reply above the quote, as the address the mail was sent to", async () => {
  await save(ours("me"), { signature: "Me", is_default: "1" });
  await save(ours("sales"), { signature: "Sales team" });
  const reply = await page(`/compose?reply=${await receive()}`);
  expect(fromIn(reply)).toBe(ours("sales"));
  expect(bodyIn(reply)).toMatch(/^\n\n\nSales team\n\nOn .* wrote:\n&gt; How much\?/);

  const forward = await page(`/compose?forward=${await receive()}`);
  expect(bodyIn(forward)).toMatch(/^\n\n\nSales team\n\n---------- Forwarded message/);
});

it("replies from the default address when the mail wasn't addressed to one of ours", async () => {
  await save(ours("me"), { is_default: "1" });
  const id = await receive("list@example.org");
  expect(fromIn(await page(`/compose?reply=${id}`))).toBe(ours("me"));

  const send = mockSend();
  const { key } = await createKey();
  await call(`/api/messages/${id}/reply`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ text: "ok" }),
  });
  expect(fromOf(send)).toBe(ours("me"));
});

it("reopens a draft exactly as written, without signing it again", async () => {
  await save(ours("hello"), { signature: "Me", is_default: "1" });
  const text = "\n\nHi\n\n-- \nMe";
  const { id } = await (await post("/drafts", { ...mail(ours("hello")), text })).json<{ id: string }>();
  expect(bodyIn(await page(`/compose?draft=${id}`))).toBe(`\n${text}`);
});

it("refuses an address on another domain and a name with a line break", async () => {
  await save("me@elsewhere.org", { name: "Me" });
  await save(ours("hello"), { name: "Me\r\nBcc: evil@example.org" });
  expect((await env.DB.prepare("SELECT * FROM identities").all()).results).toEqual([]);
});

it("lists addresses in Settings, offers them in From, and removes them", async () => {
  await save(ours("me"), { name: "Tigran <b>", signature: "Me" });
  expect(await page("/settings")).toContain("Tigran &lt;b&gt;");
  expect(await page("/compose")).toMatch(new RegExp(`<option value="${ours("me")}"[^>]*data-signature="Me"`));

  await post("/settings/identities/delete", { address: ours("me") });
  expect(await page("/settings")).not.toContain("Tigran &lt;b&gt;");
});
