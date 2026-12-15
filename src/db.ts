export const FOLDERS = ["inbox", "sent", "archive", "trash"] as const;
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
  cc_json: string;
  text: string | null;
  html: string | null;
  raw_key: string;
  size: number;
};

export type Attachment = { id: string; filename: string | null; content_type: string; size: number; r2_key: string };

const SUMMARY = `id, folder, thread_id, from_addr, from_name, to_json, subject, snippet, is_read, is_starred,
  has_attachments, created_at`;

export async function listMessages(
  env: Env,
  { folder, q, before, limit = 50 }: { folder?: Folder; q?: string; before?: number; limit?: number },
) {
  const like = q ? `%${q.replace(/[\\%_]/g, (ch) => "\\" + ch)}%` : null;
  const { results } = await env.DB.prepare(
    `SELECT ${SUMMARY} FROM messages
     WHERE (?1 IS NULL OR folder = ?1)
       AND (?2 IS NULL OR subject LIKE ?2 ESCAPE '\\' OR from_addr LIKE ?2 ESCAPE '\\'
            OR from_name LIKE ?2 ESCAPE '\\' OR snippet LIKE ?2 ESCAPE '\\')
       AND (?3 IS NULL OR created_at < ?3)
     ORDER BY created_at DESC LIMIT ?4`,
  )
    .bind(folder ?? null, like, before ?? null, limit + 1)
    .all<MessageSummary>();
  const more = results.length > limit;
  const messages = results.slice(0, limit);
  return { messages, cursor: more ? String(messages.at(-1)!.created_at) : null };
}

export const getMessage = (env: Env, id: string) =>
  env.DB.prepare("SELECT * FROM messages WHERE id = ?").bind(id).first<Message>();

export const openMessage = (env: Env, id: string) =>
  env.DB.prepare("UPDATE messages SET is_read = 1 WHERE id = ? RETURNING *").bind(id).first<Message>();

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

export const getAttachment = (env: Env, id: string) =>
  env.DB.prepare("SELECT * FROM attachments WHERE id = ?").bind(id).first<Attachment>();

export const unreadCounts = async (env: Env) =>
  Object.fromEntries(
    (
      await env.DB.prepare("SELECT folder, COUNT(*) AS n FROM messages WHERE is_read = 0 GROUP BY folder").all<{
        folder: Folder;
        n: number;
      }>()
    ).results.map((r) => [r.folder, r.n]),
  ) as Partial<Record<Folder, number>>;

export const listThread = async (env: Env, m: Message) =>
  (
    await env.DB.prepare(
      `SELECT ${SUMMARY} FROM messages WHERE thread_id = ? AND id <> ? AND folder <> 'trash' ORDER BY created_at`,
    )
      .bind(m.thread_id, m.id)
      .all<MessageSummary>()
  ).results;
