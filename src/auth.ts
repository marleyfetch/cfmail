import type { Context } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

const sha256 = (s: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export const passwordMatches = async (env: Env, given: string) =>
  crypto.subtle.timingSafeEqual(await sha256(given), await sha256(env.ADMIN_PASSWORD));

export const startSession = (c: Context<{ Bindings: Env }>) =>
  setSignedCookie(c, "session", String(Date.now() + SESSION_MS), c.env.SESSION_SECRET, {
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_MS / 1000,
  });

export const endSession = (c: Context) => deleteCookie(c, "session", { path: "/", secure: true });

export const hasSession = async (c: Context<{ Bindings: Env }>) => {
  const expiresAt = await getSignedCookie(c, c.env.SESSION_SECRET, "session");
  return !!expiresAt && Number(expiresAt) >= Date.now();
};

export const requireSession = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  if (!(await hasSession(c))) return c.redirect("/login");
  await next();
});

export const requireKeyOrSession = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const bearer = c.req.header("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  const ok = bearer ? await keyIsValid(c.env, bearer) : await hasSession(c);
  if (!ok) return c.json({ error: "Unauthorized" }, 401);
  await next();
});

export const requireKey = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  const bearer = c.req.header("authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (!bearer || !(await keyIsValid(c.env, bearer))) return c.json({ error: "Unauthorized" }, 401);
  await next();
});

const keyIsValid = async (env: Env, key: string) =>
  !!(await env.DB.prepare("UPDATE api_keys SET last_used_at = ? WHERE hash = ? RETURNING id")
    .bind(Date.now(), hex(await sha256(key)))
    .first());

export async function createKey(env: Env, name: string) {
  const id = crypto.randomUUID();
  const key = `cfm_${hex(crypto.getRandomValues(new Uint8Array(24)).buffer)}`;
  await env.DB.prepare("INSERT INTO api_keys (id, name, prefix, hash, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(id, name, key.slice(0, 12), hex(await sha256(key)), Date.now())
    .run();
  return { id, key };
}

export const listKeys = async (env: Env) =>
  (
    await env.DB.prepare("SELECT id, name, prefix, created_at, last_used_at FROM api_keys ORDER BY created_at DESC").all<{
      id: string;
      name: string;
      prefix: string;
      created_at: number;
      last_used_at: number | null;
    }>()
  ).results;

export const deleteKey = (env: Env, id: string) => env.DB.prepare("DELETE FROM api_keys WHERE id = ?").bind(id).run();
