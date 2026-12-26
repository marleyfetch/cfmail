import { z } from "zod";
import { angled, findFiles, listIdentities, type Message } from "./db";

const MAX_FILES = 32;
// Cloudflare takes 25 MiB per message after base64, which adds a third.
export const MAX_FILE_BYTES = 18 * 1024 * 1024;
export const TOO_BIG = "Attachments can add up to 18 MB at most.";

const addressList = z.array(z.email()).max(50);
export const SendBody = z.object({
  from: z.email(),
  to: addressList.min(1),
  cc: addressList.optional(),
  bcc: addressList.optional(),
  subject: z.string().max(998).regex(/^[^\r\n]*$/, "Subject must be one line"),
  text: z.string(),
  html: z.string().optional(),
  attachments: z
    .array(
      z.union([
        z.object({ id: z.string().describe("id of an attachment on a stored message") }),
        z.object({
          filename: z.string().min(1).max(255),
          type: z.string().optional().describe("MIME type"),
          content: z.string().describe("the file, base64-encoded"),
        }),
      ]),
    )
    .optional(),
});
export type Outgoing = z.infer<typeof SendBody>;

export class SendError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 409 | 502,
  ) {
    super(message);
  }
}

export function checkFiles(files: { size: number }[]) {
  if (files.length > MAX_FILES) throw new SendError(`Attach ${MAX_FILES} files at most.`, 400);
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_FILE_BYTES) throw new SendError(TOO_BIG, 400);
}

const decode = (filename: string, content: string) => {
  try {
    return Uint8Array.fromBase64(content);
  } catch {
    throw new SendError(`${filename} isn't valid base64.`, 400);
  }
};

async function loadFiles(env: Env, wanted: NonNullable<Outgoing["attachments"]>) {
  const stored = await findFiles(env, wanted.flatMap((a) => ("id" in a ? a.id : [])));
  const files = wanted.map((a) => {
    if ("content" in a) {
      const content = decode(a.filename, a.content);
      return { filename: a.filename, type: a.type ?? "", size: content.byteLength, read: async () => content };
    }
    const f = stored.find((s) => s.id === a.id);
    if (!f) throw new SendError(`No attachment with the id ${a.id}.`, 400);
    const read = async () => new Uint8Array(await (await env.BUCKET.get(f.r2_key))!.arrayBuffer());
    return { filename: f.filename ?? "attachment", type: f.content_type, size: f.size, read };
  });
  checkFiles(files);
  return Promise.all(
    files.map(async (f) => ({
      disposition: "attachment" as const,
      // Both end up in MIME headers, where a line break would start a new one.
      filename: f.filename.replace(/\p{Cc}+/gu, " "),
      type: /^[\w.+-]+\/[\w.+-]+$/.test(f.type) ? f.type : "application/octet-stream",
      content: await f.read(),
    })),
  );
}

const addresses = (json: string) => (JSON.parse(json) as { address: string }[]).map((r) => r.address);

export async function defaultFrom(env: Env) {
  const [first] = await listIdentities(env);
  return first?.is_default ? first.address : `hello@${env.DOMAIN}`;
}

export function replyDefaults(env: Env, parent: Message, otherwise = `hello@${env.DOMAIN}`) {
  const ownAddress = [...addresses(parent.to_json), ...addresses(parent.cc_json)].find((a) =>
    a.toLowerCase().endsWith(`@${env.DOMAIN}`),
  );
  return {
    from: ownAddress ?? otherwise,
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

export function checkFrom(env: Env, from: string) {
  if (!from.toLowerCase().endsWith(`@${env.DOMAIN}`)) throw new SendError(`From must be an address @${env.DOMAIN}`, 400);
}

export async function sendMail(env: Env, mail: Outgoing, parent?: Message): Promise<string> {
  checkFrom(env, mail.from);

  const files = await loadFiles(env, mail.attachments ?? []);
  const name = await env.DB.prepare("SELECT name FROM identities WHERE address = lower(?)").bind(mail.from).first<string>("name");
  const references = parent?.message_id
    ? [parent.refs ?? parent.in_reply_to, parent.message_id].filter(Boolean).join(" ")
    : null;
  const headers = parent?.message_id ? { "In-Reply-To": parent.message_id, References: references! } : undefined;
  const request = {
    from: name ? { email: mail.from, name } : mail.from,
    to: mail.to,
    cc: mail.cc?.length ? mail.cc : undefined,
    bcc: mail.bcc?.length ? mail.bcc : undefined,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    headers,
    attachments: files.length ? files : undefined,
  };

  let messageId: string;
  try {
    ({ messageId } = await env.EMAIL.send(request));
  } catch (e) {
    throw new SendError((e as Error).message, 502);
  }

  const id = crypto.randomUUID();
  const rawKey = `sent/${id}.json`;
  const attachments = files.map(({ filename, type, content }, n) => ({ filename, type, size: content.byteLength, key: `att/${id}/${n}` }));
  const record = JSON.stringify({ ...request, attachments: files.length ? attachments : undefined });
  await Promise.all([env.BUCKET.put(rawKey, record), ...files.map((f, n) => env.BUCKET.put(attachments[n].key, f.content))]);
  const recipients = (list?: string[]) => JSON.stringify((list ?? []).map((address) => ({ address, name: "" })));
  const insert = env.DB.prepare(
    `INSERT INTO messages (id, folder, message_id, in_reply_to, refs, thread_id, from_addr, from_name, to_json, cc_json,
       subject, snippet, text, html, raw_key, size, has_attachments, is_read, created_at)
     VALUES (?, 'sent', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
  )
    .bind(
      id,
      angled(messageId),
      parent?.message_id ?? null,
      references,
      parent?.thread_id ?? id,
      mail.from,
      name || null,
      recipients(mail.to),
      recipients(mail.cc),
      mail.subject,
      mail.text.replace(/\s+/g, " ").trim().slice(0, 200),
      mail.text,
      mail.html ?? null,
      rawKey,
      attachments.reduce((sum, a) => sum + a.size, record.length),
      files.length ? 1 : 0,
      Date.now(),
    );
  await env.DB.batch([
    insert,
    env.DB.prepare("INSERT OR IGNORE INTO deliveries (message_id, recipient) SELECT ?, lower(value) FROM json_each(?)").bind(
      id,
      JSON.stringify([...mail.to, ...(mail.cc ?? []), ...(mail.bcc ?? [])]),
    ),
    ...attachments.map((a, n) =>
      env.DB.prepare(
        "INSERT INTO attachments (id, message_id, filename, content_type, size, r2_key) VALUES (?, ?, ?, ?, ?, ?)",
      ).bind(`${id}-${n}`, id, a.filename, a.type, a.size, a.key),
    ),
  ]);
  return id;
}
