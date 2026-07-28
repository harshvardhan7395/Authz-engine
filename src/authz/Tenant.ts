import { SqlClient, SqlError } from "@effect/sql"
import { Effect } from "effect"

const SAFE_ID = /^[a-z0-9-]+$/

// Runs `effect` inside a transaction with app.current_institution_id set for
// its duration, so every RLS-protected query it issues is scoped to this
// tenant by Postgres itself - not by any filter our application code writes.
// SET LOCAL doesn't support bind parameters, so the id is validated against a
// strict allowlist pattern before being interpolated.
export const withTenant = <A, E, R>(
  institutionId: string,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | SqlError.SqlError | Error, R | SqlClient.SqlClient> =>
  Effect.gen(function* () {
    if (!SAFE_ID.test(institutionId)) {
      return yield* Effect.fail(new Error(`Invalid institutionId: ${institutionId}`))
    }
    const sql = yield* SqlClient.SqlClient
    return yield* sql.withTransaction(
      Effect.gen(function* () {
        yield* sql.unsafe(`set local app.current_institution_id = '${institutionId}'`)
        return yield* effect
      }),
    )
  })
