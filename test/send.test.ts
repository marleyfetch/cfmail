import { env } from "cloudflare:workers";
import { afterEach, expect, it, vi } from "vitest";
import { getMessage } from "../src/db";
import { storeInbound } from "../src/inbound";
import { replyDefaults, SendBody, SendError, sendMail } from "../src/send";

const bytes = (s: string) => new TextEncoder().encode(s.replaceAll("\n", "\r\n"));
const ours = (local: string) => `${local}@${env.DOMAIN}`;

afterEach(() => vi.restoreAllMocks());

it("sends through the binding and keeps a copy in sent", async () => {
  const send = vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "abc123@cf.example" });

  const id = await sendMail(env, { from: ours("hello"), to: ["ana@example.org"], subject: "Hi Ana", text: "How are you?" });

  expect(send).toHaveBeenCalledWith({
    from: ours("hello"),
    to: ["ana@example.org"],
    subject: "Hi Ana",
    text: "How are you?",
  });
  expect(await getMessage(env, id)).toMatchObject({
    folder: "sent",
    message_id: "<abc123@cf.example>",
    thread_id: id,
    from_addr: ours("hello"),
    to_json: JSON.stringify([{ address: "ana@example.org", name: "" }]),
    subject: "Hi Ana",
    text: "How are you?",
    is_read: 1,
  });
});

it("threads a reply to the message it answers", async () => {
  const send = vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "<r-1@cf.example>" });
  const parentId = await storeInbound(env, bytes(`From: Ana <ana@example.org>
To: ${ours("sales")}
Subject: Pricing question
Message-ID: <p-2@example.org>
In-Reply-To: <p-1@example.org>
Content-Type: text/plain

What does it cost?
`));
  const parent = (await getMessage(env, parentId))!;

  const defaults = replyDefaults(env, parent);
  expect(defaults).toEqual({ from: ours("sales"), to: ["ana@example.org"], subject: "Re: Pricing question" });
  const id = await sendMail(env, { ...defaults, text: "It's free." }, parent);

  expect(send.mock.calls[0][0]).toMatchObject({
    headers: { "In-Reply-To": "<p-2@example.org>", References: "<p-1@example.org> <p-2@example.org>" },
  });
  expect(await getMessage(env, id)).toMatchObject({ thread_id: parent.thread_id, in_reply_to: "<p-2@example.org>" });
});

it("keeps an existing Re: prefix", async () => {
  const parentId = await storeInbound(env, bytes(`From: ana@example.org
To: ${ours("hello")}
Subject: RE: Lunch
Message-ID: <l-1@example.org>
Content-Type: text/plain

ok
`));
  expect(replyDefaults(env, (await getMessage(env, parentId))!).subject).toBe("RE: Lunch");
});

it("refuses to send from another domain", async () => {
  const send = vi.spyOn(env.EMAIL, "send");

  await expect(
    sendMail(env, { from: "ceo@other.example", to: ["ana@example.org"], subject: "x", text: "x" }),
  ).rejects.toThrow(SendError);
  expect(send).not.toHaveBeenCalled();
});

it("refuses a subject that would add header lines", () => {
  for (const subject of ["Hi\r\nBcc: evil@example.org", "Hi\nBcc: evil@example.org", "Hi\rBcc: evil@example.org"])
    expect(SendBody.safeParse({ from: ours("hello"), to: ["ana@example.org"], subject, text: "x" }).success).toBe(false);
});


it("carries the whole References chain into a reply, and on into the reply after that", async () => {
  const send = vi
    .spyOn(env.EMAIL, "send")
    .mockResolvedValueOnce({ messageId: "<r-4@cf.example>" })
    .mockResolvedValueOnce({ messageId: "<r-6@cf.example>" });
  const parentId = await storeInbound(env, bytes(`From: Ana <ana@example.org>
To: ${ours("sales")}
Subject: Re: Pricing question
Message-ID: <c-3@example.org>
In-Reply-To: <c-2@example.org>
References: <c-1@example.org> <c-2@example.org>
Content-Type: text/plain

And for ten seats?
`));
  const parent = (await getMessage(env, parentId))!;
  const replyId = await sendMail(env, { ...replyDefaults(env, parent), text: "Same price." }, parent);
  expect(send.mock.calls[0][0].headers).toEqual({
    "In-Reply-To": "<c-3@example.org>",
    References: "<c-1@example.org> <c-2@example.org> <c-3@example.org>",
  });

  const ours4 = (await getMessage(env, replyId))!;
  await sendMail(env, { ...replyDefaults(env, ours4), to: ["ana@example.org"], text: "Also, a discount." }, ours4);
  expect(send.mock.calls[1][0].headers).toEqual({
    "In-Reply-To": "<r-4@cf.example>",
    References: "<c-1@example.org> <c-2@example.org> <c-3@example.org> <r-4@cf.example>",
  });
});
