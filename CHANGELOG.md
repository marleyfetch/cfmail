# Changelog

cfmail follows [Semantic Versioning](https://semver.org). Each release is a git tag such as `v0.1.0`.

- **Major:** a change you have to act on when you update, such as a REST or MCP change that breaks your apps, or a manual step in your Cloudflare account.
- **Minor:** new features. Database migrations run automatically when you update, so they don't make a release major.
- **Patch:** fixes.

While the version is 0.x, a minor release may still include a breaking change. Its entry here will say so.

## 0.1.0

The first release.

- Receive all mail for your domain, and send as any address on it.
- Web UI for reading and writing mail: folders, Starred, Drafts with autosave, search, reply, reply all, forward, Cc and Bcc, selecting several messages, Undo, and a confirmation before anything is deleted.
- REST API and MCP server with API keys.
- `npm run setup` shows every change it will make to your Cloudflare account and waits for your yes.
