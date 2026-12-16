import PostalMime, { type Address } from "postal-mime";

const MAX_BODY_CHARS = 1_000_000;

const mailboxes = (list: Address[] = []) =>
  list.flatMap((a) => a.group ?? [a]).map(({ address, name }) => ({ address, name }));

// Email Routing puts its own Authentication-Results first; any further down came from the sender and can't be trusted.
const routingDmarc = (headers: { key: string; value: string }[]) => {
  const top = headers.find((h) => h.key === "authentication-results")?.value.trim();
  return top?.startsWith("mx.cloudflare.net;") ? (top.match(/\bdmarc=(\w+)/)?.[1] ?? "none") : null;
};

// RFC 8058: only an https link the sender asked to be POSTed to, and only when the sender is verified.
const oneClickUnsubscribe = (headers: { key: string; value: string }[], dmarc: string | null) => {
  const value = (key: string) => headers.find((h) => h.key === key)?.value ?? "";
  if (dmarc !== "pass" || !/^\s*List-Unsubscribe=One-Click\s*$/i.test(value("list-unsubscribe-post"))) return null;
  return value("list-unsubscribe").match(/<(https:\/\/[^>\s]+)>/)?.[1] ?? null;
};

const fitInRow = (body?: string) => (body && body.length <= MAX_BODY_CHARS ? body : null);

export async function storeInbound(env: Env, raw: Uint8Array): Promise<string> {
  const email = await PostalMime.parse(raw);
  const id = crypto.randomUUID();
  const rawKey = `raw/${id}.eml`;
  const from = mailboxes(email.from ? [email.from] : [])[0];
  const dmarc = routingDmarc(email.headers);
  const parents = [email.inReplyTo, ...(email.references ?? "").split(/\s+/)].filter(Boolean);

  await env.BUCKET.put(rawKey, raw);
  const attachments = await Promise.all(
    email.attachments.map(async (a, n) => {
      const key = `att/${id}/${n}`;
      await env.BUCKET.put(key, a.content);
      const size = typeof a.content === "string" ? new TextEncoder().encode(a.content).byteLength : a.content.byteLength;
      return { key, size, filename: a.filename, type: a.mimeType };
    }),
  );

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO messages (id, folder, message_id, in_reply_to, refs, dmarc, unsubscribe, thread_id, from_addr, from_name,
         to_json, cc_json, subject, snippet, text, html, raw_key, size, has_attachments, created_at)
       VALUES (?1,
         CASE WHEN ?18 = 'fail' OR EXISTS (SELECT 1 FROM blocked WHERE address = lower(?5)) THEN 'spam' ELSE 'inbox' END,
         ?2, ?3, ?17, ?18, ?19,
         COALESCE((SELECT thread_id FROM messages
                   WHERE message_id IN (SELECT value FROM json_each(?4))
                   ORDER BY created_at LIMIT 1), ?1),
         ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)`,
    ).bind(
      id,
      email.messageId ?? null,
      email.inReplyTo ?? null,
      JSON.stringify(parents),
      from?.address ?? "",
      from?.name || null,
      JSON.stringify(mailboxes(email.to)),
      JSON.stringify(mailboxes(email.cc)),
      email.subject ?? "",
      (email.text ?? "").replace(/\s+/g, " ").trim().slice(0, 200),
      fitInRow(email.text),
      fitInRow(email.html),
      rawKey,
      raw.byteLength,
      attachments.length ? 1 : 0,
      Date.now(),
      email.references?.trim().replace(/\s+/g, " ") || null,
      dmarc,
      oneClickUnsubscribe(email.headers, dmarc),
    ),
    ...attachments.map((a, n) =>
      env.DB.prepare(
        "INSERT INTO attachments (id, message_id, filename, content_type, size, r2_key) VALUES (?, ?, ?, ?, ?, ?)",
      ).bind(`${id}-${n}`, id, a.filename, a.type, a.size, a.key),
    ),
  ]);
  return id;
}
