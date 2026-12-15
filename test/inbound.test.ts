import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { storeInbound } from "../src/inbound";

const bytes = (s: string) => new TextEncoder().encode(s.replaceAll("\n", "\r\n"));

it("stores the message, its raw source and its attachment", async () => {
  const raw = bytes(`From: Ana Petrosyan <ana@example.org>
To: hello@mkrat.am
Cc: Bob <bob@example.org>
Subject: Invoice for November
Message-ID: <inv-1@example.org>
Date: Mon, 14 Dec 2026 10:00:00 +0000
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="b1"

--b1
Content-Type: text/plain; charset=utf-8

Hi, the invoice is attached.
--b1
Content-Type: application/pdf; name="invoice.pdf"
Content-Disposition: attachment; filename="invoice.pdf"
Content-Transfer-Encoding: base64

JVBERi0xLjQK
--b1--
`);

  const id = await storeInbound(env, raw);

  const row = await env.DB.prepare("SELECT * FROM messages WHERE id = ?").bind(id).first();
  expect(row).toMatchObject({
    folder: "inbox",
    message_id: "<inv-1@example.org>",
    thread_id: id,
    from_addr: "ana@example.org",
    from_name: "Ana Petrosyan",
    subject: "Invoice for November",
    snippet: "Hi, the invoice is attached.",
    size: raw.byteLength,
    has_attachments: 1,
    is_read: 0,
  });
  expect(JSON.parse(row!.to_json as string)).toEqual([{ address: "hello@mkrat.am", name: "" }]);
  expect(JSON.parse(row!.cc_json as string)).toEqual([{ address: "bob@example.org", name: "Bob" }]);

  const stored = await env.BUCKET.get(row!.raw_key as string);
  expect(new Uint8Array(await stored!.arrayBuffer())).toEqual(raw);

  const att = await env.DB.prepare("SELECT * FROM attachments WHERE message_id = ?").bind(id).first();
  expect(att).toMatchObject({ filename: "invoice.pdf", content_type: "application/pdf", size: 9 });
  const file = await env.BUCKET.get(att!.r2_key as string);
  expect(await file!.text()).toBe("%PDF-1.4\n");
});

it("puts a reply in the thread of the message it answers", async () => {
  const original = bytes(`From: ana@example.org
To: hello@mkrat.am
Subject: Lunch?
Message-ID: <lunch-1@example.org>
Content-Type: text/plain

Thursday?
`);
  const reply = bytes(`From: ana@example.org
To: hello@mkrat.am
Subject: Re: Lunch?
Message-ID: <lunch-3@example.org>
In-Reply-To: <lunch-2@mkrat.am>
References: <lunch-1@example.org> <lunch-2@mkrat.am>
Content-Type: text/plain

Great, see you then.
`);

  const first = await storeInbound(env, original);
  const second = await storeInbound(env, reply);

  const row = await env.DB.prepare("SELECT thread_id, in_reply_to FROM messages WHERE id = ?").bind(second).first();
  expect(row).toEqual({ thread_id: first, in_reply_to: "<lunch-2@mkrat.am>" });
});

it("starts a new thread when the answered message is unknown", async () => {
  const raw = bytes(`From: ana@example.org
To: hello@mkrat.am
Subject: Re: something old
Message-ID: <old-2@example.org>
In-Reply-To: <old-1@example.org>
Content-Type: text/plain

Following up.
`);

  const id = await storeInbound(env, raw);

  const row = await env.DB.prepare("SELECT thread_id FROM messages WHERE id = ?").bind(id).first();
  expect(row).toEqual({ thread_id: id });
});
