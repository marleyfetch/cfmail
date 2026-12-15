#!/usr/bin/env node
// Sets up cfmail for one domain. Every step checks first, so rerunning is safe.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolveMx } from "node:dns/promises";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";

const SCOPES =
  "account:read user:read workers:write workers_scripts:write workers_routes:write workers_tail:read " +
  "d1:write zone:read dns_records:edit email_routing:write email_sending:write offline_access";

export const foreignMx = (records) =>
  records.map((r) => r.exchange.toLowerCase()).filter((x) => !x.endsWith(".mx.cloudflare.net"));

const cf = (...args) => execFileSync("npx", ["cf", ...args], { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] });
const cfJson = (...args) => JSON.parse(cf(...args));
const cfLive = (...args) => execFileSync("npx", ["cf", ...args], { stdio: "inherit" });
const step = (msg) => console.log(`\n→ ${msg}`);
const stop = (msg) => {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
};

async function ask(question, { hidden = false } = {}) {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  if (hidden) rl._writeToOutput = (s) => rl.output.write(s.startsWith(question) ? s : "");
  const answer = (await rl.question(question)).trim();
  rl.close();
  if (hidden) console.log();
  return answer;
}

async function main() {
  const settings = existsSync("cfmail.json") ? JSON.parse(readFileSync("cfmail.json", "utf8")) : {};
  const save = () => writeFileSync("cfmail.json", JSON.stringify(settings, null, 2) + "\n");

  step("Checking your Cloudflare sign-in");
  try {
    if (!cfJson("auth", "whoami").authenticated) throw new Error();
  } catch {
    cfLive("auth", "login", "--no-device", "--scopes", SCOPES);
  }

  const domain = process.argv[2] || settings.domain || (await ask("Domain to use for mail (e.g. example.com): "));
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(domain)) stop(`"${domain}" is not a domain name.`);
  settings.domain = domain.toLowerCase();

  step("Checking that Email Sending can reach any recipient");
  if (cfJson("email-sending", "limits", "get").recipient_mode !== "arbitrary")
    stop(
      "Email Sending needs the Workers Paid plan ($5/month). Upgrade at https://dash.cloudflare.com/?to=/:account/workers/plans, then run setup again.",
    );

  step(`Checking MX records for ${settings.domain}`);
  const foreign = foreignMx(await resolveMx(settings.domain).catch(() => []));
  if (foreign.length)
    stop(
      `${settings.domain} already receives mail through ${foreign.join(", ")}. ` +
        "cfmail would take over all mail for the domain. Remove those MX records first, or use a domain with no other mail provider.",
    );

  step("Turning on Email Routing");
  if (cfJson("email-routing", "settings", "get", "--zone", settings.domain).enabled) console.log("  already on");
  else cfLive("email-routing", "enable", "--zone", settings.domain);

  step("Turning on Email Sending");
  const senders = cfJson("email-sending", "subdomains", "list", "--zone", settings.domain);
  if (senders.some((s) => s.name === settings.domain && s.enabled)) console.log("  already on");
  else cfLive("email-sending", "subdomains", "create", "--zone", settings.domain, "--name", settings.domain);
  save();

  if (settings.databaseId) {
    step("Deploying");
    cfLive("deploy");
  } else {
    step("First deploy: choose the password you will use to sign in");
    const password = await ask("Admin password (at least 12 characters): ", { hidden: true });
    if (password.length < 12) stop("The password must be at least 12 characters.");
    const dir = mkdtempSync(join(tmpdir(), "cfmail-"));
    const file = join(dir, "secrets.env");
    try {
      writeFileSync(file, `ADMIN_PASSWORD=${password}\nSESSION_SECRET=${randomBytes(32).toString("hex")}\n`, { mode: 0o600 });
      cfLive("deploy", "--secrets-file", file);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    settings.databaseId = cfJson("d1", "list", "--name", "cfmail").find((d) => d.name === "cfmail")?.uuid;
    if (!settings.databaseId) stop("Deployed, but the cfmail database was not found. Run setup again.");
    save();
  }

  step("Applying database migrations");
  cfLive("d1", "migrations", "apply", settings.databaseId);

  console.log(`
✓ cfmail is running at https://mail.${settings.domain}
  Mail to any address @${settings.domain} lands in the inbox.

  For the REST API and MCP, create a key under Settings, then for Claude Code:
    claude mcp add --transport http cfmail https://mail.${settings.domain}/mcp --header "Authorization: Bearer <key>"`);
}

if (import.meta.main) await main();
