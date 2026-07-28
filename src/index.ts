import { ManagedRuntime } from "effect"
import { createApp } from "./api/app"
import { PgAppLive } from "./db/client"

const runtime = ManagedRuntime.make(PgAppLive)
const app = createApp(runtime)

const port = Number(process.env.PORT ?? 3000)
Bun.serve({ port, fetch: app.fetch })
console.log(`listening on :${port}`)
