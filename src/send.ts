import { z } from "zod";
import type { Message } from "./db";

const addressList = z.array(z.email()).max(50);
export const SendBody = z.object({
  from: z.email(),
  to: addressList.min(1),
  cc: addressList.optional(),
  bcc: addressList.optional(),
  subject: z.string().max(998).regex(/^[^\r\n]*$/, "Subject must be one line"),
  text: z.string(),
  html: z.string().optional(),
});
export type Outgoing = z.infer<typeof SendBody>;

export class SendError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 502,
  ) {
    super(message);
  }
}

const addresses = (json: string) => (JSON.parse(json) as { address: string }[]).map((r) => r.address);

export function replyDefaults(env: Env, parent: Message) {
  const ownAddress = [...addresses(parent.to_json), ...addresses(parent.cc_json)].find((a) =>
    a.toLowerCase().endsWith(`@${env.DOMAIN}`),
  );
  return {
    from: ownAddress ?? `hello@${env.DOMAIN}`,
    to: [parent.from_addr],
    subject: /^re:/i.test(parent.subject) ? parent.subject : `Re: ${parent.subject}`,
  };
}

export function replyAllCc(env: Env, parent: Message) {
  const seen = new Set([parent.from_addr.toLowerCase()]);
  return [...addresses(parent.to_json), ...addresses(parent.cc_json)].filter((a) => {
    const key = a.toLowerCase();
    if (seen.has(key) || key.endsWith(`@${env.DOMAIN}`)) return false;
    seen.add(key);
    return true;
  });
}

export async function sendMail(env: Env, mail: Outgoing, parent?: Message): Promise<string> {
  if (!mail.from.toLowerCase().endsWith(`@${env.DOMAIN}`))
    throw new SendError(`From must be an address @${env.DOMAIN}`, 400);

  const references = parent?.message_id
    ? [parent.refs ?? parent.in_reply_to, parent.message_id].filter(Boolean).join(" ")
    : null;
  const headers = parent?.message_id ? { "In-Reply-To": parent.message_id, References: references! } : undefined;
  const request = {
    from: mail.from,
    to: mail.to,
    cc: mail.cc?.length ? mail.cc : undefined,
    bcc: mail.bcc?.length ? mail.bcc : undefined,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    headers,
  };

  let messageId: string;
  try {
    ({ messageId } = await env.EMAIL.send(request));
  } catch (e) {
    throw new SendError((e as Error).message, 502);
  }

  const id = crypto.randomUUID();
  const rawKey = `sent/${id}.json`;
  const record = JSON.stringify(request);
  await env.BUCKET.put(rawKey, record);
  const recipients = (list?: string[]) => JSON.stringify((list ?? []).map((address) => ({ address, name: "" })));
  await env.DB.prepare(
    `INSERT INTO messages (id, folder, message_id, in_reply_to, refs, thread_id, from_addr, to_json, cc_json,
       subject, snippet, text, html, raw_key, size, is_read, created_at)
     VALUES (?, 'sent', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
  )
    .bind(
      id,
      messageId.startsWith("<") ? messageId : `<${messageId}>`,
      parent?.message_id ?? null,
      references,
      parent?.thread_id ?? id,
      mail.from,
      recipients(mail.to),
      recipients(mail.cc),
      mail.subject,
      mail.text.replace(/\s+/g, " ").trim().slice(0, 200),
      mail.text,
      mail.html ?? null,
      rawKey,
      record.length,
      Date.now(),
    )
    .run();
  return id;
}
