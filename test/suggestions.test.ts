import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { saveIdentity } from "../src/db";
import { storeInbound } from "../src/inbound";
import { sendMail } from "../src/send";
import { bytes, call, sessionCookie } from "./helpers";

const ours = `hello@${env.DOMAIN}`;
const receive = (from: string, extra = "") =>
  storeInbound(env, bytes(`From: ${from}
To: ${ours}
Subject: Hi
Message-ID: <${crypto.randomUUID()}@example.org>
${extra}Content-Type: text/plain

Hi
`));
const send = (to: string[], cc?: string[]) => sendMail(env, { from: ours, to, cc, subject: "Hi", text: "Hi" });
const suggestions = async (path = "/compose") => {
  const html = await (await call(path, { headers: { cookie: await sessionCookie() } })).text();
  const list = html.match(/<datalist id="people">([\s\S]*?)<\/datalist>/)![1];
  return [...list.matchAll(/<option value="([^"]*)"(?: label="([^"]*)")?/g)].map(([, address, label]) => label?.replace("&lt;", "<").replace("&gt;", ">") ?? address);
};

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM messages").run();
  vi.spyOn(env.EMAIL, "send").mockImplementation(async () => ({ messageId: `<${crypto.randomUUID()}@cf.example>` }));
});
afterEach(() => vi.restoreAllMocks());

it("suggests people you've written to first, then people who wrote to you, each once with their name", async () => {
  await receive("Ana Petrosyan <Ana@example.org>");
  await receive("Ben <ben@example.org>");
  await send(["ana@example.org"], ["cy@example.org"]);

  const people = await suggestions();

  expect(people.slice(0, 2).sort()).toEqual(["Ana Petrosyan <ana@example.org>", "cy@example.org"]);
  expect(people.slice(2)).toEqual(["Ben <ben@example.org>"]);
});

it("leaves out newsletters, no-reply senders, spam and trash", async () => {
  await receive("News <news@example.org>", "Authentication-Results: mx.cloudflare.net; dmarc=pass header.from=example.org\nList-Unsubscribe: <https://example.org/u>\nList-Unsubscribe-Post: List-Unsubscribe=One-Click\n");
  await receive("Shop <no-reply@example.org>");
  await receive("Bank <noreply@example.org>");
  for (const folder of ["spam", "trash"])
    await env.DB.prepare("UPDATE messages SET folder = ? WHERE id = ?").bind(folder, await receive(`${folder}@example.org`)).run();
  await env.DB.prepare("UPDATE messages SET folder = 'archive' WHERE id = ?").bind(await receive("kept@example.org")).run();

  expect(await suggestions()).toEqual(["kept@example.org"]);
});

it("offers suggestions in To, Cc and Bcc, in replies and drafts too", async () => {
  const id = await receive("Ana <ana@example.org>");
  const cookie = await sessionCookie();
  const draft = await call("/drafts", {
    method: "POST",
    headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ from: ours, text: "x" }),
  });
  const { id: draftId } = await draft.json<{ id: string }>();

  for (const path of ["/compose", `/compose?reply=${id}`, `/compose?draft=${draftId}`]) {
    expect(await suggestions(path)).toEqual(["Ana <ana@example.org>"]);
    const html = await (await call(path, { headers: { cookie } })).text();
    for (const field of ["to", "cc", "bcc"]) expect(html).toMatch(new RegExp(`<input id="${field}"[^>]*list="people"`));
  }
});

// Firefox matches what you type against the label only, not the address.
it("lets you find your own addresses by name or address", async () => {
  await saveIdentity(env, { address: ours, name: "Tigran", signature: "" }, false);
  const html = await (await call("/compose", { headers: { cookie: await sessionCookie() } })).text();
  expect(html).toContain(`<option value="${ours}" label="Tigran &lt;${ours}&gt;"`);
});
