# cfmail

A small, self-hosted mail client that runs entirely in your own Cloudflare account. Mail to any address at your domain lands in one inbox. You can read it and reply in the browser, or let your apps and AI assistants use it through a REST API and an MCP server.

- **Receiving:** Cloudflare Email Routing hands every message to a Worker.
- **Sending:** Cloudflare Email Sending.
- **Storage:** D1 holds the messages, R2 holds the raw mail and attachments.
- **Undo send:** a Durable Object holds each message you send for a few seconds, so you can take it back.
- **Delivery status:** Email Sending reports each delivery to a queue, so Sent shows what arrived, what is delayed and what bounced.
- **Web UI:** a server-rendered page that works on phones. HTML mail opens in a sandbox and remote images are blocked until you ask for them; then they load through your Worker, so the sender doesn't see your IP address.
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
| D1, R2 and Queues | well inside the included usage for one person's mail |

Email Sending is for your own transactional mail and replies, not newsletters or bulk sends. A new account starts with a daily sending quota that grows over time.

## Install

```bash
git clone https://github.com/marleyfetch/cfmail.git
cd cfmail
npm install
npm run setup
```

Or paste this into Claude Code or another coding agent, with your domain filled in:

```text
Install cfmail (https://github.com/marleyfetch/cfmail) for my domain example.com.

1. Clone the repo and run npm install. It needs Node 24 or newer.
2. Read scripts/setup.mjs and the README. In a few lines, tell me what setup
   will change in my Cloudflare account and anything that could stop it,
   such as my domain already having MX records from another mail provider.
3. Don't run setup yourself. It asks for my admin password and waits for my
   yes, so give me the exact command to run in my own terminal.
4. When I tell you it's done, check that https://mail.example.com shows the
   sign-in page. If setup stopped, help me fix the cause, then I'll rerun it.
```

The agent reads the code and explains it, but you run setup yourself. That way your password never passes through the agent, and you're the one who says yes to the changes.

Setup runs in two halves.

**It looks first.** It signs you in to Cloudflare in the browser, then checks that you have Workers Paid, that no other mail provider's MX records are on the domain, and what is already set up. None of this changes anything.

**Then it asks.** It lists every change it is about to make in your account, names the account, and waits for `y`. On a first install the list is:

```
Setup will make these changes in the Cloudflare account "Your Account":
  • Turn on Email Routing for example.com (adds MX, SPF and DKIM records)
  • Turn on Email Sending for example.com (adds cf-bounce.example.com records, and DMARC if you have none)
  • Create the cfmail Worker at https://mail.example.com, a D1 database, an R2 bucket and a Durable Object
  • Route mail for *@example.com to the Worker
  • Create the database tables
  • Create a cfmail queue and have Email Sending report deliveries for example.com to it
Nothing else in the account is changed.

Continue? [y/N]
```

Anything other than `y` stops with nothing changed. A step that is already done is left out of the list, so if setup stops part way, fix the problem and run it again. Rerun it to deploy an update; the list is then just the new migrations and the deploy, in that order, so the database is ready before the code that needs it. You're only asked for the password the first time.

### What you're trusting

- **Your mail stays in your account.** It is stored in your D1 database and R2 bucket and sent through your Email Sending. cfmail has no server of its own and reports nothing to us or anyone else.
- **Setup uses your own Cloudflare login.** You never create or paste an API token, and setup stores none. It only saves your domain and database id, in `cfmail.json`.
- **You can read all of it.** Setup is one file, [`scripts/setup.mjs`](scripts/setup.mjs), and every change it makes is a `cf` command printed as it runs.
- **You can remove all of it.** See [Uninstall](#uninstall).

If your Cloudflare login has more than one account, setup stops and asks you to set `CLOUDFLARE_ACCOUNT_ID`, so it never picks one for you.

If you already have a catch-all routing rule, deploy asks before replacing it. Rules for specific addresses, like forwards to other inboxes, are left alone and still take priority.

## Updating

Each release is a git tag, and [CHANGELOG.md](CHANGELOG.md) says what changed and whether you need to do anything. To move to a release:

```bash
git fetch --tags
git checkout v0.1.0
npm install
npm run setup
```

Settings shows the version you're running.

## Using it

Open `https://mail.<your-domain>` and sign in with the admin password. Press `?` for keyboard shortcuts; they're Gmail's.

Search covers the subject, people and the whole body, and takes Gmail's operators: `from:`, `to:`, `subject:`, `"exact phrase"`, `has:attachment`, `in:archive`, `is:unread`, `is:starred`, `before:2026-04-01`, `after:2026-04-01`.

Under Settings, give each address you send from a display name and a signature, and pick the one new messages start from.

Mail that fails DMARC goes to Spam. "Report spam" also sends that sender's future mail to Spam; "Not spam" and Settings undo it.

### REST API

Create a key under **Settings** and send it as `Authorization: Bearer <key>`. A read-only key can list and read mail, but any request that would send, change or delete mail gets a 403.

```bash
curl "https://mail.example.com/api/messages?q=invoice" -H "Authorization: Bearer $KEY"

curl https://mail.example.com/api/send -H "Authorization: Bearer $KEY" -H "content-type: application/json" \
  -d '{"from":"me@example.com","to":["you@example.org"],"subject":"Hi","text":"Hello."}'
```

| | |
|---|---|
| `GET /api/messages?folder=&q=&cursor=&limit=` | list or search, newest first |
| `GET /api/messages/:id` | one message with its attachments and, if you sent it, the delivery status for each recipient |
| `PATCH /api/messages/:id` | `{ is_read, is_starred, folder }` |
| `DELETE /api/messages/:id` | move to Trash, or delete for good if already there |
| `GET /api/messages/:id/raw` | the original `.eml` |
| `GET /api/attachments/:id` | download an attachment |
| `POST /api/send` | `{ from, to, cc?, bcc?, subject, text, html?, attachments? }` |
| `POST /api/messages/:id/reply` | `{ text }`; to, from and subject default to the original's |

Each attachment is either a new file, `{ "filename": "a.pdf", "type": "application/pdf", "content": "<base64>" }`, or one already on a stored message, `{ "id": "<attachment id>" }`.

Folders are `inbox`, `sent`, `archive` and `trash`. `from` must be an address at your domain.

### MCP

The same key connects AI assistants. For Claude Code:

```bash
claude mcp add --transport http cfmail https://mail.example.com/mcp --header "Authorization: Bearer <key>"
```

Tools: `list_messages`, `get_message`, `send_email`, `reply`, `update_message`. Assistants can't delete mail for good; they can only move it to Trash.

An assistant reading your mail also reads whatever strangers write in it, and a message can try to tell it what to do. If the assistant only needs to read, give it a read-only key: it then sees just `list_messages` and `get_message`, so there's nothing it can be talked into sending.

## Development

```bash
npm test        # Worker tests (vitest, in workerd) and the setup script test
npm run dev     # local server with local D1 and R2
```

Apply migrations locally first: `npx cf d1 migrations apply <databaseId> --local`, using the ID in `cfmail.json`.

## Uninstall

```bash
npx cf workers delete cfmail
npx cf queues list                                # find the cfmail queue's ID, then:
npx cf queues delete <queueId>
npx cf d1 delete <databaseId>                     # from cfmail.json; deletes all stored mail
npx cf r2 buckets delete cfmail                   # empty the bucket first
npx cf email-routing disable --zone <your-domain> # only if nothing else uses Email Routing
```

Check that the `mail.<your-domain>` DNS record and the catch-all routing rule are gone. Until you point the domain's MX records somewhere else, mail to it has nowhere to go.

## Limits

- Incoming messages up to 25 MiB.
- Outgoing messages up to 32 attachments and 18 MB of files. Cloudflare allows 25 MiB per message, and encoding files for email adds a third.
- In Cloudflare's Email Routing stats, mail cfmail sends shows as "dropped". That's expected.

## License

MIT
