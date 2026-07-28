import { SqlClient } from "@effect/sql"
import { Effect } from "effect"
import { PgAdminLive } from "./client"

const schema = await Bun.file(new URL("./schema.sql", import.meta.url)).text()

const program = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient
  yield* sql.unsafe(schema)
  yield* Effect.log("migration applied")
})

Effect.runPromise(program.pipe(Effect.provide(PgAdminLive))).catch((err) => {
  console.error(err)
  process.exit(1)
})
