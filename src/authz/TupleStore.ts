import { SqlClient } from "@effect/sql"
import { Effect } from "effect"
import type { Tuple, TupleInput } from "../domain/Tuple"
import * as Materializer from "./Materializer"
import { withTenant } from "./Tenant"

const OWNER_TABLE: Record<string, string> = {
  faculty: "faculties",
  course: "courses",
  cohort: "cohorts",
  user: "app_users",
}

// Runs inside an already tenant-scoped transaction (RLS active). If the
// object doesn't belong to this tenant, the SELECT simply returns no rows -
// Postgres hides it, we never see "it belongs to someone else" as a distinct
// case to handle.
const objectExistsInTenant = (sql: SqlClient.SqlClient, object: string) =>
  Effect.gen(function* () {
    const [type, id] = object.split(":")
    const table = type ? OWNER_TABLE[type] : undefined
    if (!table || !id) return false
    const rows = yield* sql.unsafe(`select 1 from ${table} where id = $1`, [id])
    return rows.length > 0
  })

export const write = (sql: SqlClient.SqlClient, input: TupleInput) =>
  withTenant(
    input.institutionId,
    Effect.gen(function* () {
      const exists = yield* objectExistsInTenant(sql, input.object)
      if (!exists) {
        return yield* Effect.fail(new Error(`Object ${input.object} not found in tenant ${input.institutionId}`))
      }
      const rows = yield* sql<Tuple>`
        insert into tuples (subject, relation, object, institution_id)
        values (${input.subject}, ${input.relation}, ${input.object}, ${input.institutionId})
        returning
          id,
          subject,
          relation,
          object,
          institution_id as "institutionId",
          created_at as "createdAt"
      `
      yield* Materializer.expand(sql, input.institutionId, input.subject, input.relation, input.object)
      return rows[0]
    }),
  )

export const readBySubject = (sql: SqlClient.SqlClient, institutionId: string, subject: string) =>
  withTenant(
    institutionId,
    sql<Tuple>`
      select id, subject, relation, object, institution_id as "institutionId", created_at as "createdAt"
      from tuples where subject = ${subject}
    `,
  )
