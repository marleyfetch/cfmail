import assert from "node:assert/strict";
import { test } from "node:test";
import { foreignMx } from "./setup.mjs";

test("only MX records outside Cloudflare Email Routing count as another provider", () => {
  assert.deepEqual(foreignMx([{ exchange: "route1.mx.cloudflare.net" }, { exchange: "route2.MX.cloudflare.net" }]), []);
  assert.deepEqual(foreignMx([{ exchange: "aspmx.l.google.com" }, { exchange: "route1.mx.cloudflare.net" }]), [
    "aspmx.l.google.com",
  ]);
  assert.deepEqual(foreignMx([{ exchange: "evil.mx.cloudflare.net.example.com" }]), ["evil.mx.cloudflare.net.example.com"]);
});
