import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { listMessages, updateMessage } from "../src/db";
import { storeInbound } from "../src/inbound";
import { bytes, call, sessionCookie } from "./helpers";

const receive = (from: string, subject: string, body: string, extra = "") =>
  storeInbound(
    env,
    bytes(`From: ${from}
To: hello@${env.DOMAIN}
Cc: Bob Stone <bob@example.net>
Subject: ${subject}
Message-ID: <${crypto.randomUUID()}@example.org>
${extra}Content-Type: text/plain

${body}
`),
  );
const subjects = async (q: string) => (await listMessages(env, { q })).messages.map((m) => m.subject).sort();

it("finds words anywhere in the body, not just the start", async () => {
  await receive("ana@example.org", "Long letter", `${"filler ".repeat(100)}pomegranate at the end`);
  expect(await subjects("pomegranate")).toEqual(["Long letter"]);
});

it("matches the start of a word, like typing it", async () => {
  await receive("ana@example.org", "Quarterly invoice", "see attached");
  expect(await subjects("invo")).toEqual(["Quarterly invoice"]);
});

it("supports Gmail's search operators", async () => {
  const march = Date.UTC(2026, 2, 10);
  await receive("Ana Petrosyan <ana@example.org>", "Lunch plans", "Friday?");
  const old = await receive("Vardan <vardan@example.com>", "Old lunch", "Last year");
  await env.DB.prepare("UPDATE messages SET created_at = ? WHERE id = ?").bind(march, old).run();
  const starred = await receive("vardan@example.com", "Starred lunch", "keep");
  await updateMessage(env, starred, { is_starred: true, is_read: true });
  const archived = await receive("vardan@example.com", "Archived lunch", "done");
  await updateMessage(env, archived, { folder: "archive", is_read: true });
  await storeInbound(
    env,
    bytes(`From: vardan@example.com
To: hello@${env.DOMAIN}
Subject: Lunch receipt
Message-ID: <receipt-1@example.com>
Content-Type: multipart/mixed; boundary=b

--b
Content-Type: text/plain

receipt
--b
Content-Type: application/pdf; name=r.pdf
Content-Disposition: attachment; filename=r.pdf

JVBERi0=
--b--
`),
  );

  expect(await subjects("lunch from:ana")).toEqual(["Lunch plans"]);
  expect(await subjects('lunch from:"Ana Petrosyan"')).toEqual(["Lunch plans"]);
  expect(await subjects("lunch to:bob")).toEqual(["Archived lunch", "Lunch plans", "Old lunch", "Starred lunch"]);
  expect(await subjects("lunch has:attachment")).toEqual(["Lunch receipt"]);
  expect(await subjects("subject:receipt")).toEqual(["Lunch receipt"]);
  expect(await subjects("lunch is:starred")).toEqual(["Starred lunch"]);
  expect(await subjects("lunch in:archive")).toEqual(["Archived lunch"]);
  expect(await subjects("lunch before:2026-04-01")).toEqual(["Old lunch"]);
  expect(await subjects("lunch after:2026/04/01 is:unread")).toEqual(["Lunch plans", "Lunch receipt"]);
});

it("treats search syntax in plain words as plain words", async () => {
  await receive("ana@example.org", "Rock (and) roll", 'She said "AND" twice');
  for (const q of ['"AND', "(and)", "roll OR", "NEAR(x y)", "*", 'from:"', "in:nowhere"])
    expect(await listMessages(env, { q }), q).toBeDefined();
  expect(await subjects("(and) roll")).toEqual(["Rock (and) roll"]);
});

it("searches from the web UI too", async () => {
  await receive("ana@example.org", "Visible in UI", "kumquat");
  const html = await (await call("/?q=kumquat", { headers: { cookie: await sessionCookie() } })).text();
  expect(html).toContain("Visible in UI");
});
