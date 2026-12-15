import { bindings, defineConfig, triggers } from "cf/config";
import settings from "./cfmail.json" with { type: "json" };

const { domain, databaseId } = settings;

export default defineConfig({
  worker: {
    name: "cfmail",
    compatibilityDate: "2026-12-15",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "src/index.tsx",
    observability: { enabled: true },
    domains: [`mail.${domain}`],
    triggers: [triggers.email({ addresses: [`*@${domain}`] })],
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
