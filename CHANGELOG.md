# Changelog

cfmail follows [Semantic Versioning](https://semver.org). Each release is a git tag such as `v0.1.0`.

- **Major:** a change you have to act on when you update, such as a REST or MCP change that breaks your apps, or a manual step in your Cloudflare account.
- **Minor:** new features. Database migrations run automatically when you update, so they don't make a release major.
- **Patch:** fixes.

While the version is 0.x, a minor release may still include a breaking change. Its entry here will say so.

## Unreleased

Updating runs two database migrations and creates a queue for delivery reports; setup does both. It asks you to sign in to Cloudflare again first, because the queue needs a permission cfmail didn't use before.

- Sent shows whether each message was delivered, is delayed or didn't arrive, and the open message says which recipient and why. A message that didn't arrive is marked unread. The REST API and MCP server report it too. Messages sent before this update have no status.
- Undo send: a message you send from the web waits a few seconds, and Undo takes you back to the draft with its files. Mail sent through the REST API or MCP server still goes out right away.
- A message that couldn't be sent goes back to Drafts with the reason, and every page says so until you deal with it.

## 0.3.0

Updating runs two database migrations; setup applies them.

- Give each address you send from a display name and a signature, and choose which one new messages start from, under Settings. The name also applies to mail sent through the REST API and MCP server.
- To, Cc and Bcc suggest people you've written to or heard from.
- Attach files when you write: up to 32, 18 MB in total. They're saved with the draft, and Sent keeps a copy.
- Forwarding includes the original's attachments. Untick any you want to leave out.
- The REST API and MCP server take `attachments` when sending and replying, as new files or by the id of one on a stored message.
- Deleting for good no longer waits for the files to be removed from storage, and deleting many messages takes one step instead of one each.
- Send, "Delete forever" and "Empty Trash" show that they're working, and a second click doesn't repeat them.

## 0.2.2

- A new look, with cfmail's own stylesheet in place of Pico. Pages are lighter, and the folder list, reader, compose and Settings are easier to scan, in light and dark mode.
- On phones, the folders open from a menu button instead of a bar you had to scroll sideways.

## 0.2.1

- Images pasted into a message, which arrive as inline parts with a Content-ID, now show in the reader. They never did before.

## 0.2.0

Updating runs eight database migrations; setup applies them. One rebuilds the messages table to add the Spam folder, so on a large mailbox it takes a little longer.

Reading:

- The list shows conversations: one row per thread, with a count. Opening one marks all of it read, and archiving, trashing or reporting moves the whole conversation in that folder. The REST API and MCP still list single messages.
- Search covers the whole body, not the first 200 characters, matches the start of words, and takes Gmail's operators: `from:`, `to:`, `subject:`, `"phrase"`, `has:attachment`, `in:`, `is:unread`, `is:read`, `is:starred`, `before:`, `after:`.
- Gmail's keyboard shortcuts. Press `?` to see them.
- A Spam folder. Mail that fails DMARC lands there. "Report spam" moves a conversation there and sends that sender's future mail there too, unless the message failed DMARC, since its sender was forged. "Not spam" moves it back and unblocks the sender, and Settings lists blocked senders.
- One-click unsubscribe, for verified senders whose mail supports RFC 8058.
- Shown images load through your Worker, so senders don't see your IP address. "Always show images from this sender" works for senders that passed DMARC.

Safety:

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
