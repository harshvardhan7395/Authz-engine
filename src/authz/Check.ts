import { SqlClient, SqlError } from "@effect/sql"
import { Effect } from "effect"
import { isActive, isWithinWindow, type UserStatus } from "../domain/Attribute"
import type { Relation } from "../domain/Tuple"
import { withTenant } from "./Tenant"

export type DenyReason = "subject_suspended" | "no_relation" | "outside_enrollment_window"

export type Decision = { readonly allowed: true } | { readonly allowed: false; readonly reason: DenyReason }

export interface CheckRequest {
  readonly institutionId: string
  readonly subject: string
  readonly relation: Relation
  readonly object: string
}

// Reads only the materialized table (never walks tuples/hierarchy live) and
// layers the ABAC gates on top: relation existence is necessary but not
// sufficient - a suspended account or an expired cohort window still denies,
// even though the underlying relation tuple is untouched.
//
// `sql` is passed in for building queries, but SqlClient.SqlClient is still
// required in context because withTenant re-fetches it to wrap the whole
// thing in a transaction - the R channel genuinely isn't `never`.
export const check = (
  sql: SqlClient.SqlClient,
  req: CheckRequest,
): Effect.Effect<Decision, SqlError.SqlError | Error, SqlClient.SqlClient> =>
  withTenant(
    req.institutionId,
    Effect.gen(function* () {
      const [subjType, subjId] = req.subject.split(":")
      if (subjType === "user" && subjId) {
        const rows = yield* sql<{ status: UserStatus }>`select status from app_users where id = ${subjId}`
        const user = rows[0]
        if (user && !isActive(user.status)) {
          return { allowed: false, reason: "subject_suspended" } as const
        }
      }

      const relRows = yield* sql`
        select version from materialized_relations
        where subject = ${req.subject} and relation = ${req.relation} and object = ${req.object}
      `
      if (relRows.length === 0) {
        return { allowed: false, reason: "no_relation" } as const
      }

      const [objType, objId] = req.object.split(":")
      if (objType === "cohort" && objId) {
        const cohortRows = yield* sql<{ start_date: Date; end_date: Date }>`
          select start_date, end_date from cohorts where id = ${objId}
        `
        const cohort = cohortRows[0]
        if (cohort && !isWithinWindow({ startDate: cohort.start_date, endDate: cohort.end_date }, new Date())) {
          return { allowed: false, reason: "outside_enrollment_window" } as const
        }
      }

      return { allowed: true } as const
    }),
  )
