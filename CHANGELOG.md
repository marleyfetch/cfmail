# Changelog

cfmail follows [Semantic Versioning](https://semver.org). Each release is a git tag such as `v0.1.0`.

- **Major:** a change you have to act on when you update, such as a REST or MCP change that breaks your apps, or a manual step in your Cloudflare account.
- **Minor:** new features. Database migrations run automatically when you update, so they don't make a release major.
- **Patch:** fixes.

While the version is 0.x, a minor release may still include a breaking change. Its entry here will say so.

## Unreleased

Updating runs six database migrations; setup applies them.

- Warns when a message fails its domain's DMARC check, notes when the sender couldn't be verified, and warns when the sender's name is a different email address. Only the result Email Routing adds is trusted, never one inside the message.
- Read-only API keys. Over MCP they offer only `list_messages` and `get_message`; over REST, anything but reading gets a 403.
- Logging out ends every session on every device.
- Sign-in allows five attempts per minute from one IP address.
- Replies carry the whole References chain, so long threads stay together in other mail apps.
- Subjects containing a line break are refused, so they can't add header lines to outgoing mail.
- When updating, setup now applies migrations before deploying, so the new code never runs against an old database.

## 0.1.0

The first release.

- Receive all mail for your domain, and send as any address on it.
- Web UI for reading and writing mail: folders, Starred, Drafts with autosave, search, reply, reply all, forward, Cc and Bcc, selecting several messages, Undo, and a confirmation before anything is deleted.
- REST API and MCP server with API keys.
- `npm run setup` shows every change it will make to your Cloudflare account and waits for your yes.
