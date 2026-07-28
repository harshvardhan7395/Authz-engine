import { SqlClient } from "@effect/sql"
import { Effect } from "effect"
import { withTenant } from "../authz/Tenant"
import * as TupleStore from "../authz/TupleStore"
import { PgAdminLive } from "../db/client"

// Two institutions, each with its own faculty/course/cohort tree, plus one
// expired cohort (for the ABAC time-window gate) and one dual-role user
// (Schmidt: instructor on one course, student on a different course in the
// same institution - proves relations are scoped per-resource, not global).
const program = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient

  yield* sql`
    insert into institutions (id, name) values ('cologne', 'University of Cologne'), ('whu', 'WHU')
    on conflict (id) do nothing
  `

  yield* withTenant(
    "cologne",
    Effect.gen(function* () {
      yield* sql`
        insert into faculties (id, institution_id, name) values ('cologne-cs', 'cologne', 'Computer Science')
        on conflict (id) do nothing
      `
      yield* sql`
        insert into courses (id, faculty_id, institution_id, name) values
          ('intro-to-ai', 'cologne-cs', 'cologne', 'Intro to AI'),
          ('data-ethics', 'cologne-cs', 'cologne', 'Data Ethics Workshop')
        on conflict (id) do nothing
      `
      yield* sql`
        insert into cohorts (id, course_id, institution_id, name, start_date, end_date) values
          ('intro-to-ai-2026', 'intro-to-ai', 'cologne', 'Spring 2026', '2026-01-01', '2026-12-31'),
          ('intro-to-ai-2025', 'intro-to-ai', 'cologne', 'Fall 2025', '2025-09-01', '2025-12-20'),
          ('data-ethics-2026', 'data-ethics', 'cologne', 'Spring 2026', '2026-01-01', '2026-12-31')
        on conflict (id) do nothing
      `
      yield* sql`
        insert into app_users (id, institution_id, name, status) values
          ('schmidt', 'cologne', 'Prof. Schmidt', 'active'),
          ('mueller', 'cologne', 'Mueller', 'active')
        on conflict (id) do nothing
      `
    }),
  )

  yield* withTenant(
    "whu",
    Effect.gen(function* () {
      yield* sql`
        insert into faculties (id, institution_id, name) values ('whu-mgmt', 'whu', 'Management')
        on conflict (id) do nothing
      `
      yield* sql`
        insert into courses (id, faculty_id, institution_id, name) values ('leadership-101', 'whu-mgmt', 'whu', 'Leadership 101')
        on conflict (id) do nothing
      `
      yield* sql`
        insert into cohorts (id, course_id, institution_id, name, start_date, end_date) values
          ('leadership-101-2026', 'leadership-101', 'whu', 'Spring 2026', '2026-01-01', '2026-12-31')
        on conflict (id) do nothing
      `
      yield* sql`
        insert into app_users (id, institution_id, name, status) values ('klein', 'whu', 'Klein', 'active')
        on conflict (id) do nothing
      `
    }),
  )

  // Schmidt: instructor at the course level - propagates to every cohort of
  // that course (intro-to-ai-2026 AND the expired intro-to-ai-2025).
  yield* TupleStore.write(sql, {
    institutionId: "cologne",
    subject: "user:schmidt",
    relation: "instructor",
    object: "course:intro-to-ai",
  })
  // Schmidt: student on a *different* course, same institution - the
  // dual-role case. If access were global-role-based, she'd bleed
  // instructor rights in here too.
  yield* TupleStore.write(sql, {
    institutionId: "cologne",
    subject: "user:schmidt",
    relation: "student",
    object: "cohort:data-ethics-2026",
  })
  // Mueller: enrolled in the *expired* cohort - relation exists, but the
  // ABAC time-window gate must still deny live access.
  yield* TupleStore.write(sql, {
    institutionId: "cologne",
    subject: "user:mueller",
    relation: "enrolled",
    object: "cohort:intro-to-ai-2025",
  })
  // Klein: WHU tenant, entirely separate from Cologne - used to prove RLS
  // cross-tenant isolation.
  yield* TupleStore.write(sql, {
    institutionId: "whu",
    subject: "user:klein",
    relation: "enrolled",
    object: "cohort:leadership-101-2026",
  })

  yield* Effect.log("seed complete")
})

Effect.runPromise(program.pipe(Effect.provide(PgAdminLive))).catch((err) => {
  console.error(err)
  process.exit(1)
})
