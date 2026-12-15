import { type Context, Hono } from "hono";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import pico from "@picocss/pico/css/pico.min.css?raw";
import { api } from "./api";
import { mcp } from "./mcp";
import { z } from "zod";
import { createKey, deleteKey, endSession, listKeys, passwordMatches, requireSession, startSession } from "./auth";
import {
  deleteMessage,
  FOLDERS,
  type Folder,
  getMessage,
  listAttachments,
  listMessages,
  listThread,
  openMessage,
  unreadCounts,
  updateMessage,
} from "./db";
import { storeInbound } from "./inbound";
import { replyDefaults, SendBody, SendError, sendMail } from "./send";
import { ComposePage, type ComposeValues, LoginPage, MailPage, quoteReply, SettingsPage } from "./ui";

const app = new Hono<{ Bindings: Env }>();

app.use(csrf());
app.use(
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["https:", "data:"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      baseUri: ["'none'"],
    },
  }),
);

app.get("/login", (c) => c.html(<LoginPage />));
app.post("/login", async (c) => {
  const { password } = await c.req.parseBody();
  if (typeof password !== "string" || !(await passwordMatches(c.env, password)))
    return c.html(<LoginPage failed />, 401);
  await startSession(c);
  return c.redirect("/");
});
app.post("/logout", (c) => {
  endSession(c);
  return c.redirect("/login");
});

app.get("/pico.css", (c) =>
  c.body(pico, 200, { "content-type": "text/css; charset=utf-8", "cache-control": "public, max-age=86400" }),
);
const timeJs = `const f=(o)=>new Intl.DateTimeFormat(undefined,o);
const full=f({dateStyle:"medium",timeStyle:"short"}),hm=f({hour:"2-digit",minute:"2-digit"}),md=f({month:"short",day:"numeric"});
for(const t of document.querySelectorAll("time[datetime]")){const d=new Date(t.dateTime);t.title=full.format(d);
t.textContent=t.hasAttribute("data-long")?full.format(d):d.toDateString()===new Date().toDateString()?hm.format(d):md.format(d)}`;
app.get("/time.js", (c) =>
  c.body(timeJs, 200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "public, max-age=86400" }),
);
app.route("/api", api);
app.route("/mcp", mcp);

app.use("/*", requireSession);
const listView = async (c: Context<{ Bindings: Env }>, folder: Folder, q?: string) => {
  const cursor = Number(c.req.query("cursor")) || undefined;
  const [list, counts] = await Promise.all([
    listMessages(c.env, { folder: q ? undefined : folder, q, before: cursor }),
    unreadCounts(c.env),
  ]);
  return { folder, q, counts, ...list };
};
app.get("/", async (c) => {
  const asked = c.req.query("folder") as Folder;
  const q = c.req.query("q")?.trim() || undefined;
  return c.html(<MailPage {...await listView(c, FOLDERS.includes(asked) ? asked : "inbox", q)} />);
});
app.get("/m/:id", async (c) => {
  const m = await openMessage(c.env, c.req.param("id"));
  if (!m) return c.notFound();
  const [view, attachments, thread] = await Promise.all([
    listView(c, m.folder),
    listAttachments(c.env, m.id),
    listThread(c.env, m),
  ]);
  return c.html(<MailPage {...view} open={{ m, attachments, thread, images: c.req.query("images") === "1" }} />);
});
app.post("/m/:id/move", async (c) => {
  const { folder } = await c.req.parseBody();
  const id = c.req.param("id");
  const before = await getMessage(c.env, id);
  if (!before) return c.notFound();
  await updateMessage(c.env, id, { folder: z.enum(FOLDERS).parse(folder) });
  return c.redirect(`/?folder=${before.folder}`, 303);
});
app.post("/m/:id/unread", async (c) => {
  const m = await updateMessage(c.env, c.req.param("id"), { is_read: false });
  return m ? c.redirect(`/?folder=${m.folder}`, 303) : c.notFound();
});
app.post("/m/:id/delete", async (c) => {
  const m = await getMessage(c.env, c.req.param("id"));
  if (!m) return c.notFound();
  if (m.folder !== "trash") return c.text("Move the message to Trash before deleting it forever.", 409);
  await deleteMessage(c.env, m.id);
  return c.redirect("/?folder=trash", 303);
});

app.get("/compose", async (c) => {
  const parent = c.req.query("reply") ? await getMessage(c.env, c.req.query("reply")!) : null;
  const d = parent ? replyDefaults(c.env, parent) : { from: `hello@${c.env.DOMAIN}`, to: [], subject: "" };
  const values = { from: d.from, to: d.to.join(", "), cc: "", subject: d.subject, text: parent ? quoteReply(parent) : "", reply: parent?.id };
  return c.html(<ComposePage domain={c.env.DOMAIN} counts={await unreadCounts(c.env)} values={values} />);
});
app.post("/compose", async (c) => {
  const f = (await c.req.parseBody()) as Record<string, string>;
  const values: ComposeValues = { from: f.from ?? "", to: f.to ?? "", cc: f.cc ?? "", subject: f.subject ?? "", text: f.text ?? "", reply: f.reply || undefined };
  const list = (s: string) => s.split(",").map((a) => a.trim()).filter(Boolean);
  try {
    const parent = values.reply ? await getMessage(c.env, values.reply) : undefined;
    const mail = SendBody.parse({ ...values, to: list(values.to), cc: list(values.cc), reply: undefined });
    await sendMail(c.env, mail, parent ?? undefined);
  } catch (e) {
    const page = (error: string) => <ComposePage domain={c.env.DOMAIN} counts={{}} values={values} error={error} />;
    if (e instanceof z.ZodError) return c.html(page("Check the addresses. Each one must be a full email address."), 400);
    if (e instanceof SendError) return c.html(page(`Not sent: ${e.message}`), e.status);
    throw e;
  }
  return c.redirect("/?folder=sent", 303);
});

app.get("/settings", async (c) => c.html(<SettingsPage counts={await unreadCounts(c.env)} keys={await listKeys(c.env)} />));
app.post("/settings/keys", async (c) => {
  const { name } = await c.req.parseBody();
  const { key } = await createKey(c.env, z.string().min(1).max(100).parse(name));
  return c.html(<SettingsPage counts={await unreadCounts(c.env)} keys={await listKeys(c.env)} newKey={key} />, 201);
});
app.post("/settings/keys/:id/delete", async (c) => {
  await deleteKey(c.env, c.req.param("id"));
  return c.redirect("/settings", 303);
});

export default {
  fetch: app.fetch,
  async email(message, env) {
    // message.raw is a single-use stream: buffer it once.
    await storeInbound(env, new Uint8Array(await new Response(message.raw).arrayBuffer()));
  },
} satisfies ExportedHandler<Env>;
