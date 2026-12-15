import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import worker from "../src/index";

it("stores mail delivered to the email handler", async () => {
  const raw = `From: ana@example.org\r\nTo: hello@mkrat.am\r\nSubject: Ping\r\nMessage-ID: <ping-1@example.org>\r\nContent-Type: text/plain\r\n\r\nping\r\n`;
  const message = {
    from: "ana@example.org",
    to: "hello@mkrat.am",
    raw: new Response(raw).body!,
    rawSize: raw.length,
    setReject: () => expect.fail("message was rejected"),
  } as unknown as ForwardableEmailMessage;

  await worker.email(message, env);

  const row = await env.DB.prepare("SELECT subject FROM messages WHERE message_id = ?").bind("<ping-1@example.org>").first();
  expect(row).toEqual({ subject: "Ping" });
});
