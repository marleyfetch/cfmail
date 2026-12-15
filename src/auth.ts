import type { Context } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

const sha256 = (s: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export const passwordMatches = async (env: Env, given: string) =>
  crypto.subtle.timingSafeEqual(await sha256(given), await sha256(env.ADMIN_PASSWORD));

const generation = async (env: Env) =>
  (await env.DB.prepare("SELECT n FROM session_generation").first<number>("n")) ?? 0;

export const startSession = async (c: Context<{ Bindings: Env }>) =>
  setSignedCookie(c, "session", `${Date.now() + SESSION_MS}:${await generation(c.env)}`, c.env.SESSION_SECRET, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_MS / 1000,
  });

export const endAllSessions = async (c: Context<{ Bindings: Env }>) => {
  await c.env.DB.prepare("UPDATE session_generation SET n = n + 1").run();
  deleteCookie(c, "session", { path: "/", secure: true });
};

export const hasSession = async <E extends { Bindings: Env }>(c: Context<E>) => {
  const [expiresAt, gen = "0"] = ((await getSignedCookie(c, c.env.SESSION_SECRET, "session")) || "").split(":");
  return !!expiresAt && Number(expiresAt) >= Date.now() && Number(gen) === (await generation(c.env));
};

export const requireSession = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  if (!(await hasSession(c))) return c.redirect("/login");
  await next();
});

export type Auth = { Bindings: Env; Variables: { readOnly: boolean } };

export const requireKeyOrSession = createMiddleware<Auth>(async (c, next) => {
  const bearer = c.req.header("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (bearer) {
    const key = await findKey(c.env, bearer);
    if (!key) return c.json({ error: "Unauthorized" }, 401);
    c.set("readOnly", key.read_only === 1);
  } else if (!(await hasSession(c))) return c.json({ error: "Unauthorized" }, 401);
  await next();
});

export const requireKey = createMiddleware<Auth>(async (c, next) => {
  const bearer = c.req.header("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  const key = bearer && (await findKey(c.env, bearer));
  if (!key) return c.json({ error: "Unauthorized" }, 401);
  c.set("readOnly", key.read_only === 1);
  await next();
});

const findKey = async (env: Env, key: string) =>
  env.DB.prepare("UPDATE api_keys SET last_used_at = ? WHERE hash = ? RETURNING read_only")
    .bind(Date.now(), hex(await sha256(key)))
    .first<{ read_only: number }>();

export async function createKey(env: Env, name: string, readOnly = false) {
  const id = crypto.randomUUID();
  const key = `cfm_${hex(crypto.getRandomValues(new Uint8Array(24)).buffer)}`;
  await env.DB.prepare("INSERT INTO api_keys (id, name, prefix, hash, read_only, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, name, key.slice(0, 12), hex(await sha256(key)), readOnly ? 1 : 0, Date.now())
    .run();
  return { id, key };
}

export const listKeys = async (env: Env) =>
  (
    await env.DB.prepare("SELECT id, name, prefix, read_only, created_at, last_used_at FROM api_keys ORDER BY created_at DESC").all<{
      id: string;
      name: string;
      prefix: string;
      read_only: number;
      created_at: number;
      last_used_at: number | null;
    }>()
  ).results;

export const deleteKey = (env: Env, id: string) => env.DB.prepare("DELETE FROM api_keys WHERE id = ?").bind(id).run();
