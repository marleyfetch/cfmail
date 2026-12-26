import { env } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vitest";
import { call, deliver, sessionCookie } from "./helpers";

const ours = (local: string) => `${local}@${env.DOMAIN}`;
const post = async (path: string, fields: [string, string][]) =>
  call(path, {
    method: "POST",
    headers: { cookie: await sessionCookie(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
const page = async (path: string) => (await call(path, { headers: { cookie: await sessionCookie() } })).text();
const draftCount = async () =>
  (await env.DB.prepare("SELECT COUNT(*) AS n FROM drafts").first<{ n: number }>())!.n;

afterEach(() => vi.restoreAllMocks());

it("saves a draft without recipients and reopens it", async () => {
  const res = await post("/compose", [
    ["from", ours("hello")],
    ["to", ""],
    ["subject", "Half-written plan"],
    ["text", "First, we"],
    ["intent", "save"],
  ]);

  expect(res.status).toBe(303);
  const location = res.headers.get("location")!;
  expect(location).toMatch(/^\/compose\?draft=[0-9a-f-]{36}$/);

  const reopened = await page(location);
  expect(reopened).toMatch(/name="subject"[^>]*value="Half-written plan"/);
  expect(reopened).toContain("First, we");
  expect(reopened).toMatch(/<input type="hidden" name="draft" value="[0-9a-f-]{36}"/);

  expect(await page("/?folder=drafts")).toMatch(/Half-written plan[\s\S]*?First, we/);
});

it("autosaves into the same draft", async () => {
  const first = await post("/drafts", [["from", ours("hello")], ["subject", "Auto"], ["text", "one"]]);
  expect(first.status).toBe(200);
  const { id } = await first.json<{ id: string }>();

  await post("/drafts", [["draft", id], ["from", ours("hello")], ["subject", "Auto"], ["text", "one two"]]);
  const row = await env.DB.prepare("SELECT text FROM drafts WHERE id = ?").bind(id).first<{ text: string }>();
  expect(row).toEqual({ text: "one two" });
});

it("removes the draft once it is sent", async () => {
  vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "<draft-sent@cf.example>" });
  const { id } = await (await post("/drafts", [["from", ours("hello")], ["subject", "Ready"], ["text", "Done."]])).json<{ id: string }>();
  const before = await draftCount();

  await post("/compose", [["draft", id], ["from", ours("hello")], ["to", "ana@example.org"], ["subject", "Ready"], ["text", "Done."]]);
  await deliver();
  expect(await draftCount()).toBe(before - 1);
});

it("discards a draft", async () => {
  const { id } = await (await post("/drafts", [["from", ours("hello")], ["subject", "Nope"], ["text", "x"]])).json<{ id: string }>();

  const res = await post("/drafts/discard", [["draft", id]]);
  expect(res.status).toBe(303);
  expect(await env.DB.prepare("SELECT id FROM drafts WHERE id = ?").bind(id).first()).toBeNull();
});

it("shows how many drafts there are", async () => {
  await post("/drafts", [["from", ours("hello")], ["subject", "Counted"], ["text", "x"]]);
  expect(await page("/")).toMatch(/Drafts<\/span><span class="count">\d+<span class="sr"> drafts<\/span>/);
});
