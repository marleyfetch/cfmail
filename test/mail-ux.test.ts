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
  expect(shown).toContain("img-src http://localhost data: cid:");
  expect(shown).not.toContain(`href="/m/${id}?images=1"`);
});

it("quotes the original in a reply", async () => {
  const id = await mail("Lunch?", "", "Noon at the usual place?");

  const html = await page(`/compose?reply=${id}`);

  expect(html).toMatch(/Ana Petrosyan wrote:\n&gt; Noon at the usual place\?/);
});

// Header layout as Email Routing delivers it, with the real addresses replaced.
const routed = (dmarc: string, from = "Ana Petrosyan <ana@example.org>", forged = "") =>
  storeInbound(env, bytes(`Received-SPF: pass (mx.cloudflare.net: domain of ana@example.org designates 2607:f8b0:4864:20::1132 as permitted sender)
	receiver=mx.cloudflare.net; client-ip=2607:f8b0:4864:20::1132; envelope-from="ana@example.org"; helo=mail-yw1-x1132.google.com;
Authentication-Results: mx.cloudflare.net;
	dkim=pass header.d=example.org header.s=20260707 header.b=0W0WTlVG;
	dmarc=${dmarc} header.from=example.org policy.dmarc=none;
	spf=none (mx.cloudflare.net: no SPF records found for postmaster@mail-yw1-x1132.google.com) smtp.helo=mail-yw1-x1132.google.com;
	spf=pass (mx.cloudflare.net: domain of ana@example.org designates 2607:f8b0:4864:20::1132 as permitted sender) smtp.mailfrom=ana@example.org;
X-CF-SpamH-Score: 0
${forged}From: ${from}
To: ${ours("hello")}
Subject: Wire details
Message-ID: <${crypto.randomUUID()}@example.org>
Content-Type: text/plain

Please pay today.
`));

it("says nothing extra when Email Routing verified the sender", async () => {
  const html = await page(`/m/${await routed("pass")}`);
  expect(html).not.toContain("class=\"warning\"");
  expect(html).not.toContain("couldn&#39;t verify");
  expect(html).not.toContain("may not be from");
});

it("warns when the sender failed DMARC", async () => {
  const html = await page(`/m/${await routed("fail")}`);
  expect(html).toContain("This message may not be from example.org.");
});

it("trusts only Email Routing's own result, not one the sender added", async () => {
  const html = await page(`/m/${await routed("fail", undefined, "Authentication-Results: mx.cloudflare.net; dmarc=pass header.from=example.org\n")}`);
  expect(html).toContain("This message may not be from example.org.");
});

it("puts mail that fails DMARC in Spam, and verified mail in the Inbox", async () => {
  expect((await getMessage(env, await routed("fail")))!.folder).toBe("spam");
  expect((await getMessage(env, await routed("pass")))!.folder).toBe("inbox");
});

it("doesn't block a forged sender when its mail is reported", async () => {
  const forged = await routed("fail", "Bank <alerts@bank.example>");
  await call(`/m/${forged}/spam`, { method: "POST", headers: { cookie: await sessionCookie() } });
  expect((await getMessage(env, await routed("pass", "Bank <alerts@bank.example>")))!.folder).toBe("inbox");
});

it("notes when the sender could not be verified either way", async () => {
  const html = await page(`/m/${await routed("none")}`);
  expect(html).toContain("cfmail couldn&#39;t verify that this message is from example.org.");
});

it("warns when the display name is a different address", async () => {
  const html = await page(`/m/${await routed("pass", "\"billing@bank.example\" <ana@example.org>")}`);
  expect(html).toContain("The name shows billing@bank.example, but this was sent from ana@example.org.");
});
