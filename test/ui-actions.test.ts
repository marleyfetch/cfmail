import { env } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vitest";
import { getMessage } from "../src/db";
import { storeInbound } from "../src/inbound";
import { bytes, call, deliver, sessionCookie } from "./helpers";

const ours = (local: string) => `${local}@${env.DOMAIN}`;
const form = async (path: string, fields: Record<string, string>) =>
  call(path, {
    method: "POST",
    headers: { cookie: await sessionCookie(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
const page = async (path: string) => (await call(path, { headers: { cookie: await sessionCookie() } })).text();

afterEach(() => vi.restoreAllMocks());

it("sends a composed message and shows it in sent", async () => {
  const send = vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "<ui-1@cf.example>" });

  const res = await form("/compose", {
    from: ours("hello"),
    to: "ana@example.org, bob@example.org",
    cc: "",
    subject: "Team lunch",
    text: "Friday at noon?",
  });

  expect(res.status).toBe(303);
  expect(res.headers.get("location")).toBe("/");
  await deliver();
  expect(send.mock.calls[0][0]).toMatchObject({ to: ["ana@example.org", "bob@example.org"], subject: "Team lunch" });
  expect(await page("/?folder=sent")).toContain("Team lunch");
});

it("shows the send error and keeps what was typed", async () => {
  vi.spyOn(env.EMAIL, "send").mockRejectedValue(new Error("E_RECIPIENT_SUPPRESSED: recipient is suppressed"));

  await form("/compose", { from: ours("hello"), to: "ana@example.org", subject: "Hello", text: "Draft body" });
  await deliver();
  const id = (await env.DB.prepare("SELECT id FROM drafts WHERE text = 'Draft body'").first<string>("id"))!;
  const html = await page(`/compose?draft=${id}`);
  expect(html).toContain("E_RECIPIENT_SUPPRESSED");
  expect(html).toContain("Draft body");
});

it("prefills a reply from the original message", async () => {
  const id = await storeInbound(env, bytes(`From: Ana <ana@example.org>
To: ${ours("support")}
Subject: Login broken
Message-ID: <lb-1@example.org>
Content-Type: text/plain

I can't log in.
`));

  const html = await page(`/compose?reply=${id}`);

  expect(html).toContain(`value="${ours("support")}"`);
  expect(html).toContain('value="ana@example.org"');
  expect(html).toContain('value="Re: Login broken"');
  expect(html).toContain(`name="reply" value="${id}"`);
});

it("moves a message to the archive", async () => {
  const id = await storeInbound(env, bytes(`From: ana@example.org
To: ${ours("hello")}
Subject: Done deal
Message-ID: <dd-1@example.org>
Content-Type: text/plain

ok
`));

  const res = await form(`/m/${id}/move`, { folder: "archive" });

  expect(res.status).toBe(303);
  expect((await getMessage(env, id))!.folder).toBe("archive");
});

it("creates an API key, shows it once, and deletes it", async () => {
  const res = await form("/settings/keys", { name: "laptop" });
  expect(res.status).toBe(303);
  expect(res.headers.get("location")).toBe("/settings");
  const flash = res.headers.get("set-cookie")!.split(";")[0];

  const shown = await call("/settings", { headers: { cookie: `${await sessionCookie()}; ${flash}` } });
  const key = (await shown.text()).match(/cfm_[0-9a-f]{48}/)![0];
  expect(shown.headers.get("set-cookie")).toMatch(/^newkey=;.*Max-Age=0/);
  expect(shown.headers.get("cache-control")).toBe("no-store, no-transform");

  const settings = await page("/settings");
  expect(settings).toContain("laptop");
  expect(settings).not.toContain(key);
  expect(settings).toMatch(/cfmail \d+\.\d+\.\d+/);

  const { id } = (await env.DB.prepare("SELECT id FROM api_keys WHERE name = 'laptop'").first<{ id: string }>())!;
  await form(`/settings/keys/${id}/delete`, {});
  expect(await page("/settings")).not.toContain("laptop");
});

it("lists sent mail by recipient", async () => {
  vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "<to-1@cf.example>" });
  await form("/compose", { from: ours("hello"), to: "carol@example.org", subject: "For Carol", text: "hi" });
  await deliver();

  expect(await page("/?folder=sent")).toMatch(/To carol@example\.org[\s\S]*For Carol/);
});

it("returns to the folder the message was moved from", async () => {
  const id = await storeInbound(env, bytes(`From: ana@example.org
To: ${ours("hello")}
Subject: Back to inbox
Message-ID: <bti-1@example.org>
Content-Type: text/plain

ok
`));

  const res = await form(`/m/${id}/move`, { folder: "trash" });

  expect(res.headers.get("location")).toBe("/?folder=inbox");
});

it("styles pages with its own stylesheet only", async () => {
  const html = await (await call("/", { headers: { cookie: await sessionCookie() } })).text();
  expect(html).not.toContain('rel="stylesheet"');
  expect(html).toContain("<style>");
  expect((await call("/pico.css", { headers: { cookie: await sessionCookie() } })).status).toBe(404);
});

it("asks Cloudflare not to inject scripts into pages", async () => {
  expect((await call("/login")).headers.get("cache-control")).toBe("no-transform");
  expect((await call("/", { headers: { cookie: await sessionCookie() } })).headers.get("cache-control")).toBe("no-transform");
});

it("loads a same-origin script that shows times in the browser's timezone", async () => {
  const res = await call("/", { headers: { cookie: await sessionCookie() } });
  expect(res.headers.get("content-security-policy")).toContain("script-src 'self'");
  expect(res.headers.get("content-security-policy")).toContain("connect-src 'self'");
  expect(await res.text()).toMatch(/<script src="\/app.js\?v=\w+" defer/);

  const js = await call("/app.js");
  expect(js.headers.get("content-type")).toContain("javascript");
  expect(await js.text()).toContain("Intl.DateTimeFormat");
});

it("creates a read-only key from Settings and labels it", async () => {
  const res = await form("/settings/keys", { name: "assistant", read_only: "1" });
  expect(res.status).toBe(303);
  const settings = await page("/settings");
  expect(settings).toMatch(/assistant<\/td>[\s\S]*?Read only/);
});
