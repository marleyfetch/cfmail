import { env } from "cloudflare:workers";
import { generateSignedCookie } from "hono/cookie";
import { expect, it } from "vitest";
import { storeInbound } from "../src/inbound";
import worker from "../src/index";

const BASE = "http://localhost";
const get = (path: string, cookie?: string) =>
  worker.fetch(new Request(BASE + path, { headers: cookie ? { cookie } : {} }), env);
const login = (password: string) =>
  worker.fetch(
    new Request(BASE + "/login", {
      method: "POST",
      headers: { origin: BASE, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ password }),
    }),
    env,
  );
const sessionCookie = async () => (await login("correct horse")).headers.get("set-cookie")!.split(";")[0];
const bytes = (s: string) => new TextEncoder().encode(s.replaceAll("\n", "\r\n"));

it("sends visitors without a session to the login page", async () => {
  const res = await get("/");
  expect(res.status).toBe(302);
  expect(res.headers.get("location")).toBe("/login");
});

it("rejects a wrong password without a session", async () => {
  const res = await login("wrong");
  expect(res.status).toBe(401);
  expect(res.headers.get("set-cookie")).toBeNull();
});

it("rejects a tampered session cookie", async () => {
  const cookie = (await sessionCookie()).replace(/.$/, (ch) => (ch === "A" ? "B" : "A"));
  expect((await get("/", cookie)).status).toBe(302);
});

it("rejects an expired session cookie", async () => {
  const expired = await generateSignedCookie("session", String(Date.now() - 1000), env.SESSION_SECRET);
  expect((await get("/", expired.split(";")[0])).status).toBe(302);
});

it("lists inbox mail after login", async () => {
  await storeInbound(env, bytes(`From: Ana Petrosyan <ana@example.org>
To: hello@mkrat.am
Subject: Quarterly numbers
Message-ID: <q-1@example.org>
Content-Type: text/plain

Numbers are in the sheet.
`));

  const res = await login("correct horse");
  expect(res.status).toBe(302);
  expect(res.headers.get("location")).toBe("/");
  const page = await (await get("/", res.headers.get("set-cookie")!.split(";")[0])).text();
  expect(page).toContain("Quarterly numbers");
  expect(page).toContain("Ana Petrosyan");
  expect(page).toContain("Numbers are in the sheet.");
});

it("shows a message with its HTML body in a sandboxed frame", async () => {
  const id = await storeInbound(env, bytes(`From: ana@example.org
To: hello@mkrat.am
Subject: Styled note
Message-ID: <s-1@example.org>
Content-Type: text/html

<p onclick="steal()">Hello <b>there</b></p><script>steal()</script>
`));

  const res = await get(`/m/${id}`, await sessionCookie());
  const page = await res.text();
  expect(res.status).toBe(200);
  expect(page).toContain("Styled note");
  const sandbox = page.match(/<iframe[^>]*sandbox="([^"]*)"/)![1];
  expect(sandbox).not.toMatch(/allow-scripts|allow-same-origin/);
  expect(page).toMatch(/<iframe[^>]*srcdoc="[^"]*&lt;b&gt;there&lt;\/b&gt;/);
  expect(page).not.toContain("<script>steal()</script>");
});

it("marks a message read when it is opened", async () => {
  const id = await storeInbound(env, bytes(`From: ana@example.org
To: hello@mkrat.am
Subject: Unread one
Message-ID: <unread-1@example.org>
Content-Type: text/plain

hi
`));

  await get(`/m/${id}`, await sessionCookie());

  const row = await env.DB.prepare("SELECT is_read FROM messages WHERE id = ?").bind(id).first();
  expect(row).toEqual({ is_read: 1 });
});

it("logging out ends every session, not just this browser's", async () => {
  const laptop = await sessionCookie();
  const phone = await sessionCookie();
  expect((await get("/", phone)).status).toBe(200);

  const out = await worker.fetch(
    new Request(BASE + "/logout", { method: "POST", headers: { origin: BASE, cookie: laptop } }),
    env,
  );
  expect(out.headers.get("location")).toBe("/login");

  expect((await get("/", laptop)).status).toBe(302);
  expect((await get("/", phone)).status).toBe(302);
  expect((await get("/", await sessionCookie())).status).toBe(200);
});

it("stops taking passwords from an address after five wrong ones in a minute", async () => {
  const attempt = (password: string) =>
    worker.fetch(
      new Request(BASE + "/login", {
        method: "POST",
        headers: { origin: BASE, "cf-connecting-ip": "203.0.113.9", "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ password }),
      }),
      env,
    );
  for (let i = 0; i < 5; i++) expect((await attempt("wrong")).status).toBe(401);
  const blocked = await attempt("correct horse");
  expect(blocked.status).toBe(429);
  expect(blocked.headers.get("set-cookie")).toBeNull();
  expect(await blocked.text()).toContain("Too many sign-in attempts");
});
