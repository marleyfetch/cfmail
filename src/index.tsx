import { exports } from "cloudflare:workers";
import { type Context, Hono } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import { api } from "./api";
import { appJs } from "./app-js";
import { mcp } from "./mcp";
import { z } from "zod";
import { createKey, deleteKey, endAllSessions, listKeys, passwordMatches, requireSession, startSession } from "./auth";
import {
  purgeTrash,
  FOLDERS,
  type Folder,
  deleteDraft,
  deleteIdentity,
  draftInput,
  blockSenders,
  conversationsOf,
  findFiles,
  showsImages,
  trustImages,
  forgetUnsubscribe,
  listBlocked,
  sendersOf,
  unblock,
  getDraft,
  holdDraft,
  isOutgoing,
  releaseDraft,
  getMessage,
  listContacts,
  listDrafts,
  listIdentities,
  saveDraft,
  saveIdentity,
  type Message,
  listAttachments,
  listDeliveries,
  listMessages,
  listThread,
  openMessage,
  toggleStar,
  unreadCounts,
  updateMany,
  updateMessage,
} from "./db";
import { fetchImage, inlineImages, proxyImages } from "./images";
import { storeInbound } from "./inbound";
import { storeDeliveries } from "./deliveries";
import { mailOf, Outbox } from "./outbox";
import { checkFiles, checkFrom, defaultFrom, MAX_FILE_BYTES, replyAllCc, replyDefaults, SendError, TOO_BIG } from "./send";
import {
  ComposeFiles,
  ComposePage,
  type ComposeValues,
  type Flash,
  fullDate,
  label,
  LoginPage,
  MailPage,
  namesOf,
  quoteReply,
  SettingsPage,
  type View,
} from "./ui";

const app = new Hono<{ Bindings: Env }>();

// Before the session check and the page headers: the sandboxed message frame has an opaque origin and may not send
// cookies, so the signature is the permission and the response sets its own headers.
app.get("/img/:sig", (c) => fetchImage(c.env.SESSION_SECRET, c.req.param("sig"), c.req.query("u") ?? ""));
// Cloudflare's Web Analytics injects a script into HTML it may transform, which the CSP then blocks.
app.use(async (c, next) => {
  await next();
  if (c.res.headers.get("content-type")?.startsWith("text/html"))
    c.res.headers.set("cache-control", [c.res.headers.get("cache-control"), "no-transform"].filter(Boolean).join(", "));
});
app.use(csrf());
app.use(
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      // A sandboxed message frame inherits this, and its 'self' never matches, so name the origin for proxied images.
      imgSrc: ["'self'", (c) => new URL(c.req.url).origin, "data:"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
    },
  }),
);

app.get("/login", (c) => c.html(<LoginPage />));
app.post("/login", async (c) => {
  // ponytail: Cloudflare always sends this header; only local dev and tests go without it, and without the limit.
  const ip = c.req.header("cf-connecting-ip");
  if (ip && !(await c.env.LOGIN_LIMIT.limit({ key: ip })).success) return c.html(<LoginPage failed="blocked" />, 429);
  const { password } = await c.req.parseBody();
  if (typeof password !== "string" || !(await passwordMatches(c.env, password)))
    return c.html(<LoginPage failed="wrong" />, 401);
  await startSession(c);
  return c.redirect("/");
});
app.post("/logout", async (c) => {
  await endAllSessions(c);
  return c.redirect("/login");
});

app.get("/app.js", (c) =>
  c.body(appJs, 200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=31536000, immutable" }),
);
app.route("/api", api);
app.route("/mcp", mcp);

app.use("/*", requireSession);

const FLASH_OPTS = { path: "/", httpOnly: true, secure: true, sameSite: "Lax" } as const;
const flash = (c: Context<{ Bindings: Env }>, f: Flash) =>
  setSignedCookie(c, "flash", JSON.stringify(f), c.env.SESSION_SECRET, { ...FLASH_OPTS, maxAge: 60 });
const takeFlash = async (c: Context<{ Bindings: Env }>): Promise<Flash | undefined> => {
  const raw = await getSignedCookie(c, c.env.SESSION_SECRET, "flash");
  if (!raw) return;
  deleteCookie(c, "flash", FLASH_OPTS);
  return JSON.parse(raw);
};
const plural = (n: number, what = "message") => `${n} ${what}${n === 1 ? "" : "s"}`;
const moved = (to: Folder) => (to === "archive" ? "archived" : `moved to ${label(to)}`);
const backTo = (back: unknown, fallback: string) =>
  typeof back === "string" && back.startsWith("/") && !back.startsWith("//") ? back : fallback;
const byFolder = (rows: { id: string; folder: Folder }[]) => {
  const undo: Partial<Record<Folder, string[]>> = {};
  for (const r of rows) (undo[r.folder] ??= []).push(r.id);
  return undo;
};

const isView = (v: string | undefined): v is View => v === "starred" || v === "drafts" || FOLDERS.includes(v as Folder);
const listView = async (c: Context<{ Bindings: Env }>, view: View, q?: string) => {
  const cursor = Number(c.req.query("cursor")) || undefined;
  const drafts = !q && view === "drafts";
  const [list, counts, flash, draftRows] = await Promise.all([
    drafts
      ? { messages: [], cursor: null }
      : listMessages(c.env, {
          folder: q || view === "starred" ? undefined : (view as Folder),
          starred: !q && view === "starred",
          q,
          before: cursor,
          threads: true,
        }),
    unreadCounts(c.env),
    takeFlash(c),
    drafts ? listDrafts(c.env) : undefined,
  ]);
  return { folder: view, q, counts, flash, drafts: draftRows, ...list };
};
app.get("/", async (c) => {
  const asked = c.req.query("folder");
  const q = c.req.query("q")?.trim() || undefined;
  return c.html(<MailPage {...await listView(c, isView(asked) ? asked : "inbox", q)} />);
});
app.get("/m/:id", async (c) => {
  const m = await openMessage(c.env, c.req.param("id"));
  if (!m) return c.notFound();
  const [view, attachments, deliveries, thread, trusted] = await Promise.all([
    listView(c, m.folder),
    listAttachments(c.env, m.id),
    listDeliveries(c.env, m.id),
    listThread(c.env, m),
    showsImages(c.env, m),
  ]);
  const images = trusted || c.req.query("images") === "1";
  const origin = new URL(c.req.url).origin;
  if (m.html?.includes("cid:")) m.html = await inlineImages(c.env.BUCKET, m.raw_key, m.html);
  if (images && m.html) m.html = await proxyImages(m.html, c.env.SESSION_SECRET, origin);
  const open = {
    m,
    attachments,
    deliveries,
    thread,
    images,
    origin,
    offerAlways: images && !trusted && m.dmarc === "pass",
    replyAll: replyAllCc(c.env, m).length > 0,
  };
  return c.html(<MailPage {...view} open={open} />);
});
app.post("/m/:id/move", async (c) => {
  const { folder } = await c.req.parseBody();
  const to = z.enum(FOLDERS).parse(folder);
  const before = await conversationsOf(c.env, [c.req.param("id")]);
  if (!before.length) return c.notFound();
  await updateMany(c.env, before.map((r) => r.id), { folder: to });
  const text = to === "archive" ? "Archived." : `Moved to ${label(to)}.`;
  await flash(c, { text, undo: byFolder(before) });
  return c.redirect(`/?folder=${before[0].folder}`, 303);
});
const reportSpam = async (c: Context<{ Bindings: Env }>, ids: string[]) => {
  const before = await conversationsOf(c.env, ids);
  const blocked = await blockSenders(c.env, before.map((r) => r.id));
  await updateMany(c.env, before.map((r) => r.id), { folder: "spam" });
  const from = blocked.length === 1 ? blocked[0] : `${blocked.length} senders`;
  const text = `${ids.length === 1 ? "Reported as spam." : `${plural(ids.length)} reported as spam.`}${blocked.length ? ` New mail from ${from} goes to Spam.` : ""}`;
  await flash(c, { text, undo: byFolder(before), unblock: blocked });
  return before;
};
const notSpam = async (c: Context<{ Bindings: Env }>, ids: string[]) => {
  const before = await conversationsOf(c.env, ids);
  await unblock(c.env, await sendersOf(c.env, ids));
  await updateMany(c.env, before.map((r) => r.id), { folder: "inbox" });
  await flash(c, { text: `${ids.length === 1 ? "Moved" : `${plural(ids.length)} moved`} to Inbox. Their senders aren't blocked.`, undo: byFolder(before) });
  return before;
};
app.post("/m/:id/spam", async (c) => {
  const before = await reportSpam(c, [c.req.param("id")]);
  return before.length ? c.redirect(`/?folder=${before[0].folder}`, 303) : c.notFound();
});
app.post("/m/:id/notspam", async (c) => {
  const before = await notSpam(c, [c.req.param("id")]);
  return before.length ? c.redirect(`/?folder=${before[0].folder}`, 303) : c.notFound();
});
app.post("/m/:id/images", async (c) => {
  const m = await getMessage(c.env, c.req.param("id"));
  if (!m) return c.notFound();
  await trustImages(c.env, m);
  return c.redirect(`/m/${m.id}`, 303);
});
app.post("/m/:id/unsubscribe", async (c) => {
  const m = await getMessage(c.env, c.req.param("id"));
  if (!m?.unsubscribe) return c.notFound();
  const res = await fetch(m.unsubscribe, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "List-Unsubscribe=One-Click",
  }).catch(() => null);
  const who = m.from_name || m.from_addr;
  if (res?.ok) await forgetUnsubscribe(c.env, m.from_addr);
  await flash(c, { text: res?.ok ? `Unsubscribed from ${who}.` : `${who} didn't confirm the unsubscribe. Try the link in the message.` });
  return c.redirect(`/m/${m.id}`, 303);
});
app.post("/m/:id/unread", async (c) => {
  const m = await updateMessage(c.env, c.req.param("id"), { is_read: false });
  if (!m) return c.notFound();
  await flash(c, { text: "Marked as unread." });
  return c.redirect(`/?folder=${m.folder}`, 303);
});
app.post("/m/:id/star", async (c) => {
  const id = c.req.param("id");
  return (await toggleStar(c.env, id)) ? c.redirect(`/m/${id}`, 303) : c.notFound();
});
app.post("/m/:id/delete", async (c) => {
  const m = await getMessage(c.env, c.req.param("id"));
  if (!m) return c.notFound();
  if (m.folder !== "trash") return c.text("Move the message to Trash before deleting it forever.", 409);
  await purgeTrash(c.env, (await conversationsOf(c.env, [m.id])).map((r) => r.id));
  await flash(c, { text: "Deleted forever." });
  return c.redirect("/?folder=trash", 303);
});

const BulkAction = z.enum(["archive", "trash", "inbox", "read", "unread", "star", "unstar", "delete", "spam", "notspam"]);
app.post("/bulk", async (c) => {
  const body = await c.req.parseBody({ all: true });
  const ids = z.array(z.string()).min(1).max(100).parse([body.id ?? []].flat());
  const action = BulkAction.parse(body.action);
  const back = backTo(body.back, "/");
  const n = plural(ids.length);
  if (action === "spam") await reportSpam(c, ids);
  else if (action === "notspam") await notSpam(c, ids);
  else if (action === "archive" || action === "trash" || action === "inbox") {
    const before = await conversationsOf(c.env, ids);
    await updateMany(c.env, before.map((r) => r.id), { folder: action });
    await flash(c, { text: `${n} ${moved(action)}.`, undo: byFolder(before) });
  } else if (action === "delete") {
    const deleted = await purgeTrash(c.env, (await conversationsOf(c.env, ids)).map((r) => r.id));
    await flash(c, { text: `${plural(deleted)} deleted forever.` });
  } else {
    const change = action === "read" || action === "unread" ? { is_read: action === "read" } : { is_starred: action === "star" };
    await updateMany(c.env, action === "read" ? (await conversationsOf(c.env, ids)).map((r) => r.id) : ids, change);
    await flash(c, { text: `${n} ${action === "read" || action === "unread" ? `marked as ${action}` : `${action}red`}.` });
  }
  return c.redirect(back, 303);
});
app.post("/restore", async (c) => {
  const body = await c.req.parseBody({ all: true });
  const pairs = [body.restore ?? []].flat().map((r) => z.string().parse(r).split(":"));
  const groups: Partial<Record<Folder, string[]>> = {};
  for (const [id, folder] of pairs) (groups[z.enum(FOLDERS).parse(folder)] ??= []).push(id);
  for (const [folder, ids] of Object.entries(groups)) await updateMany(c.env, ids, { folder: folder as Folder });
  await unblock(c.env, [body.unblock ?? []].flat().map((a) => z.string().parse(a)));
  await flash(c, { text: "Undone." });
  return c.redirect(backTo(body.back, `/?folder=${pairs[0]?.[1] ?? "inbox"}`), 303);
});
app.post("/trash/empty", async (c) => {
  const n = await purgeTrash(c.env);
  await flash(c, { text: `Trash emptied: ${plural(n)} deleted forever.` });
  return c.redirect("/?folder=trash", 303);
});

const forwardBody = (m: Message) =>
  `\n\n---------- Forwarded message ----------\nFrom: ${m.from_name ? `${m.from_name} <${m.from_addr}>` : m.from_addr}\n` +
  `Date: ${fullDate(m.created_at)}\nSubject: ${m.subject}\nTo: ${namesOf(m.to_json)}\n\n${m.text ?? m.snippet}`;

const fileIds = (f: Record<string, unknown>) => z.array(z.string()).parse([f.file ?? []].flat());
// An empty file picker still posts one nameless file.
const uploadsIn = (f: Record<string, unknown>) =>
  [f.files ?? []].flat().filter((x): x is File => x instanceof File && x.name !== "");
const composeValues = async (env: Env, f: Record<string, unknown>) => {
  const str = (k: string, max = 10_000) => z.string().max(max).catch("").parse(f[k] ?? "");
  return {
    draft: z.uuid().optional().catch(undefined).parse(f.draft || undefined),
    from: str("from", 320),
    to: str("to"),
    cc: str("cc"),
    bcc: str("bcc"),
    subject: str("subject", 998),
    text: z.string().max(500_000).parse(f.text ?? ""),
    reply: str("reply", 64) || undefined,
    files: await findFiles(env, fileIds(f)),
  };
};

const ON_ITS_WAY = "This message is already being sent.";
app.get("/compose", async (c) => {
  const saved = c.req.query("draft") ? await getDraft(c.env, c.req.query("draft")!) : null;
  if (saved) {
    const values = await draftInput(c.env, saved);
    const error = saved.status === "held" || saved.status === "sending" ? ON_ITS_WAY : (saved.error ?? undefined);
    const [counts, f, identities, contacts] = await Promise.all([
      unreadCounts(c.env),
      takeFlash(c),
      listIdentities(c.env),
      listContacts(c.env),
    ]);
    return c.html(<ComposePage domain={c.env.DOMAIN} identities={identities} contacts={contacts} counts={counts} values={values} error={error} flash={f} />);
  }
  const [reply, forward] = await Promise.all(
    [c.req.query("reply"), c.req.query("forward")].map((id) => (id ? getMessage(c.env, id) : null)),
  );
  let values: ComposeValues = { draft: crypto.randomUUID(), from: await defaultFrom(c.env), to: "", cc: "", bcc: "", subject: "", text: "", files: [] };
  if (reply) {
    const d = replyDefaults(c.env, reply, values.from);
    const cc = c.req.query("all") ? replyAllCc(c.env, reply) : [];
    values = { ...values, from: d.from, to: d.to.join(", "), cc: cc.join(", "), subject: d.subject, text: quoteReply(reply), reply: reply.id };
  } else if (forward) {
    const subject = /^fwd?:/i.test(forward.subject) ? forward.subject : `Fwd: ${forward.subject}`;
    values = { ...values, from: replyDefaults(c.env, forward, values.from).from, subject, text: forwardBody(forward), files: await listAttachments(c.env, forward.id) };
  }
  const [counts, f, identities, contacts] = await Promise.all([
    unreadCounts(c.env),
    takeFlash(c),
    listIdentities(c.env),
    listContacts(c.env),
  ]);
  const signature = identities.find((i) => i.address === values.from.toLowerCase())?.signature;
  // Mail apps hide everything after "-- ", so only use it when no quote follows.
  if (signature) values.text = `\n\n${values.text ? "" : "-- \n"}${signature}${values.text}`;
  return c.html(<ComposePage domain={c.env.DOMAIN} identities={identities} contacts={contacts} counts={counts} values={values} flash={f} />);
});
const uploadLimit = bodyLimit({ maxSize: MAX_FILE_BYTES + 2 * 1024 * 1024, onError: (c) => c.text(TOO_BIG, 413) });
const storeDraft = async (env: Env, values: Awaited<ReturnType<typeof composeValues>>, uploads: File[]) => {
  if (await isOutgoing(env, values.draft)) throw new SendError(ON_ITS_WAY, 409);
  checkFiles([...values.files, ...uploads]);
  return saveDraft(env, values, uploads);
};
app.post("/compose", uploadLimit, async (c) => {
  const f = await c.req.parseBody({ all: true });
  const values = await composeValues(c.env, f);
  const uploads = uploadsIn(f);
  const save = f.intent === "save";
  const held = async (id: string) => {
    await flash(c, { text: "Sending…", unsend: id });
    return c.redirect(values.reply ? `/m/${values.reply}` : "/", 303);
  };
  try {
    if (!save && values.draft && (await isOutgoing(c.env, values.draft))) return held(values.draft);
    if (values.files.length < fileIds(f).length)
      throw new SendError("A file you attached has been deleted. Attach it again, or send without it.", 400);
    const draft = await storeDraft(c.env, values, uploads);
    if (save) {
      await flash(c, { text: "Draft saved." });
      return c.redirect(`/compose?draft=${draft.id}`, 303);
    }
    Object.assign(values, { draft: draft.id, files: draft.files });
    checkFrom(c.env, mailOf(values).from);
    // The timer first: if the second step fails, the timer finds nothing to send, and the draft is still there.
    await exports.Outbox.getByName(draft.id).hold(draft.id);
    await holdDraft(c.env, draft.id);
    return held(draft.id);
  } catch (e) {
    const [identities, contacts] = await Promise.all([listIdentities(c.env), listContacts(c.env)]);
    const page = (error: string) => <ComposePage domain={c.env.DOMAIN} identities={identities} contacts={contacts} counts={{}} values={values} error={error} />;
    if (e instanceof z.ZodError) return c.html(page("Check the addresses. Each one must be a full email address."), 400);
    if (e instanceof SendError) return c.html(page(`Not sent: ${e.message}`), e.status);
    throw e;
  }
});
app.post("/compose/undo", async (c) => {
  const { draft } = await c.req.parseBody();
  const undone = await releaseDraft(c.env, z.string().parse(draft));
  await flash(c, { text: undone ? "Undone. The message wasn't sent." : "Too late to undo." });
  return c.redirect(undone ? `/compose?draft=${undone.id}` : "/", 303);
});
app.post("/drafts", uploadLimit, async (c) => {
  const f = await c.req.parseBody({ all: true });
  try {
    const { id, files } = await storeDraft(c.env, await composeValues(c.env, f), uploadsIn(f));
    return c.json({ id, files: String(<ComposeFiles files={files} />) });
  } catch (e) {
    if (e instanceof SendError) return c.text(e.message, e.status);
    throw e;
  }
});
app.post("/drafts/discard", async (c) => {
  const values = await composeValues(c.env, await c.req.parseBody({ all: true }));
  if (values.draft) await deleteDraft(c.env, values.draft);
  await flash(c, { text: "Draft discarded." });
  return c.redirect(values.reply ? `/m/${values.reply}` : "/", 303);
});

const FLASH = { path: "/settings", httpOnly: true, secure: true, sameSite: "Strict" } as const;
app.get("/settings", async (c) => {
  const newKey = (await getSignedCookie(c, c.env.SESSION_SECRET, "newkey")) || undefined;
  if (newKey) {
    deleteCookie(c, "newkey", FLASH);
    c.header("cache-control", "no-store");
  }
  const [counts, keys, f, blocked, identities] = await Promise.all([
    unreadCounts(c.env),
    listKeys(c.env),
    takeFlash(c),
    listBlocked(c.env),
    listIdentities(c.env),
  ]);
  return c.html(
    <SettingsPage domain={c.env.DOMAIN} counts={counts} keys={keys} newKey={newKey} flash={f} blocked={blocked} identities={identities} />,
  );
});
app.post("/settings/keys", async (c) => {
  const { name, read_only } = await c.req.parseBody();
  const { key } = await createKey(c.env, z.string().min(1).max(100).parse(name), read_only === "1");
  await setSignedCookie(c, "newkey", key, c.env.SESSION_SECRET, { ...FLASH, maxAge: 60 });
  return c.redirect("/settings", 303);
});
const IdentityBody = z.object({
  address: z.email(),
  // Goes into a mail header, where a line break would start a new one.
  name: z.string().trim().max(100).regex(/^\P{Cc}*$/u),
  signature: z.string().max(2000).transform((s) => s.replace(/\r\n/g, "\n").trimEnd()),
});
app.post("/settings/identities", async (c) => {
  const f = await c.req.parseBody();
  const identity = IdentityBody.safeParse(f);
  if (!identity.success || !identity.data.address.toLowerCase().endsWith(`@${c.env.DOMAIN}`))
    return c.text(`Use an address @${c.env.DOMAIN}, a one-line name and a signature of up to 2,000 characters.`, 400);
  await saveIdentity(c.env, identity.data, f.is_default === "1");
  await flash(c, { text: `${identity.data.address} saved.` });
  return c.redirect("/settings", 303);
});
app.post("/settings/identities/delete", async (c) => {
  const { address } = await c.req.parseBody();
  await deleteIdentity(c.env, z.string().parse(address));
  await flash(c, { text: `Name and signature for ${address} removed.` });
  return c.redirect("/settings", 303);
});
app.post("/settings/unblock", async (c) => {
  const { address } = await c.req.parseBody();
  await unblock(c.env, [z.string().parse(address)]);
  await flash(c, { text: `${address} is no longer blocked.` });
  return c.redirect("/settings", 303);
});
app.post("/settings/keys/:id/delete", async (c) => {
  await deleteKey(c.env, c.req.param("id"));
  await flash(c, { text: "Key revoked. Apps using it can no longer connect." });
  return c.redirect("/settings", 303);
});

export { Outbox };
export default {
  fetch: app.fetch,
  async email(message, env) {
    // message.raw is a single-use stream: buffer it once.
    await storeInbound(env, new Uint8Array(await new Response(message.raw).arrayBuffer()));
  },
  async queue(batch, env) {
    await storeDeliveries(env, batch);
  },
} satisfies ExportedHandler<Env>;
