import { SqlClient, SqlError } from "@effect/sql"
import { Effect } from "effect"
import type { Relation } from "../domain/Tuple"

// A relation granted at a higher level of the hierarchy implies the same
// relation at every level below it: instructor-of-course implies
// instructor-of-every-cohort-in-that-course. This walks the hierarchy
// downward from the written object and materializes the flattened result,
// so Check never has to re-derive this by joining institution->faculty->
// course->cohort live on every request - it does one indexed lookup.
const CHILDREN: Record<string, { table: string; parentCol: string; childType: string }> = {
  institution: { table: "faculties", parentCol: "institution_id", childType: "faculty" },
  faculty: { table: "courses", parentCol: "faculty_id", childType: "course" },
  course: { table: "cohorts", parentCol: "course_id", childType: "cohort" },
}

const descendantsOf = (sql: SqlClient.SqlClient, object: string): Effect.Effect<string[], SqlError.SqlError> =>
  Effect.gen(function* () {
    const [type, id] = object.split(":")
    const child = type ? CHILDREN[type] : undefined
    if (!child || !id) return []
    const rows = yield* sql.unsafe<{ id: string }>(`select id from ${child.table} where ${child.parentCol} = $1`, [
      id,
    ])
    const direct = rows.map((r) => `${child.childType}:${r.id}`)
    const nested = yield* Effect.forEach(direct, (d) => descendantsOf(sql, d))
    return [...direct, ...nested.flat()]
  })

// Must run on an already tenant-scoped connection (i.e. inside a withTenant
// transaction) - it relies on RLS to keep the hierarchy walk within one tenant.
export const expand = (
  sql: SqlClient.SqlClient,
  institutionId: string,
  subject: string,
  relation: Relation,
  object: string,
): Effect.Effect<void, SqlError.SqlError> =>
  Effect.gen(function* () {
    const targets = [object, ...(yield* descendantsOf(sql, object))]
    yield* Effect.forEach(
      targets,
      (target) =>
        sql`
          insert into materialized_relations (subject, relation, object, institution_id, version)
          values (${subject}, ${relation}, ${target}, ${institutionId}, 1)
          on conflict (subject, relation, object)
          do update set version = materialized_relations.version + 1, updated_at = now()
        `,
      { discard: true },
    )
  })
