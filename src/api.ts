import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import { type Auth, createKey, deleteKey, hasSession, listKeys, requireKeyOrSession } from "./auth";
import {
  deleteMessage,
  FOLDERS,
  getAttachment,
  getMessage,
  listAttachments,
  listDeliveries,
  listMessages,
  updateMessage,
} from "./db";
import { defaultFrom, replyDefaults, SendBody, SendError, sendMail } from "./send";

const ReplyBody = SendBody.partial().extend({ text: z.string() });
const PatchBody = z.object({
  is_read: z.boolean().optional(),
  is_starred: z.boolean().optional(),
  folder: z.enum(FOLDERS).optional(),
});
const ListQuery = z.object({
  folder: z.enum(FOLDERS).optional(),
  q: z.string().optional(),
  cursor: z.coerce.number().int().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

const sessionOnly = createMiddleware<{ Bindings: Env }>(async (c, next) => {
  if (!(await hasSession(c))) return c.json({ error: "Unauthorized" }, 401);
  await next();
});

export const api = new Hono<Auth>();

api.onError((err, c) => {
  if (err instanceof z.ZodError) return c.json({ error: "Invalid request", issues: err.issues }, 400);
  if (err instanceof SendError) return c.json({ error: err.message }, err.status);
  throw err;
});

api.use(requireKeyOrSession);
api.use(async (c, next) => {
  if (c.get("readOnly") && c.req.method !== "GET") return c.json({ error: "This key can only read mail." }, 403);
  await next();
});
api.use("/keys", sessionOnly);
api.use("/keys/*", sessionOnly);

api.get("/keys", async (c) => c.json(await listKeys(c.env)));
api.post("/keys", async (c) => {
  const { name, read_only } = z
    .object({ name: z.string().min(1).max(100), read_only: z.boolean().default(false) })
    .parse(await c.req.json());
  return c.json(await createKey(c.env, name, read_only), 201);
});
api.delete("/keys/:id", async (c) => {
  await deleteKey(c.env, c.req.param("id"));
  return c.body(null, 204);
});

api.get("/messages", async (c) => {
  const { folder, q, cursor, limit } = ListQuery.parse(c.req.query());
  return c.json(await listMessages(c.env, { folder, q, before: cursor, limit }));
});
api.get("/messages/:id", async (c) => {
  const id = c.req.param("id");
  const m = await getMessage(c.env, id);
  return m ? c.json({ ...m, attachments: await listAttachments(c.env, id), deliveries: await listDeliveries(c.env, id) }) : c.json({ error: "Not found" }, 404);
});
api.patch("/messages/:id", async (c) => {
  const m = await updateMessage(c.env, c.req.param("id"), PatchBody.parse(await c.req.json()));
  return m ? c.json(m) : c.json({ error: "Not found" }, 404);
});
api.delete("/messages/:id", async (c) => {
  const deleted = await deleteMessage(c.env, c.req.param("id"));
  return deleted ? c.json({ deleted }) : c.json({ error: "Not found" }, 404);
});
api.get("/messages/:id/raw", async (c) => {
  const m = await getMessage(c.env, c.req.param("id"));
  const obj = m && (await c.env.BUCKET.get(m.raw_key));
  if (!obj) return c.json({ error: "Not found" }, 404);
  return c.body(obj.body, 200, { "content-type": m.folder === "sent" ? "application/json" : "message/rfc822" });
});
api.get("/attachments/:id", async (c) => {
  const a = await getAttachment(c.env, c.req.param("id"));
  const obj = a && (await c.env.BUCKET.get(a.r2_key));
  if (!obj) return c.json({ error: "Not found" }, 404);
  return c.body(obj.body, 200, {
    "content-type": a.content_type,
    "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(a.filename ?? "attachment")}`,
  });
});

api.post("/send", async (c) => {
  const id = await sendMail(c.env, SendBody.parse(await c.req.json()));
  return c.json({ id }, 201);
});
api.post("/messages/:id/reply", async (c) => {
  const parent = await getMessage(c.env, c.req.param("id"));
  if (!parent) return c.json({ error: "Not found" }, 404);
  const body = ReplyBody.parse(await c.req.json());
  const id = await sendMail(c.env, SendBody.parse({ ...replyDefaults(c.env, parent, await defaultFrom(c.env)), ...body }), parent);
  return c.json({ id }, 201);
});
