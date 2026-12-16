import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { storeInbound } from "../src/inbound";
import { bytes, call, sessionCookie } from "./helpers";

const page = async (path: string) => (await call(path, { headers: { cookie: await sessionCookie() } })).text();
const receive = () =>
  storeInbound(
    env,
    bytes(`From: Ana Petrosyan <ana@example.org>
To: hello@${env.DOMAIN}
Cc: bob@example.org
Subject: Keys
Message-ID: <${crypto.randomUUID()}@example.org>
Content-Type: text/plain

hello
`),
  );
const keyOf = (html: string, text: string) =>
  html.match(new RegExp(`<(?:a|button)[^>]*data-key="([^"]+)"[^>]*>\\s*${text}\\s*<`))?.[1];

it("gives the reader Gmail's keys", async () => {
  const html = await page(`/m/${await receive()}`);
  expect({
    reply: keyOf(html, "Reply"),
    replyAll: keyOf(html, "Reply all"),
    forward: keyOf(html, "Forward"),
    archive: keyOf(html, "Archive"),
    trash: keyOf(html, "Trash"),
    unread: keyOf(html, "Mark unread"),
    compose: keyOf(html, "Compose"),
    back: keyOf(html, "← Inbox"),
  }).toEqual({ reply: "r", replyAll: "a", forward: "f", archive: "e", trash: "#", unread: "U", compose: "c", back: "u" });
  expect(html).toMatch(/<button(?=[^>]*data-key="s")(?=[^>]*aria-pressed)/);
  expect(html).toMatch(/<input[^>]*type="search"[^>]*data-key="\/"/);
  expect(html).not.toContain("accesskey");
});

it("gives the selection toolbar the same keys", async () => {
  await receive();
  const html = await page("/?folder=inbox");
  expect({
    archive: keyOf(html, "Archive"),
    trash: keyOf(html, "Trash"),
    read: keyOf(html, "Read"),
    unread: keyOf(html, "Unread"),
    star: keyOf(html, "Star"),
  }).toEqual({ archive: "e", trash: "#", read: "I", unread: "U", star: "s" });
});

it("lists the shortcuts in a dialog that ? opens", async () => {
  const html = await page("/");
  const dialog = html.match(/<div[^>]*id="keys"[^>]*popover[\s\S]*?<\/div>/)?.[0] ?? "";
  expect(dialog).toContain("Keyboard shortcuts");
  for (const k of ["j", "k", "o", "x", "e", "#", "r", "a", "f", "c", "/", "s", "u", "?"]) expect(dialog).toContain(`<kbd>${k}</kbd>`);
});
