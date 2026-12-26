import { runDurableObjectAlarm } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import worker from "../src/index";

export const BASE = "http://localhost";
export const bytes = (s: string) => new TextEncoder().encode(s.replaceAll("\n", "\r\n"));

export const call = (path: string, init: RequestInit = {}) =>
  worker.fetch(new Request(BASE + path, { ...init, headers: { origin: BASE, ...init.headers } }), env);

export const sessionCookie = async () =>
  (
    await call("/login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ password: "correct horse" }),
    })
  ).headers
    .get("set-cookie")!
    .split(";")[0];

export const createKey = async (name = "test", read_only = false) => {
  const res = await call("/api/keys", {
    method: "POST",
    headers: { cookie: await sessionCookie(), "content-type": "application/json" },
    body: JSON.stringify({ name, read_only }),
  });
  return (await res.json()) as { id: string; key: string };
};

// Ends the wait after Send for every held message.
export const deliver = async () => {
  const { results } = await env.DB.prepare("SELECT id FROM drafts WHERE status = 'held'").all<{ id: string }>();
  for (const { id } of results) await runDurableObjectAlarm(exports.Outbox.getByName(id));
};
