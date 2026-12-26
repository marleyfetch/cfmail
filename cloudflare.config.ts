import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./src/index" with { type: "cf-worker" };
import settings from "./cfmail.json" with { type: "json" };

const { domain, databaseId } = settings;

export default defineConfig({
  worker: {
    name: "cfmail",
    compatibilityDate: "2026-12-15",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint,
    observability: { enabled: true },
    domains: [`mail.${domain}`],
    triggers: [triggers.email({ addresses: [`*@${domain}`] }), triggers.queue({ name: "cfmail" })],
    exports: { Outbox: exports.durableObject({ storage: "sqlite" }) },
    env: {
      DOMAIN: bindings.text(domain),
      EMAIL: bindings.sendEmail(),
      DB: bindings.d1({ name: "cfmail", id: databaseId || undefined }),
      BUCKET: bindings.r2({ name: "cfmail" }),
      LOGIN_LIMIT: bindings.rateLimit({ namespace: "7001", simple: { limit: 5, period: 60 } }),
      ADMIN_PASSWORD: bindings.secret(),
      SESSION_SECRET: bindings.secret(),
    },
  },
});
