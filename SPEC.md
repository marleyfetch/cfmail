# Spec: open-source mail client on Cloudflare Email Service (working name `cfmail`)

## Context
A self-hosted, single-owner mail client that runs entirely in the owner's Cloudflare account: send through Email Sending, receive through Email Routing → Worker, store in D1 + R2, and expose it as a web UI, REST API and MCP server. One setup command provisions everything for a domain that is already on Cloudflare DNS. New public repo in the MarleyFetch GitHub org: `github.com/marleyfetch/cfmail` (name TBD), cloned to `~/github/cfmail`. Separate codebase from the MarleyFetch app; the org only hosts it.

## What is / isn't possible (researched in CF docs, Dec 2026)
| Need | Status |
|---|---|
| Send to any recipient | Email Sending, **Workers Paid only** ($5/mo, 3,000 emails/mo incl., then $0.35/1k). Beta. Transactional use only; new accounts start on a low daily quota that grows |
| Buy/enable Workers Paid automatically | **Not possible** for self-serve accounts (subscriptions API is partner-only). Setup can only detect it and stop with a link to the plans page |
| Onboard sending domain | `wrangler email sending enable <domain>`: adds cf-bounce MX/SPF/DKIM + DMARC (only if none) |
| Receive mail | Email Routing, free. `wrangler email routing enable <domain>` adds apex MX/SPF/DKIM. **Fails (error 2008) if another provider's MX exists** |
| Route all mail to the Worker | Top-level `addresses: ["*@domain"]` in wrangler config (wrangler ≥ 4.113). Wrangler reconciles the catch-all rule on deploy; it asks before taking over an existing rule (so setup runs interactively) |
| D1 / R2 | Auto-provisioned by `wrangler deploy` (bindings without IDs) |
| UI hostname | `routes: [{ pattern: "mail.<domain>", custom_domain: true }]`, DNS created by wrangler |
| Deploy to Cloudflare button | Provisions D1/R2/secrets but **cannot enable Email Routing/Sending**, so not the primary path. Setup CLI is |
| Limits | Inbound max 25 MiB; sent mail shows as "dropped" in Routing stats (normal); D1 row max 2 MB, so raw mail goes to R2 |

## Decisions (confirmed)
- Single owner, catch-all: every `*@domain` lands in one inbox; send as any address on the domain.
- Auth: admin password (secret) → signed session cookie for UI; hashed API keys in D1 for REST and MCP.
- UI: Hono JSX server-rendered + htmx, served by the same Worker. No frontend build.
- Apex domain only; setup checks MX first and stops clearly on conflict.

## Architecture: one Worker, three handlers
```
fetch  → Hono app: /            UI (JSX + htmx)
                   /api/*       REST (bearer API key or session)
                   /mcp         MCP Streamable HTTP (bearer API key)
email  → postal-mime parse → raw .eml + attachments to R2 → row in D1
```
Bindings: `EMAIL` (send_email), `DB` (D1), `BUCKET` (R2). Secrets: `ADMIN_PASSWORD`, `SESSION_SECRET`. Var: `DOMAIN`.

Deps (only these): `hono`, `postal-mime`, `@modelcontextprotocol/sdk` + `@hono/mcp`, `zod`, `wrangler` (dev). No ORM, plain SQL.

## Repo layout (flat)
```
src/index.ts      Hono app + email() handler export
src/inbound.ts    parse + store incoming mail
src/send.ts       send/reply via EMAIL binding, store copy in "sent"
src/db.ts         SQL helpers
src/auth.ts       password login, session cookie, API key check
src/api.ts        REST routes
src/mcp.ts        MCP tools (call the same functions as api.ts)
src/ui.tsx        pages: login, list, message view, compose, settings/keys
migrations/0001_init.sql
scripts/setup.mjs setup/deploy CLI
wrangler.template.jsonc
```

## Data model (D1)
```sql
messages(id TEXT PK, folder TEXT CHECK(folder IN('inbox','sent','archive','trash')),
  message_id TEXT, in_reply_to TEXT, thread_id TEXT,
  from_addr, from_name, to_json, cc_json, subject, snippet,
  text, html,              -- NULL when body > ~1 MB; then parse from R2 on view
  raw_key TEXT,            -- R2 key of the .eml
  size INT, has_attachments INT, is_read INT DEFAULT 0, is_starred INT DEFAULT 0,
  created_at INT)
  -- indexes: (folder, created_at DESC), (thread_id), (message_id)
attachments(id PK, message_id REFERENCES messages ON DELETE CASCADE,
  filename, content_type, size, r2_key)
api_keys(id PK, name, prefix, hash, created_at, last_used_at)
```
thread_id = thread_id of the message named by In-Reply-To/References if we have it, else own id.

## Inbound (`email()` handler)
1. Buffer `message.raw` once (single-use stream), reject > 25 MiB happens upstream.
2. `postal-mime` parse; put raw to `raw/<id>.eml`, attachments to `att/<id>/<n>`.
3. Insert message + attachments rows. On D1 failure throw, so Routing reports the failure instead of silently dropping mail.

## Sending
`EMAIL.send({ from, to, cc, bcc, subject, text, html, attachments, headers })`. From must be `*@DOMAIN` (validated). Reply sets `In-Reply-To`/`References` and `Re:` subject. Store the sent copy in `sent`. Map binding errors (`E_SENDER_NOT_VERIFIED`, `E_RECIPIENT_SUPPRESSED`, quota) to clear API errors.

## REST API (`/api/*`)
- `GET /messages?folder=&q=&cursor=` (q = LIKE on subject/from/snippet)
- `GET /messages/:id`, `PATCH /messages/:id` {is_read, is_starred, folder}, `DELETE /messages/:id` (trash; if already in trash, purge row + R2 objects)
- `GET /messages/:id/raw`, `GET /attachments/:id`
- `POST /send`, `POST /messages/:id/reply`
- `GET/POST/DELETE /keys` (session only; key shown once, stored as SHA-256)

## MCP (`/mcp`, stateless, bearer API key)
Tools: `list_messages`, `search_messages`, `get_message`, `send_email`, `reply`, `update_message` (read/star/move). Thin wrappers over the same functions as REST.

## UI (Hono JSX + htmx)
Login → folder sidebar (Inbox/Sent/Archive/Trash) → list with unread state → message view → compose/reply form → settings (API keys). Inbound HTML is shown in `<iframe sandbox srcdoc>` (no scripts, no same-origin) under a strict CSP. Plain, accessible HTML forms; htmx only for list paging and toggles.

## Setup CLI (`npm run setup`)
Wrangler only; no extra API token needed.
1. `wrangler whoami` (run `wrangler login` if needed); pick account.
2. Ask domain. `dns.resolveMx` (Node stdlib): if MX exist and are not `*.mx.cloudflare.net`, stop with instructions.
3. `wrangler email sending enable <domain>`; on the free-plan error, stop: "Email Sending needs Workers Paid: <plans link>, then rerun".
4. `wrangler email routing enable <domain>`.
5. Write `wrangler.jsonc` from template (name, DOMAIN, `addresses: ["*@<domain>"]`, custom domain `mail.<domain>`).
6. `wrangler deploy` (auto-creates D1 + R2), `wrangler d1 migrations apply DB --remote`.
7. Generate `SESSION_SECRET`, prompt for admin password, `wrangler secret put` both.
8. Print UI URL, and how to create an API key and connect MCP.
Every step is idempotent so a failed run can be rerun.

## Phases
0. **Spike (verify before building)**: on a test domain, confirm what `wrangler email sending enable` returns on a free account; confirm the `addresses` catch-all + custom domain deploy together; confirm `EMAIL.send` attachment + custom header shapes from `@cloudflare/workers-types`.
1. Inbound: schema, `email()` handler, R2 storage.
2. Send + REST API + auth/API keys.
3. UI.
4. MCP.
5. Setup CLI + README (prereqs, costs, MX warning, uninstall steps).

Out of v1 (add when asked): multi-user, FTS5 search, remote-image blocking toggle, drafts, labels, push/notifications, Deploy button.

## Verification
- `wrangler dev`: POST a sample .eml to the local email endpoint (`/cdn-cgi/handler/email`) → row in local D1 (read the `.wrangler` sqlite) + object in R2.
- One `node --test` file for parsing/threading and from-address validation.
- Deployed: send to `anything@<domain>` from Gmail → appears in UI; reply from UI → lands in Gmail threaded; `curl /api/messages` with key; connect MCP in Claude Code and run `list_messages` + `send_email` to own address.
- Rerun `npm run setup` on the same domain → no changes, no errors.
