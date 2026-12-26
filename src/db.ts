import { waitUntil } from "cloudflare:workers";

export const FOLDERS = ["inbox", "sent", "archive", "trash", "spam"] as const;
export type Folder = (typeof FOLDERS)[number];

export type MessageSummary = {
  id: string;
  folder: Folder;
  thread_id: string;
  from_addr: string;
  from_name: string | null;
  to_json: string;
  subject: string;
  snippet: string;
  is_read: number;
  is_starred: number;
  has_attachments: number;
  created_at: number;
};

export type Message = MessageSummary & {
  message_id: string | null;
  in_reply_to: string | null;
  refs: string | null;
  dmarc: string | null;
  unsubscribe: string | null;
  cc_json: string;
  text: string | null;
  html: string | null;
  raw_key: string;
  size: number;
};

export type Attachment = { id: string; filename: string | null; content_type: string; size: number; r2_key: string };

const SUMMARY = `id, folder, thread_id, from_addr, from_name, to_json, subject, snippet, is_read, is_starred,
  has_attachments, created_at`;

// One word for the whole message: a single failure outweighs any number of deliveries.
const DELIVERY = `SELECT CASE
    WHEN SUM(status IN ('bounced', 'failed', 'rejected')) THEN 'failed'
    WHEN SUM(status = 'deferred') THEN 'delayed'
    WHEN SUM(status = 'sent') THEN 'sent'
    WHEN COUNT(*) THEN 'delivered' END
  FROM deliveries WHERE message_id = m.id`;

export type ListedMessage = MessageSummary & { count?: number; delivery: "failed" | "delayed" | "sent" | "delivered" | null };

type Search = {
  match: string | null;
  folder?: string;
  starred?: boolean;
  read?: boolean;
  attachment?: boolean;
  before?: number;
  after?: number;
};

const COLUMNS: Record<string, string> = { from: "sender", to: "recipients", subject: "subject" };

const phrase = (text: string, prefix: boolean) =>
  /[\p{L}\p{N}]/u.test(text) ? `"${text.replaceAll('"', '""')}"${prefix ? "*" : ""}` : null;

const day = (value: string) => {
  const [y, m, d] = value.split(/[-/]/).map(Number);
  return /^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(value) ? Date.UTC(y, m - 1, d) : undefined;
};

export function parseSearch(q: string): Search {
  const terms: string[] = [];
  const s: Search = { match: null };
  for (const [token, key, value = "", quoted, word] of q.matchAll(/(\w+):("[^"]*"?|\S*)|"([^"]*)"?|(\S+)/g)) {
    const op = key?.toLowerCase();
    const unquoted = value.replace(/^"|"$/g, "");
    if (op && op in COLUMNS) {
      const p = phrase(unquoted, !value.startsWith('"'));
      if (p) terms.push(`${COLUMNS[op]} : ${p}`);
    } else if (op === "in") s.folder = unquoted.toLowerCase();
    else if (op === "is" && /^(unread|read)$/i.test(unquoted)) s.read = unquoted.toLowerCase() === "read";
    else if (op === "is" && /^starred$/i.test(unquoted)) s.starred = true;
    else if (op === "has" && /^attachments?$/i.test(unquoted)) s.attachment = true;
    else if (op === "before" && day(unquoted) !== undefined) s.before = day(unquoted);
    else if (op === "after" && day(unquoted) !== undefined) s.after = day(unquoted);
    else if (quoted !== undefined) terms.push(phrase(quoted, false) ?? "");
    else for (const w of (word ?? token).split(/\s+/)) terms.push(phrase(w, true) ?? "");
  }
  s.match = terms.filter(Boolean).join(" ") || null;
  if (s.folder === "starred") [s.folder, s.starred] = [undefined, true];
  return s;
}

export async function listMessages(
  env: Env,
  {
    folder,
    q,
    before,
    starred = false,
    limit = 50,
    threads = false,
  }: { folder?: Folder; q?: string; before?: number; starred?: boolean; limit?: number; threads?: boolean },
) {
  const s = parseSearch(q ?? "");
  // ponytail: the window runs over every matching row before paging; keep a latest-per-thread table if mailboxes reach ~100k messages.
  const { results } = await env.DB.prepare(
    `SELECT ${SUMMARY}${threads ? ", count" : ""}, (${DELIVERY}) AS delivery FROM (
       SELECT ${SUMMARY.replace("is_read", "MIN(is_read) OVER t AS is_read")}, COUNT(*) OVER t AS count,
         ROW_NUMBER() OVER (PARTITION BY CASE WHEN ?10 THEN thread_id ELSE id END ORDER BY created_at DESC) AS n
       FROM messages
       WHERE (?1 IS NULL OR folder = ?1)
         AND (?2 IS NULL OR id IN (SELECT id FROM search WHERE search MATCH ?2))
         AND (?5 = 0 OR (is_starred = 1 AND folder NOT IN ('trash', 'spam')))
         AND (?6 IS NULL OR is_read = ?6)
         AND (?7 = 0 OR has_attachments = 1)
         AND (?8 IS NULL OR created_at < ?8)
         AND (?9 IS NULL OR created_at >= ?9)
       WINDOW t AS (PARTITION BY CASE WHEN ?10 THEN thread_id ELSE id END)
     ) m
     WHERE n = 1 AND (?3 IS NULL OR created_at < ?3)
     ORDER BY created_at DESC LIMIT ?4`,
  )
    .bind(
      s.folder ?? folder ?? null,
      s.match,
      before ?? null,
      limit + 1,
      starred || s.starred ? 1 : 0,
      s.read === undefined ? null : s.read ? 1 : 0,
      s.attachment ? 1 : 0,
      s.before ?? null,
      s.after ?? null,
      threads ? 1 : 0,
    )
    .all<ListedMessage>();
  const more = results.length > limit;
  const messages = results.slice(0, limit);
  return { messages, cursor: more ? String(messages.at(-1)!.created_at) : null };
}

export const getMessage = (env: Env, id: string) =>
  env.DB.prepare("SELECT * FROM messages WHERE id = ?").bind(id).first<Message>();

export const openMessage = async (env: Env, id: string) => {
  const [, opened] = await env.DB.batch<Message>([
    env.DB.prepare(
      "UPDATE messages SET is_read = 1 WHERE thread_id = (SELECT thread_id FROM messages WHERE id = ?) AND is_read = 0",
    ).bind(id),
    env.DB.prepare("SELECT * FROM messages WHERE id = ?").bind(id),
  ]);
  return opened.results[0] ?? null;
};

export const updateMessage = (
  env: Env,
  id: string,
  change: { is_read?: boolean; is_starred?: boolean; folder?: Folder },
) =>
  env.DB.prepare(
    `UPDATE messages SET is_read = COALESCE(?2, is_read), is_starred = COALESCE(?3, is_starred),
       folder = COALESCE(?4, folder)
     WHERE id = ?1 RETURNING ${SUMMARY}`,
  )
    .bind(id, change.is_read ?? null, change.is_starred ?? null, change.folder ?? null)
    .first<MessageSummary>();

export async function deleteMessage(env: Env, id: string): Promise<"trashed" | "purged" | null> {
  if (await env.DB.prepare("UPDATE messages SET folder = 'trash' WHERE id = ? AND folder <> 'trash' RETURNING id").bind(id).first())
    return "trashed";
  const keys = await env.DB.prepare(
    "SELECT r2_key AS key FROM attachments WHERE message_id = ?1 UNION ALL SELECT raw_key FROM messages WHERE id = ?1",
  )
    .bind(id)
    .all<{ key: string }>();
  if (!keys.results.length) return null;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM attachments WHERE message_id = ?").bind(id),
    env.DB.prepare("DELETE FROM messages WHERE id = ?").bind(id),
  ]);
  await env.BUCKET.delete(keys.results.map((k) => k.key));
  return "purged";
}

export const listAttachments = async (env: Env, messageId: string) =>
  (
    await env.DB.prepare("SELECT id, filename, content_type, size FROM attachments WHERE message_id = ? ORDER BY id")
      .bind(messageId)
      .all<Omit<Attachment, "r2_key">>()
  ).results;

export type Delivery = {
  recipient: string;
  status: "sent" | "deferred" | "delivered" | "complained" | "bounced" | "failed" | "rejected";
  detail: string | null;
};

export const listDeliveries = async (env: Env, messageId: string) =>
  (
    await env.DB.prepare("SELECT recipient, status, detail FROM deliveries WHERE message_id = ? ORDER BY recipient")
      .bind(messageId)
      .all<Delivery>()
  ).results;

export const angled = (messageId: string) => (messageId.startsWith("<") ? messageId : `<${messageId}>`);

export async function recordDelivery(
  env: Env,
  d: { messageId: string; recipient: string; status: string; detail: string | null; at: number },
) {
  const args = [angled(d.messageId), d.recipient, d.status, d.at] as const;
  const [, updated] = await env.DB.batch([
    // Reports can arrive twice, so only a change of status marks the message unread.
    env.DB.prepare(
      `UPDATE messages SET is_read = 0
       WHERE message_id = ?1 AND ?3 IN ('bounced', 'failed', 'rejected')
         AND id IN (SELECT message_id FROM deliveries WHERE recipient = lower(?2) AND status <> ?3 AND at <= ?4)`,
    ).bind(...args),
    env.DB.prepare(
      `UPDATE deliveries SET status = iif(at <= ?4, ?3, status), detail = iif(at <= ?4, ?5, detail), at = max(at, ?4)
       WHERE recipient = lower(?2) AND message_id IN (SELECT id FROM messages WHERE message_id = ?1)`,
    ).bind(...args, d.detail),
  ]);
  return updated.meta.changes > 0;
}

export const getAttachment = (env: Env, id: string) =>
  env.DB.prepare("SELECT * FROM attachments WHERE id = ?").bind(id).first<Attachment>();

export const unreadCounts = async (env: Env) =>
  Object.fromEntries(
    (
      await env.DB.prepare(
        `SELECT folder, COUNT(DISTINCT thread_id) AS n FROM messages WHERE is_read = 0 GROUP BY folder
         UNION ALL SELECT 'drafts', COUNT(*) FROM drafts WHERE status IN ('draft', 'failed')
         UNION ALL SELECT 'failed', COUNT(*) FROM drafts WHERE status = 'failed'`,
      ).all<{ folder: Folder | "drafts" | "failed"; n: number }>()
    ).results.map((r) => [r.folder, r.n]),
  ) as Partial<Record<Folder | "drafts" | "failed", number>>;

export const listThread = async (env: Env, m: Message) =>
  (
    await env.DB.prepare(
      `SELECT ${SUMMARY} FROM messages WHERE thread_id = ? AND id <> ? AND folder <> 'trash' ORDER BY created_at`,
    )
      .bind(m.thread_id, m.id)
      .all<MessageSummary>()
  ).results;

const idList = (ids: string[]) => JSON.stringify(ids);

export const conversationsOf = async (env: Env, ids: string[]) =>
  (
    await env.DB.prepare(
      `SELECT DISTINCT m.id, m.folder FROM messages m
       JOIN messages picked ON picked.thread_id = m.thread_id AND picked.folder = m.folder
       WHERE picked.id IN (SELECT value FROM json_each(?))`,
    )
      .bind(idList(ids))
      .all<{ id: string; folder: Folder }>()
  ).results;

export const forgetUnsubscribe = (env: Env, from: string) =>
  env.DB.prepare("UPDATE messages SET unsubscribe = NULL WHERE from_addr = ?").bind(from).run();

export const showsImages = async (env: Env, m: Message) =>
  m.dmarc === "pass" &&
  !!(await env.DB.prepare("SELECT 1 FROM image_senders WHERE address = lower(?)").bind(m.from_addr).first());

export const trustImages = (env: Env, m: Message) =>
  env.DB.prepare("INSERT OR IGNORE INTO image_senders (address) SELECT lower(?) WHERE ? = 'pass'").bind(m.from_addr, m.dmarc).run();

export const blockSenders = (env: Env, ids: string[]) =>
  env.DB.prepare(
    `INSERT OR IGNORE INTO blocked (address)
     SELECT DISTINCT lower(from_addr) FROM messages
     WHERE id IN (SELECT value FROM json_each(?)) AND folder <> 'sent' AND dmarc IS NOT 'fail' AND from_addr <> ''
     RETURNING address`,
  )
    .bind(idList(ids))
    .all<{ address: string }>()
    .then((r) => r.results.map((b) => b.address));

export const unblock = (env: Env, addresses: string[]) =>
  env.DB.prepare("DELETE FROM blocked WHERE address IN (SELECT lower(value) FROM json_each(?))").bind(idList(addresses)).run();

export const sendersOf = async (env: Env, ids: string[]) =>
  (
    await env.DB.prepare("SELECT DISTINCT from_addr AS a FROM messages WHERE id IN (SELECT value FROM json_each(?))")
      .bind(idList(ids))
      .all<{ a: string }>()
  ).results.map((r) => r.a);

export type Identity = { address: string; name: string; signature: string; is_default: number };

export const listIdentities = async (env: Env) =>
  (await env.DB.prepare("SELECT * FROM identities ORDER BY is_default DESC, address").all<Identity>()).results;

export const saveIdentity = (env: Env, i: Omit<Identity, "is_default">, isDefault: boolean) =>
  env.DB.batch([
    env.DB.prepare("UPDATE identities SET is_default = 0 WHERE ?").bind(isDefault ? 1 : 0),
    env.DB.prepare("INSERT OR REPLACE INTO identities (address, name, signature, is_default) VALUES (lower(?), ?, ?, ?)").bind(
      i.address,
      i.name,
      i.signature,
      isDefault ? 1 : 0,
    ),
  ]);

export const deleteIdentity = (env: Env, address: string) =>
  env.DB.prepare("DELETE FROM identities WHERE address = lower(?)").bind(address).run();

export type Contact = { address: string; name: string | null };

// ponytail: people last seen before the newest 1,000 messages of a folder aren't suggested; keep a contacts table if that's missed.
const newest = (folder: Folder) =>
  `SELECT * FROM (SELECT from_addr, from_name, to_json, cc_json, unsubscribe, created_at FROM messages
     WHERE folder = '${folder}' ORDER BY created_at DESC LIMIT 1000)`;

export const listContacts = async (env: Env) =>
  (
    await env.DB.prepare(
      `WITH received AS (${newest("inbox")} UNION ALL ${newest("archive")}), sent AS (${newest("sent")}),
       seen AS (
         SELECT value ->> 'address' AS address, NULL AS name, created_at, 1 AS written FROM sent, json_each(to_json)
         UNION ALL
         SELECT value ->> 'address', NULL, created_at, 1 FROM sent, json_each(cc_json)
         UNION ALL
         SELECT from_addr, nullif(from_name, ''), created_at, 0 FROM received
         WHERE from_addr <> '' AND unsubscribe IS NULL AND replace(from_addr, '-', '') NOT LIKE '%noreply%'
       )
       SELECT lower(address) AS address, max(name) AS name FROM seen
       GROUP BY lower(address) ORDER BY max(written) DESC, max(created_at) DESC LIMIT 2000`,
    ).all<Contact>()
  ).results;

export const listBlocked = async (env: Env) =>
  (await env.DB.prepare("SELECT address FROM blocked ORDER BY address").all<{ address: string }>()).results.map((r) => r.address);

export const foldersOf = async (env: Env, ids: string[]) =>
  (
    await env.DB.prepare("SELECT id, folder FROM messages WHERE id IN (SELECT value FROM json_each(?))")
      .bind(idList(ids))
      .all<{ id: string; folder: Folder }>()
  ).results;

export const updateMany = (env: Env, ids: string[], change: { is_read?: boolean; is_starred?: boolean; folder?: Folder }) =>
  env.DB.prepare(
    `UPDATE messages SET is_read = COALESCE(?2, is_read), is_starred = COALESCE(?3, is_starred),
       folder = COALESCE(?4, folder)
     WHERE id IN (SELECT value FROM json_each(?1))`,
  )
    .bind(idList(ids), change.is_read ?? null, change.is_starred ?? null, change.folder ?? null)
    .run();

export const toggleStar = (env: Env, id: string) =>
  env.DB.prepare("UPDATE messages SET is_starred = 1 - is_starred WHERE id = ? RETURNING is_starred")
    .bind(id)
    .first<{ is_starred: number }>();

export async function purgeTrash(env: Env, ids?: string[]) {
  const picked = ids ? idList(ids) : null;
  const inTrash = "folder = 'trash' AND (?1 IS NULL OR id IN (SELECT value FROM json_each(?1)))";
  const [files, messages] = await env.DB.batch<{ key: string }>([
    env.DB.prepare(
      `DELETE FROM attachments WHERE message_id IN (SELECT id FROM messages WHERE ${inTrash}) RETURNING r2_key AS key`,
    ).bind(picked),
    env.DB.prepare(`DELETE FROM messages WHERE ${inTrash} RETURNING raw_key AS key`).bind(picked),
  ]);
  const keys = [...files.results, ...messages.results].map((r) => r.key);
  // The messages are already gone, so the page doesn't wait for their files.
  waitUntil(removeFiles(env, keys));
  return messages.results.length;
}

async function removeFiles(env: Env, keys: string[]) {
  for (let i = 0; i < keys.length; i += 1000) await env.BUCKET.delete(keys.slice(i, i + 1000));
}

export type Draft = {
  id: string;
  from_addr: string;
  to_list: string;
  cc_list: string;
  bcc_list: string;
  subject: string;
  text: string;
  reply_to: string | null;
  updated_at: number;
  status: "draft" | "held" | "sending" | "failed";
  error: string | null;
};
export type DraftFile = Attachment & { draft_id: string | null };
export type DraftInput = { draft?: string; from: string; to: string; cc: string; bcc: string; subject: string; text: string; reply?: string; files: DraftFile[] };

const FILE = "id, filename, content_type, size, r2_key";

export async function findFiles(env: Env, ids: string[]) {
  if (!ids.length) return [];
  const { results } = await env.DB.prepare(
    `SELECT ${FILE}, NULL AS draft_id FROM attachments WHERE id IN (SELECT value FROM json_each(?1))
     UNION ALL SELECT ${FILE}, draft_id FROM draft_files WHERE id IN (SELECT value FROM json_each(?1))`,
  )
    .bind(idList(ids))
    .all<DraftFile>();
  return ids.flatMap((id) => results.find((f) => f.id === id) ?? []);
}

export const listDraftFiles = async (env: Env, draft: string) =>
  (await env.DB.prepare(`SELECT ${FILE}, draft_id FROM draft_files WHERE draft_id = ? ORDER BY rowid`).bind(draft).all<DraftFile>()).results;

export async function saveDraft(env: Env, d: DraftInput, uploads: File[] = []) {
  const id = d.draft || crypto.randomUUID();
  const kept = d.files.filter((f) => f.draft_id === id);
  const store = async (filename: string | null, content_type: string, content: ArrayBuffer): Promise<DraftFile> => {
    const file = crypto.randomUUID();
    const r2_key = `draft/${id}/${file}`;
    await env.BUCKET.put(r2_key, content);
    return { id: file, draft_id: id, filename, content_type, size: content.byteLength, r2_key };
  };
  // Copied, not shared: the message a file is forwarded from can be deleted before the draft is sent.
  const added = await Promise.all([
    ...d.files
      .filter((f) => f.draft_id !== id)
      .map(async (f) => store(f.filename, f.content_type, await (await env.BUCKET.get(f.r2_key))!.arrayBuffer())),
    ...uploads.map(async (f) => store(f.name, f.type, await f.arrayBuffer())),
  ]);
  const [, dropped] = await env.DB.batch<{ r2_key: string }>([
    env.DB.prepare(
      `INSERT INTO drafts (id, from_addr, to_list, cc_list, bcc_list, subject, text, reply_to, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
       ON CONFLICT (id) DO UPDATE SET from_addr = ?2, to_list = ?3, cc_list = ?4, bcc_list = ?5, subject = ?6, text = ?7,
         reply_to = ?8, updated_at = ?9, status = 'draft', error = NULL
       WHERE status IN ('draft', 'failed')`,
    ).bind(id, d.from, d.to, d.cc, d.bcc, d.subject, d.text, d.reply ?? null, Date.now()),
    env.DB.prepare(
      "DELETE FROM draft_files WHERE draft_id = ? AND id NOT IN (SELECT value FROM json_each(?)) RETURNING r2_key",
    ).bind(id, idList(kept.map((f) => f.id))),
    ...added.map((f) =>
      env.DB.prepare(`INSERT INTO draft_files (${FILE}, draft_id) VALUES (?, ?, ?, ?, ?, ?)`).bind(
        f.id, f.filename, f.content_type, f.size, f.r2_key, id,
      ),
    ),
  ]);
  if (dropped.results.length) await env.BUCKET.delete(dropped.results.map((f) => f.r2_key));
  return { id, files: [...kept, ...added] };
}

export const getDraft = (env: Env, id: string) => env.DB.prepare("SELECT * FROM drafts WHERE id = ?").bind(id).first<Draft>();
export const listDrafts = async (env: Env) =>
  (await env.DB.prepare("SELECT * FROM drafts ORDER BY updated_at DESC LIMIT 200").all<Draft>()).results;
export const draftInput = async (env: Env, d: Draft): Promise<DraftInput> => ({
  draft: d.id,
  from: d.from_addr,
  to: d.to_list,
  cc: d.cc_list,
  bcc: d.bcc_list,
  subject: d.subject,
  text: d.text,
  reply: d.reply_to ?? undefined,
  files: await listDraftFiles(env, d.id),
});

export const isOutgoing = async (env: Env, id: string | undefined) =>
  !!id && !!(await env.DB.prepare("SELECT 1 FROM drafts WHERE id = ? AND status IN ('held', 'sending')").bind(id).first());
export const holdDraft = (env: Env, id: string) =>
  env.DB.prepare("UPDATE drafts SET status = 'held', error = NULL WHERE id = ? AND status IN ('draft', 'failed')").bind(id).run();
export const releaseDraft = (env: Env, id: string) =>
  env.DB.prepare("UPDATE drafts SET status = 'draft' WHERE id = ? AND status = 'held' RETURNING id").bind(id).first<{ id: string }>();
export const claimHeld = (env: Env, id: string) =>
  env.DB.prepare("UPDATE drafts SET status = 'sending' WHERE id = ? AND status = 'held' RETURNING *").bind(id).first<Draft>();
export const failDraft = (env: Env, id: string, error: string) =>
  env.DB.prepare("UPDATE drafts SET status = 'failed', error = ? WHERE id = ? AND status = 'sending'").bind(error, id).run();

export async function deleteDraft(env: Env, id: string) {
  const [files] = await env.DB.batch<{ r2_key: string }>([
    env.DB.prepare("DELETE FROM draft_files WHERE draft_id = ? RETURNING r2_key").bind(id),
    env.DB.prepare("DELETE FROM drafts WHERE id = ?").bind(id),
  ]);
  if (files.results.length) await env.BUCKET.delete(files.results.map((f) => f.r2_key));
}
