# cfmail

A lightweight, self-hosted mail client that runs entirely on your Cloudflare account: Email Sending for outbound, Email Routing + a Worker for inbound, D1 and R2 for storage, with a web UI, REST API and MCP server.

Status: early development. See [SPEC.md](SPEC.md).

Requirements: a domain on Cloudflare DNS with no other mail provider, and the Workers Paid plan (needed for Email Sending).
