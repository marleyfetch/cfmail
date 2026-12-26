import { runDurableObjectAlarm } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { call, createKey, deliver, sessionCookie } from "./helpers";

const ours = `hello@${env.DOMAIN}`;
const post = async (path: string, fields: Record<string, string | File>) => {
  const body = new FormData();
  for (const [k, v] of Object.entries(fields)) body.append(k, v);
  return call(path, { method: "POST", headers: { cookie: await sessionCookie() }, body });
};
const flashOf = (res: Response) => res.headers.getSetCookie().find((c) => c.startsWith("flash="))!.split(";")[0];
const page = async (path: string, extra = "") =>
  (await call(path, { headers: { cookie: `${await sessionCookie()}; ${extra}` } })).text();
const mail = { from: ours, to: "ana@example.org", subject: "Lunch", text: "Noon?" };
const mockSend = () => vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: `<${crypto.randomUUID()}@cf.example>` });
const compose = async (fields: Record<string, string | File> = {}) => {
  const id = crypto.randomUUID();
  return { id, res: await post("/compose", { ...mail, draft: id, ...fields }) };
};
const status = (id: string) => env.DB.prepare("SELECT status FROM drafts WHERE id = ?").bind(id).first<string>("status");
const wake = (id: string) => runDurableObjectAlarm(exports.Outbox.getByName(id));
const sentCount = () => env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE folder = 'sent'").first<number>("n");

beforeEach(() => env.DB.batch([env.DB.prepare("DELETE FROM drafts"), env.DB.prepare("DELETE FROM messages")]));
afterEach(() => vi.restoreAllMocks());

it("holds a message after Send, then sends it once", async () => {
  const send = mockSend();
  const { id, res } = await compose();

  expect(res.status).toBe(303);
  expect(send).not.toHaveBeenCalled();
  expect(await page("/", flashOf(res))).toMatch(/Sending…[\s\S]*action="\/compose\/undo"[\s\S]*Undo/);

  expect(await wake(id)).toBe(true);
  expect(send).toHaveBeenCalledOnce();
  expect(await sentCount()).toBe(1);
  expect(await status(id)).toBeNull();
});

it("undo stops the message and reopens the draft with its files", async () => {
  const send = mockSend();
  const { id } = await compose({ files: new File(["the plan"], "plan.txt", { type: "text/plain" }) });

  const res = await post("/compose/undo", { draft: id });
  expect(res.headers.get("location")).toBe(`/compose?draft=${id}`);
  await wake(id);

  expect(send).not.toHaveBeenCalled();
  const html = await page(`/compose?draft=${id}`);
  expect(html).toMatch(/value="Lunch"[\s\S]*Noon\?[\s\S]*plan\.txt/);
});

it("can be sent again after an undo, and goes out once", async () => {
  const send = mockSend();
  const { id } = await compose();
  await post("/compose/undo", { draft: id });
  await compose({ draft: id, subject: "Dinner" });
  await wake(id);
  await wake(id);
  expect(send).toHaveBeenCalledOnce();
  expect(send.mock.calls[0][0]).toMatchObject({ subject: "Dinner" });
});

it("says it's too late once the message has gone out", async () => {
  mockSend();
  const { id } = await compose();
  await wake(id);
  const res = await post("/compose/undo", { draft: id });
  expect(res.headers.get("location")).toBe("/");
  expect(await page("/", flashOf(res))).toContain("Too late to undo");
  expect(await sentCount()).toBe(1);
});

it("sends once when Send is submitted twice", async () => {
  const send = mockSend();
  const { id, res } = await compose();
  const again = await post("/compose", { ...mail, draft: id });
  expect([res.status, again.status]).toEqual([303, 303]);
  await deliver();
  await wake(id);
  expect(send).toHaveBeenCalledOnce();
});

it("gives every new message an id, so a repeated Send is recognised", async () => {
  const id = (html: string) => html.match(/name="draft" value="([0-9a-f-]{36})"/)![1];
  expect(id(await page("/compose"))).not.toBe(id(await page("/compose")));
});

it("never sends again when an attempt was cut off, and says so", async () => {
  const send = mockSend();
  const { id } = await compose();
  await env.DB.prepare("UPDATE drafts SET status = 'sending' WHERE id = ?").bind(id).run();
  await wake(id);

  expect(send).not.toHaveBeenCalled();
  expect(await status(id)).toBe("failed");
  expect(await page(`/compose?draft=${id}`)).toContain("may have been sent");
});

it("doesn't call a message unsent when only saving its copy failed", async () => {
  const send = mockSend();
  vi.spyOn(env.BUCKET, "put").mockRejectedValue(new Error("R2 is down"));
  const { id } = await compose();
  await wake(id);
  await wake(id);
  expect(send).toHaveBeenCalledOnce();
  expect(await page(`/compose?draft=${id}`)).toContain("may have been sent");
});

it("returns a refused message to Drafts and says so on every page until it's dealt with", async () => {
  vi.spyOn(env.EMAIL, "send").mockRejectedValue(new Error("E_RECIPIENT_SUPPRESSED: recipient is suppressed"));
  const { id } = await compose();
  await wake(id);

  expect(await page("/")).toContain("Problem sending a message.");
  expect(await page("/?folder=drafts")).toMatch(/Problem sending[\s\S]*Lunch/);
  expect(await page(`/compose?draft=${id}`)).toMatch(/E_RECIPIENT_SUPPRESSED[\s\S]*Noon\?/);

  const send = mockSend();
  await post("/compose", { ...mail, draft: id });
  await wake(id);
  expect(send).toHaveBeenCalled();
  expect(await page("/")).not.toContain("Problem sending");
});

it("won't let another tab change a message that is on its way", async () => {
  const send = mockSend();
  const { id } = await compose();
  const res = await post("/drafts", { ...mail, draft: id, text: "Changed" });
  expect(res.status).toBe(409);
  await wake(id);
  expect(send.mock.calls[0][0]).toMatchObject({ text: "Noon?" });
});

it("checks the message before holding it", async () => {
  const bad = await compose({ to: "not an address" });
  expect(bad.res.status).toBe(400);
  const elsewhere = await compose({ from: "me@elsewhere.org" });
  expect(elsewhere.res.status).toBe(400);
  expect(await elsewhere.res.text()).toContain("From must be an address");
  expect(await status(elsewhere.id)).not.toBe("held");
});

it("still sends right away over REST", async () => {
  const send = mockSend();
  const { key } = await createKey();
  const res = await call("/api/send", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ ...mail, to: ["ana@example.org"] }),
  });
  expect(res.status).toBe(201);
  expect(send).toHaveBeenCalledOnce();
});
