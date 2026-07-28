import { SqlClient, SqlError } from "@effect/sql"
import { Effect } from "effect"
import type { CheckRequest, Decision } from "./Check"
import { withTenant } from "./Tenant"

const PARENT: Record<string, { table: string; parentCol: string; parentType: string }> = {
  cohort: { table: "cohorts", parentCol: "course_id", parentType: "course" },
  course: { table: "courses", parentCol: "faculty_id", parentType: "faculty" },
  faculty: { table: "faculties", parentCol: "institution_id", parentType: "institution" },
}

interface Grant {
  readonly grantedAt: { readonly subject: string; readonly relation: string; readonly object: string }
  readonly path: readonly string[]
}

// Deliberately re-derives the explanation from the raw `tuples` table rather
// than the materialized cache: explanations are shown far less often than
// checks, so it's worth one extra query to get provenance the flattened
// table doesn't retain, instead of adding bookkeeping columns to the hot path.
const findGrantingTuple = (
  sql: SqlClient.SqlClient,
  subject: string,
  relation: string,
  object: string,
): Effect.Effect<Grant | undefined, SqlError.SqlError> =>
  Effect.gen(function* () {
    let current = object
    const path: string[] = [object]
    while (true) {
      const rows = yield* sql`
        select 1 from tuples where subject = ${subject} and relation = ${relation} and object = ${current}
      `
      if (rows.length > 0) {
        return { grantedAt: { subject, relation, object: current }, path }
      }
      const [type, id] = current.split(":")
      const parentDef = type ? PARENT[type] : undefined
      if (!parentDef || !id) return undefined
      const parentRows = yield* sql.unsafe<{ parent_id: string }>(
        `select ${parentDef.parentCol} as parent_id from ${parentDef.table} where id = $1`,
        [id],
      )
      const parentId = parentRows[0]?.parent_id
      if (!parentId) return undefined
      current = `${parentDef.parentType}:${parentId}`
      path.unshift(current)
    }
  })

export interface GrantResponse {
  readonly allowed: true
  readonly explanation: {
    readonly grantedAt: { readonly subject: string; readonly relation: string; readonly object: string }
    readonly path: readonly string[]
  }
}

// The caller-facing deny response is deliberately minimal: it never confirms
// or denies that the target resource exists, and never reveals which rule
// was evaluated. That detail goes only to the internal audit_log, keyed by a
// separate, richer type - a verbose deny response is an enumeration vector
// (see grilling notes), so "audit trace" and "API response" must never be
// the same object.
export interface DenyResponse {
  readonly allowed: false
}

export type ExplainResponse = GrantResponse | DenyResponse

// Same note as Check.check: SqlClient.SqlClient is still required in context
// because withTenant re-fetches it to wrap this in its own transaction.
export const explain = (
  sql: SqlClient.SqlClient,
  req: CheckRequest,
  decision: Decision,
): Effect.Effect<ExplainResponse, SqlError.SqlError | Error, SqlClient.SqlClient> =>
  withTenant(
    req.institutionId,
    Effect.gen(function* () {
      if (decision.allowed) {
        const grant = yield* findGrantingTuple(sql, req.subject, req.relation, req.object)
        const explanation = grant ?? { grantedAt: { subject: req.subject, relation: req.relation, object: req.object }, path: [req.object] }
        yield* sql`
          insert into audit_log (institution_id, subject, action, resource, decision, rule_trace)
          values (${req.institutionId}, ${req.subject}, ${req.relation}, ${req.object}, 'allow', ${JSON.stringify(explanation)}::jsonb)
        `
        return { allowed: true, explanation } as GrantResponse
      }

      yield* sql`
        insert into audit_log (institution_id, subject, action, resource, decision, rule_trace)
        values (
          ${req.institutionId}, ${req.subject}, ${req.relation}, ${req.object}, 'deny',
          ${JSON.stringify({ reason: decision.reason })}::jsonb
        )
      `
      return { allowed: false } as DenyResponse
    }),
  )
