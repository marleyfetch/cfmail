import { env } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vitest";
import { storeInbound } from "../src/inbound";
import { bytes, call, createKey, sessionCookie } from "./helpers";

const ours = (local: string) => `${local}@${env.DOMAIN}`;
const api = (path: string, key: string, init: RequestInit = {}) =>
  call("/api" + path, { ...init, headers: { authorization: `Bearer ${key}`, "content-type": "application/json", ...init.headers } });

afterEach(() => vi.restoreAllMocks());

it("refuses requests without a valid key", async () => {
  expect((await call("/api/messages")).status).toBe(401);
  expect((await call("/api/messages", { headers: { authorization: "Bearer cfm_nope" } })).status).toBe(401);
});

it("only lets a session manage keys", async () => {
  const { key } = await createKey();
  expect((await api("/keys", key)).status).toBe(401);
});

it("stops accepting a deleted key", async () => {
  const { id, key } = await createKey();
  expect((await api("/messages", key)).status).toBe(200);

  const listed = await (await call("/api/keys", { headers: { cookie: await sessionCookie() } })).json();
  expect(listed).toContainEqual(expect.objectContaining({ id, name: "test", prefix: key.slice(0, 12) }));
  expect(JSON.stringify(listed)).not.toContain(key);

  await call(`/api/keys/${id}`, { method: "DELETE", headers: { cookie: await sessionCookie() } });
  expect((await api("/messages", key)).status).toBe(401);
});

it("lists, searches and pages messages", async () => {
  const { key } = await createKey();
  for (const n of [1, 2, 3])
    await storeInbound(env, bytes(`From: ana@example.org
To: ${ours("hello")}
Subject: Report ${n}
Message-ID: <rep-${n}@example.org>
Content-Type: text/plain

Body ${n}
`));
  await storeInbound(env, bytes(`From: bob@example.org
To: ${ours("hello")}
Subject: Unrelated
Message-ID: <u-1@example.org>
Content-Type: text/plain

nothing
`));

  const first = await (await api("/messages?q=report&limit=2", key)).json<{ messages: { subject: string }[]; cursor: string }>();
  expect(first.messages.map((m) => m.subject)).toEqual(["Report 3", "Report 2"]);
  const second = await (await api(`/messages?q=report&limit=2&cursor=${first.cursor}`, key)).json<{ messages: { subject: string }[]; cursor: string | null }>();
  expect(second).toEqual({ messages: [expect.objectContaining({ subject: "Report 1" })], cursor: null });
});

it("marks, moves, trashes and purges a message", async () => {
  const { key } = await createKey();
  const id = await storeInbound(env, bytes(`From: ana@example.org
To: ${ours("hello")}
Subject: Old news
Message-ID: <old-n@example.org>
Content-Type: text/plain

old
`));

  const patched = await api(`/messages/${id}`, key, { method: "PATCH", body: JSON.stringify({ is_read: true, folder: "archive" }) });
  expect(await patched.json()).toMatchObject({ id, is_read: 1, folder: "archive" });

  expect(await (await api(`/messages/${id}`, key, { method: "DELETE" })).json()).toEqual({ deleted: "trashed" });
  const { raw_key } = (await env.DB.prepare("SELECT raw_key FROM messages WHERE id = ?").bind(id).first<{ raw_key: string }>())!;
  expect(await (await api(`/messages/${id}`, key, { method: "DELETE" })).json()).toEqual({ deleted: "purged" });
  expect((await api(`/messages/${id}`, key)).status).toBe(404);
  expect(await env.BUCKET.get(raw_key)).toBeNull();
});

it("serves a message's attachments", async () => {
  const { key } = await createKey();
  const id = await storeInbound(env, bytes(`From: ana@example.org
To: ${ours("hello")}
Subject: Notes
Message-ID: <notes-1@example.org>
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="b"

--b
Content-Type: text/plain

see attached
--b
Content-Type: text/plain; name="notes.txt"
Content-Disposition: attachment; filename="notes.txt"

the notes
--b--
`));

  const message = await (await api(`/messages/${id}`, key)).json<{ attachments: { id: string; filename: string }[] }>();
  expect(message.attachments).toEqual([expect.objectContaining({ filename: "notes.txt", size: 9 })]);
  const file = await api(`/attachments/${message.attachments[0].id}`, key);
  expect(file.headers.get("content-type")).toBe("text/plain");
  expect(await file.text()).toBe("the notes");
});

it("rejects a send without recipients", async () => {
  const { key } = await createKey();
  const res = await api("/send", key, { method: "POST", body: JSON.stringify({ from: ours("hello"), subject: "x", text: "x" }) });
  expect(res.status).toBe(400);
});

it("sends a reply through the API", async () => {
  vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "<api-r@cf.example>" });
  const { key } = await createKey();
  const id = await storeInbound(env, bytes(`From: ana@example.org
To: ${ours("hello")}
Subject: Question
Message-ID: <q-api@example.org>
Content-Type: text/plain

?
`));

  const res = await api(`/messages/${id}/reply`, key, { method: "POST", body: JSON.stringify({ text: "Answer." }) });
  expect(res.status).toBe(201);
  const { id: sentId } = await res.json<{ id: string }>();
  expect(await (await api(`/messages/${sentId}`, key)).json()).toMatchObject({ folder: "sent", subject: "Re: Question" });
});

it("lets a read-only key read mail but not send, change or delete it", async () => {
  const send = vi.spyOn(env.EMAIL, "send");
  const id = await storeInbound(env, bytes(`From: ana@example.org
To: ${ours("hello")}
Subject: Read me
Message-ID: <ro-1@example.org>
Content-Type: text/plain

Just reading.
`));
  const { key } = await createKey("reader", true);

  expect((await api("/messages", key)).status).toBe(200);
  expect((await api(`/messages/${id}`, key)).status).toBe(200);
  const refused = [
    await api("/send", key, { method: "POST", body: JSON.stringify({ from: ours("hello"), to: ["ana@example.org"], subject: "x", text: "x" }) }),
    await api(`/messages/${id}/reply`, key, { method: "POST", body: JSON.stringify({ text: "x" }) }),
    await api(`/messages/${id}`, key, { method: "PATCH", body: JSON.stringify({ is_read: true }) }),
    await api(`/messages/${id}`, key, { method: "DELETE" }),
  ];
  expect(refused.map((r) => r.status)).toEqual([403, 403, 403, 403]);
  expect(await refused[0].json()).toEqual({ error: "This key can only read mail." });
  expect(send).not.toHaveBeenCalled();
});
