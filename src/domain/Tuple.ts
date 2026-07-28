import { Schema } from "effect"

const NamespacedId = Schema.String.pipe(Schema.pattern(/^[a-z]+:[a-z0-9-]+$/))

export const Relation = Schema.Literal("instructor", "student", "ta", "enrolled")
export type Relation = typeof Relation.Type

// institutionId is the caller-asserted tenant context this write happens in
// (in production, resolved from the caller's auth session, not user input).
// It is NOT looked up from the object - the object's ownership is validated
// against it via an RLS-scoped query in TupleStore.
export const TupleInput = Schema.Struct({
  subject: NamespacedId,
  relation: Relation,
  object: NamespacedId,
  institutionId: Schema.String,
})
export type TupleInput = typeof TupleInput.Type

export const Tuple = Schema.Struct({
  id: Schema.Number,
  subject: NamespacedId,
  relation: Relation,
  object: NamespacedId,
  institutionId: Schema.String,
  createdAt: Schema.DateFromSelf,
})
export type Tuple = typeof Tuple.Type
