import assert from "node:assert/strict";
import { test } from "node:test";
import { changes, foreignMx, needsLogin, secretsFile, subscription } from "./setup.mjs";

test("only MX records outside Cloudflare Email Routing count as another provider", () => {
  assert.deepEqual(foreignMx([{ exchange: "route1.mx.cloudflare.net" }, { exchange: "route2.MX.cloudflare.net" }]), []);
  assert.deepEqual(foreignMx([{ exchange: "aspmx.l.google.com" }, { exchange: "route1.mx.cloudflare.net" }]), [
    "aspmx.l.google.com",
  ]);
  assert.deepEqual(foreignMx([{ exchange: "evil.mx.cloudflare.net.example.com" }]), ["evil.mx.cloudflare.net.example.com"]);
});

test("a first install lists every change it will make to the account", () => {
  assert.deepEqual(changes({ domain: "example.com", routingOn: false, sendingOn: false, reportsOn: false, firstDeploy: true, version: "1.2.3" }), [
    "Turn on Email Routing for example.com (adds MX, SPF and DKIM records)",
    "Turn on Email Sending for example.com (adds cf-bounce.example.com records, and DMARC if you have none)",
    "Create the cfmail 1.2.3 Worker at https://mail.example.com, a D1 database, an R2 bucket and a Durable Object",
    "Route mail for *@example.com to the Worker",
    "Create the database tables",
    "Create a cfmail queue and have Email Sending report deliveries for example.com to it",
  ]);
});

test("a rerun migrates the database before deploying the code that needs it", () => {
  assert.deepEqual(changes({ domain: "example.com", routingOn: true, sendingOn: true, reportsOn: true, firstDeploy: false, version: "1.2.3" }), [
    "Apply any new database migrations",
    "Deploy cfmail 1.2.3 to https://mail.example.com",
  ]);
});

test("an update from a version without delivery reports says it will turn them on", () => {
  assert.deepEqual(changes({ domain: "example.com", routingOn: true, sendingOn: true, reportsOn: false, firstDeploy: false, version: "1.2.3" }), [
    "Apply any new database migrations",
    "Deploy cfmail 1.2.3 to https://mail.example.com",
    "Create a cfmail queue and have Email Sending report deliveries for example.com to it",
  ]);
});

test("a sign-in from before cfmail used queues has to be renewed, an API token doesn't", () => {
  assert.equal(needsLogin({ authenticated: false }), true);
  assert.equal(needsLogin({ authenticated: true, scopes: ["account:read", "d1:write"] }), true);
  assert.equal(needsLogin({ authenticated: true }), false);
  assert.equal(needsLogin({ authenticated: true, scopes: [] }), false);
});

test("the subscription covers every delivery event for the one domain", () => {
  assert.deepEqual(subscription({ domain: "example.com", zoneId: "zone", queueId: "queue" }), {
    name: "cfmail",
    enabled: true,
    source: { type: "email.sending", zone_id: "zone", domain: "example.com" },
    destination: { type: "queues.queue", queue_id: "queue" },
    events: ["message.delivered", "message.deferred", "message.bounced", "message.failed", "message.rejected", "message.complained"],
  });
});

test("the secrets file keeps a password with dotenv-special characters intact", () => {
  const password = "a#b c=\"d'\n$e";
  assert.equal(JSON.parse(secretsFile(password, "s")).ADMIN_PASSWORD, password);
});
