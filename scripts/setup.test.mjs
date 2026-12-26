import assert from "node:assert/strict";
import { test } from "node:test";
import { changes, foreignMx, secretsFile } from "./setup.mjs";

test("only MX records outside Cloudflare Email Routing count as another provider", () => {
  assert.deepEqual(foreignMx([{ exchange: "route1.mx.cloudflare.net" }, { exchange: "route2.MX.cloudflare.net" }]), []);
  assert.deepEqual(foreignMx([{ exchange: "aspmx.l.google.com" }, { exchange: "route1.mx.cloudflare.net" }]), [
    "aspmx.l.google.com",
  ]);
  assert.deepEqual(foreignMx([{ exchange: "evil.mx.cloudflare.net.example.com" }]), ["evil.mx.cloudflare.net.example.com"]);
});

test("a first install lists every change it will make to the account", () => {
  assert.deepEqual(changes({ domain: "example.com", routingOn: false, sendingOn: false, firstDeploy: true, version: "1.2.3" }), [
    "Turn on Email Routing for example.com (adds MX, SPF and DKIM records)",
    "Turn on Email Sending for example.com (adds cf-bounce.example.com records, and DMARC if you have none)",
    "Create the cfmail 1.2.3 Worker at https://mail.example.com, a D1 database, an R2 bucket and a Durable Object",
    "Route mail for *@example.com to the Worker",
    "Create the database tables",
  ]);
});

test("a rerun migrates the database before deploying the code that needs it", () => {
  assert.deepEqual(changes({ domain: "example.com", routingOn: true, sendingOn: true, firstDeploy: false, version: "1.2.3" }), [
    "Apply any new database migrations",
    "Deploy cfmail 1.2.3 to https://mail.example.com",
  ]);
});

test("the secrets file keeps a password with dotenv-special characters intact", () => {
  const password = "a#b c=\"d'\n$e";
  assert.equal(JSON.parse(secretsFile(password, "s")).ADMIN_PASSWORD, password);
});
