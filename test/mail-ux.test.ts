import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { getMessage } from "../src/db";
import { storeInbound } from "../src/inbound";
import { bytes, call, sessionCookie } from "./helpers";

const ours = (local: string) => `${local}@${env.DOMAIN}`;
const page = async (path: string) => (await call(path, { headers: { cookie: await sessionCookie() } })).text();
const post = async (path: string, fields: Record<string, string> = {}) =>
  call(path, {
    method: "POST",
    headers: { cookie: await sessionCookie(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
const mail = (subject: string, extra = "", body = "hello") =>
  storeInbound(env, bytes(`From: Ana Petrosyan <ana@example.org>
To: ${ours("hello")}
Subject: ${subject}
Message-ID: <${crypto.randomUUID()}@example.org>
${extra}Content-Type: text/plain

${body}
`));

it("searches across every folder", async () => {
  const archived = await mail("Invoice from March");
  await post(`/m/${archived}/move`, { folder: "archive" });
  await mail("Invoice from April");

  const html = await page("/?q=invoice");

  expect(html).toContain("Invoice from March");
  expect(html).toContain("Invoice from April");
  expect(html).toContain('value="invoice"');
});

it("links to older messages when there are more than a page", async () => {
  for (let n = 0; n < 51; n++) await mail(`Bulk ${n}`);

  const first = await page("/");
  const older = first.match(/href="(\/\?folder=inbox&amp;cursor=\d+)"/)![1].replaceAll("&amp;", "&");

  expect(await page(older)).toContain("Bulk 0");
});

it("shows unread counts next to folders", async () => {
  const html = await page("/");
  const { n } = (await env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE folder = 'inbox' AND is_read = 0").first<{ n: number }>())!;

  expect(html).toMatch(new RegExp(`Inbox[\\s\\S]{0,80}>${n}<`));
});

it("shows the folder list beside the open message", async () => {
  const a = await mail("Side by side one");
  await mail("Side by side two");

  const html = await page(`/m/${a}`);

  expect(html).toContain("Side by side two");
});

it("shows the rest of the conversation", async () => {
  const first = await storeInbound(env, bytes(`From: ana@example.org
To: ${ours("hello")}
Subject: Trip plans
Message-ID: <trip-1@example.org>
Content-Type: text/plain

Shall we go?
`));
  const second = await storeInbound(env, bytes(`From: ana@example.org
To: ${ours("hello")}
Subject: Re: Trip plans
Message-ID: <trip-2@example.org>
In-Reply-To: <trip-1@example.org>
Content-Type: text/plain

Booked it.
`));

  expect(await page(`/m/${second}`)).toContain(`href="/m/${first}"`);
});

it("marks a message unread", async () => {
  const id = await mail("Read me later");
  await page(`/m/${id}`);

  const res = await post(`/m/${id}/unread`);

  expect(res.status).toBe(303);
  expect((await getMessage(env, id))!.is_read).toBe(0);
});

it("deletes a message forever from trash only", async () => {
  const id = await mail("Junk");
  expect((await post(`/m/${id}/delete`)).status).toBe(409);
  expect(await getMessage(env, id)).not.toBeNull();

  await post(`/m/${id}/move`, { folder: "trash" });
  const res = await post(`/m/${id}/delete`);

  expect(res.headers.get("location")).toBe("/?folder=trash");
  expect(await getMessage(env, id)).toBeNull();
});

it("blocks remote images until asked and opens links in a new tab", async () => {
  const id = await storeInbound(env, bytes(`From: news@example.org
To: ${ours("hello")}
Subject: Newsletter
Message-ID: <nl-1@example.org>
Content-Type: text/html

<p><a href="https://example.org">Read</a><img src="https://tracker.example/p.gif"></p>
`));

  const blocked = await page(`/m/${id}`);
  expect(blocked).toContain("img-src data: cid:");
  expect(blocked).toContain(`href="/m/${id}?images=1"`);
  expect(blocked).toContain("target=&quot;_blank&quot;");

  const shown = await page(`/m/${id}?images=1`);
  expect(shown).toContain("img-src https: data: cid:");
  expect(shown).not.toContain(`href="/m/${id}?images=1"`);
});

it("quotes the original in a reply", async () => {
  const id = await mail("Lunch?", "", "Noon at the usual place?");

  const html = await page(`/compose?reply=${id}`);

  expect(html).toMatch(/Ana Petrosyan wrote:\n&gt; Noon at the usual place\?/);
});
