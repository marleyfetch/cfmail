import { env } from "cloudflare:workers";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, expect, it, vi } from "vitest";
import { getMessage, listAttachments } from "../src/db";
import worker from "../src/index";
import { storeInbound } from "../src/inbound";
import { BASE, bytes, call, createKey, deliver, sessionCookie } from "./helpers";

const ours = (local: string) => `${local}@${env.DOMAIN}`;
const post = async (path: string, fields: [string, string | File][]) => {
  const body = new FormData();
  for (const [k, v] of fields) body.append(k, v);
  return call(path, { method: "POST", headers: { cookie: await sessionCookie() }, body });
};
const page = async (path: string) => (await call(path, { headers: { cookie: await sessionCookie() } })).text();
const file = (name: string, content: string | Uint8Array<ArrayBuffer>, type = "text/plain") => new File([content], name, { type });
const mail = (to = "ana@example.org"): [string, string][] => [["from", ours("hello")], ["to", to], ["subject", "Files"], ["text", "See attached."]];
const save = async (fields: [string, string | File][]) =>
  (await (await post("/drafts", [...mail(""), ...fields])).json()) as { id: string; files: string };
const idsIn = (html: string) => [...html.matchAll(/name="file" value="([^"]+)"/g)].map((m) => m[1]);
const stored = async (prefix: string) => (await env.BUCKET.list({ prefix })).objects.map((o) => o.key);
const mockSend = () => vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: `<${crypto.randomUUID()}@cf.example>` });
const sentFiles = (send: ReturnType<typeof mockSend>) =>
  ((send.mock.calls[0][0] as unknown as EmailMessageBuilder).attachments ?? []).map((a) => ({
    ...a,
    content: new TextDecoder().decode(a.content as ArrayBuffer),
  }));
const lastSent = async () =>
  (await env.DB.prepare("SELECT id FROM messages WHERE folder = 'sent' ORDER BY rowid DESC LIMIT 1").first<{ id: string }>())!.id;

const receive = () =>
  storeInbound(env, bytes(`From: Ana <ana@example.org>
To: ${ours("hello")}
Subject: Two files
Message-ID: <${crypto.randomUUID()}@example.org>
Content-Type: multipart/mixed; boundary=b

--b
Content-Type: text/plain

Both here.
--b
Content-Type: text/plain
Content-Disposition: attachment; filename="one.txt"

first
--b
Content-Type: application/pdf
Content-Disposition: attachment; filename="two.pdf"

second
--b--
`));

afterEach(() => vi.restoreAllMocks());

it("sends an attached file and keeps it with the sent copy", async () => {
  const send = mockSend();
  const res = await post("/compose", [...mail(), ["files", file("notes.txt", "hello file")]]);

  expect(res.status).toBe(303);
  await deliver();
  expect(sentFiles(send)).toEqual([{ disposition: "attachment", filename: "notes.txt", type: "text/plain", content: "hello file" }]);

  const id = await lastSent();
  expect(await getMessage(env, id)).toMatchObject({ has_attachments: 1 });
  const [a] = await listAttachments(env, id);
  expect(a).toMatchObject({ filename: "notes.txt", content_type: "text/plain", size: 10 });
  const download = await call(`/api/attachments/${a.id}`, { headers: { cookie: await sessionCookie() } });
  expect(await download.text()).toBe("hello file");
});

it("sends no attachments when the file picker is left empty", async () => {
  const send = mockSend();
  await post("/compose", [...mail(), ["files", file("", "", "application/octet-stream")]]);
  await deliver();
  expect(send.mock.calls[0][0]).not.toHaveProperty("attachments", expect.anything());
  expect(await getMessage(env, await lastSent())).toMatchObject({ has_attachments: 0 });
});

it("keeps files with the draft, adds to them, and drops the ones unticked", async () => {
  const first = await save([["files", file("a.txt", "aaa")]]);
  const [a] = idsIn(first.files);
  const second = await save([["draft", first.id], ["file", a], ["files", file("b.txt", "bbb")]]);
  expect(second.id).toBe(first.id);
  expect(idsIn(second.files)).toHaveLength(2);
  expect(await page(`/compose?draft=${first.id}`)).toMatch(/a\.txt[\s\S]*b\.txt/);

  const b = idsIn(second.files).find((id) => id !== a)!;
  const third = await save([["draft", first.id], ["file", b]]);
  expect(idsIn(third.files)).toEqual([b]);
  expect(third.files).not.toContain("a.txt");
  expect(await stored(`draft/${first.id}/`)).toHaveLength(1);
});

it("sends a draft's files and then removes the draft's copies", async () => {
  const send = mockSend();
  const { id, files } = await save([["files", file("plan.txt", "the plan")]]);
  await post("/compose", [...mail(), ["draft", id], ["file", idsIn(files)[0]]]);
  await deliver();

  expect(sentFiles(send)).toMatchObject([{ filename: "plan.txt", content: "the plan" }]);
  expect(await stored(`draft/${id}/`)).toEqual([]);
  expect(await env.DB.prepare("SELECT id FROM draft_files WHERE draft_id = ?").bind(id).first()).toBeNull();
});

it("removes a discarded draft's files", async () => {
  const { id } = await save([["files", file("gone.txt", "x")]]);
  await post("/drafts/discard", [["draft", id]]);
  expect(await stored(`draft/${id}/`)).toEqual([]);
});

it("keeps new files when sending fails", async () => {
  vi.spyOn(env.EMAIL, "send").mockRejectedValue(new Error("E_RATE_LIMIT_EXCEEDED: slow down"));
  const { id } = await save([["files", file("keep.txt", "keep me")]]);
  const saved = await page(`/compose?draft=${id}`);
  await post("/compose", [...mail(), ["draft", id], ["file", idsIn(saved)[0]]]);
  await deliver();
  const html = await page(`/compose?draft=${id}`);
  expect(html).toContain("E_RATE_LIMIT_EXCEEDED");
  expect(html).toContain("keep.txt");
  expect(html).toMatch(/name="draft" value="[0-9a-f-]{36}"/);
  expect(idsIn(html)).toHaveLength(1);
});

it("forwards the original's files, except those unticked", async () => {
  const send = mockSend();
  const id = await receive();
  const html = await page(`/compose?forward=${id}`);
  expect(html).toMatch(/one\.txt[\s\S]*two\.pdf/);
  const [one, two] = idsIn(html);

  await post("/compose", [...mail(), ["file", two]]);
  await deliver();
  expect(one).not.toBe(two);
  expect(sentFiles(send)).toEqual([{ disposition: "attachment", filename: "two.pdf", type: "application/pdf", content: "second" }]);
});

it("says so instead of sending without a file that has been deleted", async () => {
  const send = mockSend();
  const id = await receive();
  const picked = idsIn(await page(`/compose?forward=${id}`));
  const { key } = await createKey();
  for (let i = 0; i < 2; i++) await call(`/api/messages/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${key}` } });

  const res = await post("/compose", [...mail(), ...picked.map((f): [string, string] => ["file", f])]);
  expect(res.status).toBe(400);
  expect(await res.text()).toContain("has been deleted");
  expect(send).not.toHaveBeenCalled();
});

it("keeps a saved forward's files after the original is deleted", async () => {
  const id = await receive();
  const saved = await save(idsIn(await page(`/compose?forward=${id}`)).map((f) => ["file", f]));
  const { key } = await createKey();
  for (let i = 0; i < 2; i++) await call(`/api/messages/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${key}` } });

  const send = mockSend();
  await post("/compose", [...mail(), ["draft", saved.id], ...idsIn(saved.files).map((f): [string, string] => ["file", f])]);
  await deliver();
  expect(sentFiles(send).map((f) => f.filename)).toEqual(["one.txt", "two.pdf"]);
});

it("leaves the original's files alone when a forward is sent or discarded", async () => {
  const id = await receive();
  const saved = await save(idsIn(await page(`/compose?forward=${id}`)).map((f) => ["file", f]));
  await post("/drafts/discard", [["draft", saved.id]]);
  expect(await listAttachments(env, id)).toHaveLength(2);
  expect(await stored(`att/${id}/`)).toHaveLength(2);
});

it("refuses more than 18 MB or 32 files, and sends nothing", async () => {
  const send = mockSend();
  const big = await post("/compose", [...mail(), ["files", file("big.bin", new Uint8Array(18 * 1024 * 1024 + 1))]]);
  expect(big.status).toBe(400);
  expect(await big.text()).toContain("18 MB");

  const many = await post("/drafts", [...mail(), ...Array.from({ length: 33 }, (_, n): [string, File] => ["files", file(`${n}.txt`, "x")])]);
  expect(many.status).toBe(400);
  expect(await many.text()).toContain("32 files");
  expect(send).not.toHaveBeenCalled();
});

it("keeps line breaks in a file name out of the mail's headers", async () => {
  const send = mockSend();
  const { key } = await createKey();
  await call("/api/send", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: ours("hello"), to: ["ana@example.org"], subject: "x", text: "x",
      attachments: [{ filename: 'a"\r\nBcc: evil@example.org', type: "text/plain\r\nX-Evil: 1", content: btoa("x") }],
    }),
  });
  const [a] = sentFiles(send);
  expect(a.filename).not.toMatch(/[\r\n]/);
  expect(a.type).toBe("application/octet-stream");
});

it("takes attachments over REST, as base64 or by the id of a stored one", async () => {
  const send = mockSend();
  const { key } = await createKey();
  const id = await receive();
  const [one] = await listAttachments(env, id);
  const request = (attachments: unknown) =>
    call("/api/send", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ from: ours("hello"), to: ["ana@example.org"], subject: "x", text: "x", attachments }),
    });

  expect((await request([{ filename: "hi.txt", type: "text/plain", content: btoa("hi") }, { id: one.id }])).status).toBe(201);
  expect(sentFiles(send)).toMatchObject([{ filename: "hi.txt", content: "hi" }, { filename: "one.txt" }]);

  expect((await request([{ filename: "bad.txt", content: "not base64!" }])).status).toBe(400);
  expect((await request([{ id: "nope" }])).status).toBe(400);
  expect(send).toHaveBeenCalledOnce();
});

it("lets an assistant attach a stored file", async () => {
  const send = mockSend();
  const { key } = await createKey();
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(BASE + "/mcp"), {
      requestInit: { headers: { authorization: `Bearer ${key}` } },
      fetch: async (url, init) => worker.fetch(new Request(url, init), env),
    }),
  );
  const id = await receive();
  const [, two] = await listAttachments(env, id);
  const res = await client.callTool({ name: "reply", arguments: { id, text: "Back to you.", attachments: [{ id: two.id }] } });
  expect(res.isError).toBeFalsy();
  expect(sentFiles(send)).toMatchObject([{ filename: "two.pdf" }]);
});
