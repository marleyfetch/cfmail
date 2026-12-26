import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import { z } from "zod";
import { type Auth, requireKey } from "./auth";
import { FOLDERS, getMessage, listAttachments, listDeliveries, listMessages, updateMessage } from "./db";
import { defaultFrom, replyDefaults, SendBody, sendMail } from "./send";

const result = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data) }] });
const notFound = { content: [{ type: "text" as const, text: "No message with that id." }], isError: true };

function server(env: Env, readOnly: boolean) {
  const s = new McpServer({ name: "cfmail", version: "1.0.0" });

  s.registerTool(
    "list_messages",
    {
      description: `List or search mail, newest first. q searches subject, people and full body across all folders, and takes Gmail-style operators: from:, to:, subject:, "exact phrase", has:attachment, in:inbox|sent|archive|spam|trash, is:unread|read|starred, before:YYYY-MM-DD, after:YYYY-MM-DD. Pass the returned cursor to get older messages.`,
      inputSchema: {
        folder: z.enum(FOLDERS).optional(),
        q: z.string().optional(),
        cursor: z.number().int().optional(),
        limit: z.number().int().min(1).max(100).default(20),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ folder, q, cursor, limit }) => result(await listMessages(env, { folder, q, before: cursor, limit })),
  );

  s.registerTool(
    "get_message",
    {
      description: "Read one message: headers, text and HTML body, attachment names and ids, and for sent mail whether it reached each recipient.",
      inputSchema: { id: z.string() },
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => {
      const m = await getMessage(env, id);
      return m ? result({ ...m, attachments: await listAttachments(env, id), deliveries: await listDeliveries(env, id) }) : notFound;
    },
  );

  if (readOnly) return s;

  s.registerTool(
    "send_email",
    {
      description: `Send a new email. from must be an address @${env.DOMAIN}. A copy is kept in Sent. To attach a file from a stored message, pass its attachment id.`,
      inputSchema: SendBody.shape,
    },
    async (mail) => result({ id: await sendMail(env, mail) }),
  );

  s.registerTool(
    "reply",
    {
      description: "Reply to a message in its thread. to, from and subject default to the original's.",
      inputSchema: { id: z.string(), ...SendBody.partial().shape, text: z.string() },
    },
    async ({ id, ...body }) => {
      const parent = await getMessage(env, id);
      if (!parent) return notFound;
      const mail = SendBody.parse({ ...replyDefaults(env, parent, await defaultFrom(env)), ...body });
      return result({ id: await sendMail(env, mail, parent) });
    },
  );

  s.registerTool(
    "update_message",
    {
      description: "Mark a message read or unread, star it, or move it to another folder.",
      inputSchema: {
        id: z.string(),
        is_read: z.boolean().optional(),
        is_starred: z.boolean().optional(),
        folder: z.enum(FOLDERS).optional(),
      },
      annotations: { idempotentHint: true },
    },
    async ({ id, ...patch }) => {
      const m = await updateMessage(env, id, patch);
      return m ? result(m) : notFound;
    },
  );

  return s;
}

export const mcp = new Hono<Auth>();

mcp.use(requireKey);
mcp.all("/", async (c) => {
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server(c.env, c.get("readOnly")).connect(transport);
  return transport.handleRequest(c.req.raw);
});
