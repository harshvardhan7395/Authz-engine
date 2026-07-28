import { SqlClient } from "@effect/sql"
import { RPCHandler } from "@orpc/server/fetch"
import type { ManagedRuntime } from "effect"
import { Hono } from "hono"
import { createRouter } from "./router"

export const createApp = (runtime: ManagedRuntime.ManagedRuntime<SqlClient.SqlClient, unknown>) => {
  const router = createRouter(runtime)
  const handler = new RPCHandler(router)

  const app = new Hono()
  app.all("/rpc/*", async (c) => {
    const { matched, response } = await handler.handle(c.req.raw, { prefix: "/rpc" })
    if (matched) return response
    return c.notFound()
  })
  app.get("/health", (c) => c.json({ ok: true }))
  return app
}
