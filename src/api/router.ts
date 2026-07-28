import { SqlClient } from "@effect/sql"
import { os } from "@orpc/server"
import { Effect, type ManagedRuntime } from "effect"
import * as TupleStore from "../authz/TupleStore"
import { check } from "../authz/Check"
import { explain } from "../authz/Explain"
import { z } from "zod"

const RelationZ = z.enum(["instructor", "student", "ta", "enrolled"])

const CheckInput = z.object({
  institutionId: z.string(),
  subject: z.string(),
  relation: RelationZ,
  object: z.string(),
})

const AddTupleInput = z.object({
  institutionId: z.string(),
  subject: z.string(),
  relation: RelationZ,
  object: z.string(),
})

export const createRouter = (runtime: ManagedRuntime.ManagedRuntime<SqlClient.SqlClient, unknown>) => {
  const checkProcedure = os.input(CheckInput).handler(({ input }) =>
    runtime.runPromise(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        const decision = yield* check(sql, input)
        return yield* explain(sql, input, decision)
      }),
    ),
  )

  const addTupleProcedure = os.input(AddTupleInput).handler(({ input }) =>
    runtime.runPromise(
      Effect.gen(function* () {
        const sql = yield* SqlClient.SqlClient
        return yield* TupleStore.write(sql, input)
      }),
    ),
  )

  return { check: checkProcedure, addTuple: addTupleProcedure }
}

export type AppRouter = ReturnType<typeof createRouter>
