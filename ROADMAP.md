# Roadmap

Email clients are a solved design problem. Gmail, Proton, Fastmail and Thunderbird have already settled how reading, writing and organising mail should work, and the RFCs settle how mail should behave on the wire. cfmail follows both instead of inventing its own. What it adds is where it runs: in one person's own Cloudflare account, with a REST API and MCP server built in.

Everything below keeps that shape: one owner, one domain, nothing outside their account. Each release follows [CHANGELOG.md](CHANGELOG.md) and semver, and every change ships with tests.

## Where 0.2 stands

You can receive all mail for the domain, send as any address on it, and read it in a web UI with conversations, folders, Starred, Drafts, Spam, full-text search with Gmail's operators, Gmail's keyboard shortcuts, reply, reply all, forward, selecting several messages, Undo and confirmations. Messages that fail DMARC are flagged and go to Spam, and you can block senders and unsubscribe in one click. Remote images load through your Worker, only when you ask. The REST API and MCP server use API keys, which can be read-only, and setup lists its changes before it makes them.

The biggest gaps against an everyday client: no attachments when you write, no undo send or scheduling, and no way to see whether sent mail was delivered.

## 0.3: writing

- **Attachments on outgoing mail.** The Email Sending binding accepts up to 32 attachments and 25 MiB in total. Forward the original message's attachments too.
- **Undo send, scheduled send and snooze.** These three are one mechanism: hold the action and run it later. Use a short delay for Undo (10 seconds by default), a chosen time for scheduled send, and the same for snooze.
- **Delivery status in Sent.** Subscribe to Email Sending events through Queues and mark sent messages as delivered, bounced or suppressed.
- **Identities and signatures.** Set a default From address, a display name and a signature for each address you send as.
- **Address suggestions.** Suggest addresses from people you've written to or heard from. This needs no separate contacts database.

## 0.4: your data and your devices

- **Export.** Download all mail as mbox, built from the raw messages already in R2. People should be able to leave as easily as they arrived.
- **Import.** Bring in an mbox file, such as a Google Takeout export, so moving from Gmail keeps your history.
- **Trash retention.** Use a Cron Trigger to empty Trash 30 days after a message lands there, as Gmail does. Show the rule in Trash.
- **Rules.** Act on mail as it arrives: "from X" or "to Y" → archive, star or mark read. Catch-all domains get a lot of mail to one-off addresses, and this is where rules pay off.
- **Install and notifications.** Add a web app manifest so the UI installs on phones and desktops, and Web Push to notify you of new mail.

## 1.0: a promise to keep

1.0 means the REST API, MCP tools and update path won't break without a major version. Before that:

- Publish an OpenAPI description of the REST API, and test it against the routes.
- Test a fresh setup end to end on a new account, not only reruns.
- Check accessibility against WCAG 2.2 AA, with keyboard-only and screen-reader passes.
- Document backup and restore of D1 and R2.

## Worth exploring

- **JMAP (RFC 8620/8621).** It's the modern standard mail protocol over HTTP, which fits a Worker. It would let other mail apps connect to cfmail.
- **IMAP.** Workers can now accept raw TCP connections, so IMAP may be possible. It's much bigger than JMAP; check it only if people need their existing apps.
- **Passkeys,** or putting Cloudflare Access in front of the UI as an alternative to a password.
- **More than one domain** in a single install.
- **Fetch images when mail arrives,** so the sender can't tell when you opened the message. Shown images already load through the Worker, which hides your IP address.
- **Conversations over REST and MCP.** The web UI groups by thread; the API still lists single messages.

## Not planned

- **More than one user.** cfmail is a personal mailbox; sharing it would change every decision above.
- **Newsletters or bulk sending.** Cloudflare Email Sending is for transactional mail, and bulk sending would hurt the domain's reputation.
- **Its own spam model.** It isn't worth building one for a single mailbox; DMARC results, blocking and rules come first.
- **Calendar and contacts sync.** These are separate products with their own standards (CalDAV, CardDAV).
