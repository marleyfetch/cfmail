import { env } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vitest";
import { getMessage } from "../src/db";
import { storeInbound } from "../src/inbound";
import { bytes, call, sessionCookie } from "./helpers";

const post = async (path: string, fields: [string, string][] = []) =>
  call(path, {
    method: "POST",
    headers: { cookie: await sessionCookie(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
const trashed = async () => {
  const id = await storeInbound(env, bytes(`From: ana@example.org
To: hello@${env.DOMAIN}
Subject: Big file
Message-ID: <${crypto.randomUUID()}@example.org>
Content-Type: multipart/mixed; boundary=b

--b
Content-Type: text/plain

Attached.
--b
Content-Type: application/octet-stream
Content-Disposition: attachment; filename="big.bin"

data
--b--
`));
  await env.DB.prepare("UPDATE messages SET folder = 'trash' WHERE id = ?").bind(id).run();
  return id;
};
const files = async (id: string) =>
  [...(await env.BUCKET.list({ prefix: `att/${id}/` })).objects, ...(await env.BUCKET.list({ prefix: `raw/${id}` })).objects].length;
const select = (ids: string[]): [string, string][] => [["action", "delete"], ...ids.map((id): [string, string] => ["id", id])];

afterEach(() => vi.restoreAllMocks());

it.each([
  ["one message", (id: string) => post(`/m/${id}/delete`)],
  ["selected messages", (id: string) => post("/bulk", select([id]))],
  ["all of Trash", () => post("/trash/empty")],
])("answers without waiting for storage when deleting %s, then removes the files", async (_, remove) => {
  const id = await trashed();
  expect(await files(id)).toBe(2);
  const real = env.BUCKET.delete.bind(env.BUCKET);
  let release = () => {};
  const slow = new Promise<void>((r) => (release = r));
  vi.spyOn(env.BUCKET, "delete").mockImplementation(async (keys) => {
    await slow;
    return real(keys);
  });

  const answer = await Promise.race([remove(id), new Promise<null>((r) => setTimeout(r, 2000, null))]);
  release();

  expect(answer?.status).toBe(303);
  expect(await getMessage(env, id)).toBeNull();
  await vi.waitFor(async () => expect(await files(id)).toBe(0));
});

it("deletes many messages in as many database calls as one", async () => {
  const calls = async (n: number) => {
    const ids = await Promise.all(Array.from({ length: n }, trashed));
    const prepare = vi.spyOn(env.DB, "prepare");
    await post("/bulk", select(ids));
    const count = prepare.mock.calls.length;
    prepare.mockRestore();
    for (const id of ids) expect(await getMessage(env, id)).toBeNull();
    return count;
  };
  expect(await calls(5)).toBe(await calls(1));
});

it("only deletes selected messages that are in Trash", async () => {
  const [picked, other] = [await trashed(), await trashed()];
  const kept = await trashed();
  await env.DB.prepare("UPDATE messages SET folder = 'archive' WHERE id = ?").bind(kept).run();
  await post("/bulk", select([picked, kept]));
  expect(await getMessage(env, picked)).toBeNull();
  expect(await getMessage(env, other)).not.toBeNull();
  expect(await getMessage(env, kept)).not.toBeNull();
  expect(await files(kept)).toBe(2);
});

it("names what is happening on the buttons that can take a while", async () => {
  const id = await trashed();
  const page = async (path: string) => (await call(path, { headers: { cookie: await sessionCookie() } })).text();
  const html = await page(`/m/${id}`);
  expect(html.match(/data-busy="Deleting…"/g)).toHaveLength(2);
  expect(html).toContain('data-busy="Emptying…"');
  expect(await page("/compose")).toContain('data-busy="Sending…"');
});
