# cfmail

A small, self-hosted mail client that runs entirely in your own Cloudflare account. Mail to any address at your domain lands in one inbox. You can read it and reply in the browser, or let your apps and AI assistants use it through a REST API and an MCP server.

- **Receiving:** Cloudflare Email Routing hands every message to a Worker.
- **Sending:** Cloudflare Email Sending.
- **Storage:** D1 holds the messages, R2 holds the raw mail and attachments.
- **Web UI:** a server-rendered page that works on phones. HTML mail opens in a sandbox and remote images are blocked until you ask for them.
- **REST API** at `/api` and an **MCP server** at `/mcp`, both using API keys.

One person, one domain. There are no user accounts beyond the admin password.

## What you need

- A domain on Cloudflare DNS that **doesn't use another mail provider**. cfmail takes over all mail for the domain. Setup stops if it finds MX records for Google Workspace, Fastmail or any other provider.
- The **Workers Paid** plan ($5/month). Email Sending needs it, and setup checks for it.
- Node 24.

## Cost

| | |
|---|---|
| Workers Paid | $5/month |
| Email Sending | 3,000 emails/month included, then $0.35 per 1,000 |
| Email Routing | free |
| D1 and R2 | well inside the included usage for one person's mail |

Email Sending is for your own transactional mail and replies, not newsletters or bulk sends. A new account starts with a daily sending quota that grows over time.

## Install

```bash
git clone https://github.com/marleyfetch/cfmail.git
cd cfmail
npm install
npm run setup
```

Setup asks for your domain and an admin password, then:

1. Signs you in to Cloudflare in the browser.
2. Checks for Workers Paid and for other mail providers' MX records.
3. Turns on Email Routing and Email Sending for the domain. This adds the MX, SPF and DKIM records, plus DMARC if you don't have one.
4. Deploys the Worker at `https://mail.<your-domain>`. This creates the D1 database and R2 bucket and routes `*@<your-domain>` to the Worker.
5. Creates the database tables.

Each step checks before it acts, so if setup stops part way, fix the problem and run it again. Rerun it to deploy updates after `git pull`. You're only asked for the password the first time.

If your Cloudflare login has more than one account, set `CLOUDFLARE_ACCOUNT_ID` before running setup.

If you already have a catch-all routing rule, deploy asks before replacing it. Rules for specific addresses, like forwards to other inboxes, are left alone and still take priority.

## Using it

Open `https://mail.<your-domain>` and sign in with the admin password.

### REST API

Create a key under **Settings** and send it as `Authorization: Bearer <key>`.

```bash
curl "https://mail.example.com/api/messages?q=invoice" -H "Authorization: Bearer $KEY"

curl https://mail.example.com/api/send -H "Authorization: Bearer $KEY" -H "content-type: application/json" \
  -d '{"from":"me@example.com","to":["you@example.org"],"subject":"Hi","text":"Hello."}'
```

| | |
|---|---|
| `GET /api/messages?folder=&q=&cursor=&limit=` | list or search, newest first |
| `GET /api/messages/:id` | one message with its attachments |
| `PATCH /api/messages/:id` | `{ is_read, is_starred, folder }` |
| `DELETE /api/messages/:id` | move to Trash, or delete for good if already there |
| `GET /api/messages/:id/raw` | the original `.eml` |
| `GET /api/attachments/:id` | download an attachment |
| `POST /api/send` | `{ from, to, cc?, bcc?, subject, text, html? }` |
| `POST /api/messages/:id/reply` | `{ text }`; to, from and subject default to the original's |

Folders are `inbox`, `sent`, `archive` and `trash`. `from` must be an address at your domain.

### MCP

The same key connects AI assistants. For Claude Code:

```bash
claude mcp add --transport http cfmail https://mail.example.com/mcp --header "Authorization: Bearer <key>"
```

Tools: `list_messages`, `get_message`, `send_email`, `reply`, `update_message`. Assistants can't delete mail for good; they can only move it to Trash.

## Development

```bash
npm test        # Worker tests (vitest, in workerd) and the setup script test
npm run dev     # local server with local D1 and R2
```

Apply migrations locally first: `npx cf d1 migrations apply <databaseId> --local`, using the ID in `cfmail.json`.

## Uninstall

```bash
npx cf workers delete cfmail
npx cf d1 delete <databaseId>                     # from cfmail.json; deletes all stored mail
npx cf r2 buckets delete cfmail                   # empty the bucket first
npx cf email-routing disable --zone <your-domain> # only if nothing else uses Email Routing
```

Check that the `mail.<your-domain>` DNS record and the catch-all routing rule are gone. Until you point the domain's MX records somewhere else, mail to it has nowhere to go.

## Limits

- Incoming messages up to 25 MiB.
- No attachments on outgoing mail yet.
- Search matches subject, sender and the first 200 characters of the body, not full text.
- In Cloudflare's Email Routing stats, mail cfmail sends shows as "dropped". That's expected.

## License

MIT
