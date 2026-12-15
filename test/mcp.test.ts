import { env } from "cloudflare:workers";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, expect, it, vi } from "vitest";
import { getMessage } from "../src/db";
import { storeInbound } from "../src/inbound";
import worker from "../src/index";
import { BASE, bytes, call, createKey, sessionCookie } from "./helpers";

const ours = (local: string) => `${local}@${env.DOMAIN}`;

const connect = async (readOnly = false) => {
  const { key } = await createKey("mcp", readOnly);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(BASE + "/mcp"), {
      requestInit: { headers: { authorization: `Bearer ${key}` } },
      fetch: async (url, init) => worker.fetch(new Request(url, init), env),
    }),
  );
  return client;
};
const json = (r: Awaited<ReturnType<Client["callTool"]>>) => JSON.parse((r.content as { text: string }[])[0].text);

afterEach(() => vi.restoreAllMocks());

it("refuses requests without an API key, even with a session", async () => {
  const init = { method: "POST", headers: { "content-type": "application/json" }, body: "{}" };
  expect((await call("/mcp", init)).status).toBe(401);
  expect((await call("/mcp", { ...init, headers: { ...init.headers, cookie: await sessionCookie() } })).status).toBe(401);
});

it("offers the mail tools", async () => {
  const { tools } = await (await connect()).listTools();
  expect(tools.map((t) => t.name).sort()).toEqual(["get_message", "list_messages", "reply", "send_email", "update_message"]);
});

it("offers a read-only key only the tools that read", async () => {
  const { tools } = await (await connect(true)).listTools();
  expect(tools.map((t) => t.name).sort()).toEqual(["get_message", "list_messages"]);
});

it("searches and reads a message", async () => {
  const id = await storeInbound(env, bytes(`From: ana@example.org
To: ${ours("hello")}
Subject: Invoice for March
Message-ID: <mcp-inv@example.org>
Content-Type: text/plain

Total is 40 euros.
`));
  const client = await connect();

  const found = json(await client.callTool({ name: "list_messages", arguments: { q: "march" } }));
  expect(found.messages.map((m: { id: string }) => m.id)).toEqual([id]);

  const m = json(await client.callTool({ name: "get_message", arguments: { id } }));
  expect(m).toMatchObject({ subject: "Invoice for March", text: "Total is 40 euros.\n", attachments: [] });
});

it("sends mail and reports a bad sender as a tool error", async () => {
  const send = vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "<mcp-s@cf.example>" });
  const client = await connect();

  const ok = await client.callTool({
    name: "send_email",
    arguments: { from: ours("hello"), to: ["ana@example.org"], subject: "Hi", text: "Hello." },
  });
  expect(ok.isError).toBeFalsy();
  expect(send).toHaveBeenCalledOnce();

  const bad = await client.callTool({
    name: "send_email",
    arguments: { from: "me@elsewhere.org", to: ["ana@example.org"], subject: "Hi", text: "Hello." },
  });
  expect(bad.isError).toBe(true);
  expect(send).toHaveBeenCalledOnce();
});

it("replies in thread and moves a message", async () => {
  const send = vi.spyOn(env.EMAIL, "send").mockResolvedValue({ messageId: "<mcp-r@cf.example>" });
  const id = await storeInbound(env, bytes(`From: ana@example.org
To: ${ours("hello")}
Subject: Lunch?
Message-ID: <mcp-lunch@example.org>
Content-Type: text/plain

Tomorrow?
`));
  const client = await connect();

  await client.callTool({ name: "reply", arguments: { id, text: "Yes." } });
  expect(send.mock.calls[0][0]).toMatchObject({
    to: ["ana@example.org"],
    subject: "Re: Lunch?",
    headers: expect.objectContaining({ "In-Reply-To": "<mcp-lunch@example.org>" }),
  });

  await client.callTool({ name: "update_message", arguments: { id, folder: "archive", is_read: true } });
  expect(await getMessage(env, id)).toMatchObject({ folder: "archive", is_read: 1 });
});
