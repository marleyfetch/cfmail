#!/usr/bin/env node
// Sets up cfmail for one domain. Every step checks first, so rerunning is safe.
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { resolveMx } from "node:dns/promises";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

const SCOPES =
  "account:read user:read workers:write workers_scripts:write workers_routes:write workers_tail:read " +
  "d1:write zone:read dns_records:edit email_routing:write email_sending:write queues:write offline_access";

// API tokens carry permissions instead of scopes, so there is nothing to compare.
export const needsLogin = (me) =>
  !me.authenticated || (me.scopes?.length > 0 && SCOPES.split(" ").some((s) => !me.scopes.includes(s)));

export const foreignMx = (records) =>
  records.map((r) => r.exchange.toLowerCase()).filter((x) => !x.endsWith(".mx.cloudflare.net"));

export const changes = ({ domain, routingOn, sendingOn, reportsOn, firstDeploy, version }) => [
  ...(routingOn ? [] : [`Turn on Email Routing for ${domain} (adds MX, SPF and DKIM records)`]),
  ...(sendingOn ? [] : [`Turn on Email Sending for ${domain} (adds cf-bounce.${domain} records, and DMARC if you have none)`]),
  ...(firstDeploy
    ? [
        `Create the cfmail ${version} Worker at https://mail.${domain}, a D1 database, an R2 bucket and a Durable Object`,
        `Route mail for *@${domain} to the Worker`,
        "Create the database tables",
      ]
    : ["Apply any new database migrations", `Deploy cfmail ${version} to https://mail.${domain}`]),
  ...(reportsOn ? [] : [`Create a cfmail queue and have Email Sending report deliveries for ${domain} to it`]),
];

export const subscription = ({ domain, zoneId, queueId }) => ({
  name: "cfmail",
  enabled: true,
  source: { type: "email.sending", zone_id: zoneId, domain },
  destination: { type: "queues.queue", queue_id: queueId },
  events: ["delivered", "deferred", "bounced", "failed", "rejected", "complained"].map((e) => `message.${e}`),
});

export const secretsFile = (password, sessionSecret) =>
  JSON.stringify({ ADMIN_PASSWORD: password, SESSION_SECRET: sessionSecret });

const cf = (...args) => execFileSync("npx", ["cf", ...args], { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] });
const cfJson = (...args) => JSON.parse(cf(...args));
const cfLive = (...args) => {
  console.log(`  $ cf ${args.join(" ")}`);
  execFileSync("npx", ["cf", ...args], { stdio: "inherit" });
};
// ponytail: reads the first 100 queues; page through them if an account ever has more.
const findQueue = () => cfJson("queues", "list").find((q) => q.queue_name === "cfmail")?.queue_id;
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
  let me;
  try {
    me = cfJson("auth", "whoami");
    if (needsLogin(me)) throw new Error();
  } catch {
    cfLive("auth", "login", "--force", "--no-device", "--scopes", SCOPES);
    me = cfJson("auth", "whoami");
  }
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const account = accountId ? me.accounts.find((a) => a.id === accountId) : me.accounts.length === 1 && me.accounts[0];
  if (!account)
    stop(
      accountId
        ? `Your login has no account with id ${accountId}.`
        : "Your login has more than one account. Set CLOUDFLARE_ACCOUNT_ID to the one to use, then run setup again.",
    );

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

  step("Checking Email Routing, Email Sending and delivery reports");
  const routingOn = cfJson("email-routing", "settings", "get", "--zone", settings.domain).enabled;
  const sendingOn = cfJson("email-sending", "subdomains", "list", "--zone", settings.domain).some(
    (s) => s.name === settings.domain && s.enabled,
  );
  let queueId = findQueue();
  const reportsOn = !!queueId && cfJson("queues", "subscriptions", "list", "--queue-id", queueId).length > 0;
  const firstDeploy = !settings.databaseId;

  console.log(`\nSetup will make these changes in the Cloudflare account "${account.name}":`);
  for (const change of changes({ domain: settings.domain, routingOn, sendingOn, reportsOn, firstDeploy, version })) console.log(`  • ${change}`);
  console.log("Nothing else in the account is changed.");
  if ((await ask("\nContinue? [y/N] ")).toLowerCase() !== "y") stop("Nothing was changed.");

  if (!routingOn) {
    step("Turning on Email Routing");
    cfLive("email-routing", "enable", "--zone", settings.domain);
  }
  if (!sendingOn) {
    step("Turning on Email Sending");
    cfLive("email-sending", "subdomains", "create", "--zone", settings.domain, "--name", settings.domain);
  }
  save();
  if (!queueId) {
    step("Creating the queue for delivery reports");
    cfLive("queues", "create", "--queue-name", "cfmail");
    queueId = findQueue();
    if (!queueId) stop("Created the cfmail queue, but it was not found. Run setup again.");
  }

  if (!firstDeploy) {
    step("Applying database migrations");
    cfLive("d1", "migrations", "apply", settings.databaseId);
    step("Deploying");
    cfLive("deploy");
  } else {
    step("First deploy: choose the password you will use to sign in");
    const password = await ask("Admin password (at least 12 characters): ", { hidden: true });
    if (password.length < 12) stop("The password must be at least 12 characters.");
    const dir = mkdtempSync(join(tmpdir(), "cfmail-"));
    const file = join(dir, "secrets.json");
    try {
      writeFileSync(file, secretsFile(password, randomBytes(32).toString("hex")), { mode: 0o600 });
      cfLive("deploy", "--secrets-file", file);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    settings.databaseId = cfJson("d1", "list", "--name", "cfmail").find((d) => d.name === "cfmail")?.uuid;
    if (!settings.databaseId) stop("Deployed, but the cfmail database was not found. Run setup again.");
    save();
    step("Creating the database tables");
    cfLive("d1", "migrations", "apply", settings.databaseId);
  }

  if (!reportsOn) {
    step("Turning on delivery reports");
    const zoneId = cfJson("zones", "list", "--name", settings.domain).find((z) => z.name === settings.domain)?.id;
    if (!zoneId) stop(`No zone named ${settings.domain} was found in this account. cfmail is deployed, but without delivery reports.`);
    const body = JSON.stringify(subscription({ domain: settings.domain, zoneId, queueId }));
    cfLive("queues", "subscriptions", "create", "--body", body);
  }

  console.log(`
✓ cfmail is running at https://mail.${settings.domain}
  Mail to any address @${settings.domain} lands in the inbox.

  For the REST API and MCP, create a key under Settings, then for Claude Code:
    claude mcp add --transport http cfmail https://mail.${settings.domain}/mcp --header "Authorization: Bearer <key>"`);
}

if (import.meta.main) await main();
