import { createExecutionContext, createMessageBatch, getQueueResult } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import worker from "../src/index";
import { call, createKey, sessionCookie } from "./helpers";

const ours = `hello@${env.DOMAIN}`;
const page = async (path: string) => (await call(path, { headers: { cookie: await sessionCookie() } })).text();
const at = (minute: number) => `2026-06-01T02:${String(minute).padStart(2, "0")}:00.000Z`;

const send = async (fields: Record<string, unknown> = {}) => {
  const messageId = `<${crypto.randomUUID()}@cf.example>`;
  vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId });
  const { key } = await createKey();
  const headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
  const body = JSON.stringify({ from: ours, to: ["Ana@example.org"], subject: "Lunch", text: "Noon?", ...fields });
  const { id } = (await (await call("/api/send", { method: "POST", headers, body })).json()) as { id: string };
  const read = async () => (await call(`/api/messages/${id}`, { headers })).json() as Promise<{ is_read: number; deliveries: unknown[] }>;
  return { id, messageId, headers, read };
};

const event = (type: string, messageId: string, extra: object = {}, minute = 1, recipient = "ana@example.org") => ({
  type: `cf.email.sending.message.${type}`,
  source: { type: "email.sending", zoneId: "023e105f4ecef8ad9ca31a8372d0c353", domain: env.DOMAIN },
  payload: { eventId: crypto.randomUUID(), messageId, sender: ours, recipient, terminal: type !== "deferred", delivery: { status: type }, ...extra },
  metadata: { accountId: "f9f79265f388666de8122cfb508d7776", eventSubscriptionId: "1", eventSchemaVersion: 1, eventTimestamp: at(minute) },
});
const bounce = { bounce: { type: "hard", classification: "permanent_failure", reason: "550 5.1.1 User unknown" } };

const receive = async (...bodies: unknown[]) => {
  const batch = createMessageBatch(
    "cfmail",
    bodies.map((body, n) => ({ id: String(n), timestamp: new Date(), attempts: 1, body })),
  );
  const ctx = createExecutionContext();
  await worker.queue(batch, env);
  return getQueueResult(batch, ctx);
};

beforeEach(() => env.DB.prepare("DELETE FROM messages").run());
afterEach(() => vi.restoreAllMocks());

it("waits for a report on every recipient, Bcc included", async () => {
  const { read } = await send({ cc: ["bob@example.org"], bcc: ["carol@example.org", "ana@example.org"] });
  expect((await read()).deliveries).toEqual([
    { recipient: "ana@example.org", status: "sent", detail: null },
    { recipient: "bob@example.org", status: "sent", detail: null },
    { recipient: "carol@example.org", status: "sent", detail: null },
  ]);
});

it("shows a delivered message in Sent and when it's opened", async () => {
  const { id, messageId, read } = await send();
  expect(await page("/?folder=sent")).not.toContain('aria-label="Delivered"');
  expect(await page(`/m/${id}`)).toContain("No delivery report yet for ana@example.org.");

  const result = await receive(event("delivered", messageId));

  expect(result.explicitAcks).toEqual(["0"]);
  expect((await read()).deliveries).toEqual([{ recipient: "ana@example.org", status: "delivered", detail: null }]);
  expect((await read()).is_read).toBe(1);
  expect(await page("/?folder=sent")).toContain('aria-label="Delivered"');
  expect(await page(`/m/${id}`)).toContain("Delivered to ana@example.org.");
});

it("matches a message ID reported without angle brackets", async () => {
  const { messageId, read } = await send();
  await receive(event("delivered", messageId.slice(1, -1)));
  expect((await read()).deliveries).toMatchObject([{ status: "delivered" }]);
});

it("says a message is delivered only once every recipient has it", async () => {
  const { messageId } = await send({ cc: ["bob@example.org"] });
  await receive(event("delivered", messageId));
  expect(await page("/?folder=sent")).not.toContain('aria-label="Delivered"');
  await receive(event("delivered", messageId, {}, 1, "bob@example.org"));
  expect(await page("/?folder=sent")).toContain('aria-label="Delivered"');
});

it("marks a bounced message unread and says who didn't get it and why", async () => {
  const { id, messageId, read } = await send({ cc: ["bob@example.org"] });
  await receive(event("delivered", messageId), event("bounced", messageId, bounce, 2, "bob@example.org"));

  expect((await read()).is_read).toBe(0);
  expect(await page("/?folder=sent")).toContain("Not delivered");
  const opened = await page(`/m/${id}`);
  expect(opened).toContain("Not delivered to bob@example.org.");
  expect(opened).toContain("550 5.1.1 User unknown");
  expect(opened).toContain("Delivered to ana@example.org.");
});

it("keeps a bounced message read when the same report arrives again", async () => {
  const { id, messageId, read } = await send();
  await receive(event("bounced", messageId, bounce));
  await page(`/m/${id}`);
  await receive(event("bounced", messageId, bounce));
  expect((await read()).is_read).toBe(1);
});

it.each([
  ["rejected", { rejection: { reason: "suppressed", party: "recipient", detail: "Recipient is suppressed" } }, "Recipient is suppressed"],
  ["failed", { failure: { reason: "delivery_failed" } }, "delivery_failed"],
])("reports a %s message as not delivered", async (type, extra, reason) => {
  const { id, messageId } = await send();
  await receive(event(type, messageId, extra));
  expect(await page(`/m/${id}`)).toMatch(new RegExp(`Not delivered to ana@example.org\\.[\\s\\S]*${reason}`));
});

it("shows a delay until the message gets through", async () => {
  const { id, messageId } = await send();
  await receive(event("deferred", messageId, { bounce: { type: "soft", reason: "451 4.2.0 Temporary mailbox error" } }));
  expect(await page("/?folder=sent")).toContain("Delayed");
  expect(await page(`/m/${id}`)).toMatch(/Still trying to reach ana@example.org\.[\s\S]*451 4\.2\.0/);
  await receive(event("delivered", messageId, {}, 2));
  expect(await page("/?folder=sent")).not.toContain("Delayed");
});

it("ignores an older report that arrives late", async () => {
  const { messageId, read } = await send();
  const late = event("deferred", messageId, {}, 1);
  await receive(event("delivered", messageId, {}, 5));
  expect((await receive(late)).explicitAcks).toEqual(["0"]);
  expect((await read()).deliveries).toMatchObject([{ status: "delivered" }]);
});

it("notes when a recipient reported the message as spam", async () => {
  const { id, messageId } = await send();
  await receive(event("complained", messageId, { complaint: { type: "abuse" } }));
  expect(await page(`/m/${id}`)).toContain("Delivered to ana@example.org, who reported it as spam.");
});

it("tries again later when the message isn't stored yet, without holding up the rest", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const { messageId, read } = await send();
  const result = await receive(event("delivered", "<unknown@cf.example>"), event("delivered", messageId));
  expect(result.retryMessages.map((m) => m.msgId)).toEqual(["0"]);
  expect(result.explicitAcks).toEqual(["1"]);
  expect((await read()).deliveries).toMatchObject([{ status: "delivered" }]);
});

it("drops a report it can't read, and logs it", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const { messageId, read } = await send();
  const result = await receive({ type: "something.else" }, event("delivered", messageId));
  expect(result.explicitAcks).toEqual(["0", "1"]);
  expect(error).toHaveBeenCalledOnce();
  expect((await read()).deliveries).toMatchObject([{ status: "delivered" }]);
});

it("doesn't touch the received copy of a message sent to yourself", async () => {
  const { id, messageId } = await send({ to: [ours] });
  await env.DB.prepare(
    `INSERT INTO messages (id, folder, message_id, thread_id, from_addr, to_json, cc_json, subject, snippet, raw_key, size, is_read, created_at)
     VALUES ('copy', 'inbox', ?, ?, ?, '[]', '[]', 'Lunch', '', 'raw/copy', 1, 1, 1)`,
  )
    .bind(messageId, id, ours)
    .run();
  await receive(event("bounced", messageId, bounce, 1, ours));
  expect(await env.DB.prepare("SELECT is_read FROM messages WHERE id = 'copy'").first("is_read")).toBe(1);
});

it("lists the delivery status over the REST API", async () => {
  const { messageId, headers } = await send();
  await receive(event("bounced", messageId, bounce));
  const { messages } = (await (await call("/api/messages?folder=sent", { headers })).json()) as { messages: unknown[] };
  expect(messages).toMatchObject([{ delivery: "failed" }]);
});

it("deletes the reports along with the message", async () => {
  const { id, headers } = await send();
  await call(`/api/messages/${id}`, { method: "DELETE", headers });
  await call(`/api/messages/${id}`, { method: "DELETE", headers });
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM deliveries").first("n")).toBe(0);
});
