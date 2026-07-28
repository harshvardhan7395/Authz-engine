import { PgClient } from "@effect/sql-pg"
import { Config } from "effect"

// Superuser connection - used only by migrate/seed for DDL and cross-tenant
// setup. Never used to serve requests: superusers bypass RLS unconditionally.
export const PgAdminLive = PgClient.layerConfig({
  url: Config.redacted("DATABASE_URL"),
})

// Non-superuser, RLS-respecting connection - this is the connection the
// running API server uses, and the one on which tenant isolation is
// actually enforced by Postgres.
export const PgAppLive = PgClient.layerConfig({
  url: Config.redacted("DATABASE_APP_URL"),
})
