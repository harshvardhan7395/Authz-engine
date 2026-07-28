#!/usr/bin/env bash
# Walks through every scenario the prototype is meant to prove. Requires the
# server running (bun run src/index.ts) with seed data loaded.
set -u

BASE="${BASE_URL:-http://localhost:3000}"

check() {
  curl -s -X POST "$BASE/rpc/check" -H "Content-Type: application/json" -d "{\"json\":$1}"
}

addTuple() {
  curl -s -X POST "$BASE/rpc/addTuple" -H "Content-Type: application/json" -d "{\"json\":$1}"
}

section() { echo; echo "── $1 ──"; }

section "1. Grant: Schmidt is instructor on Intro to AI (direct relation)"
check '{"institutionId":"cologne","subject":"user:schmidt","relation":"instructor","object":"course:intro-to-ai"}'
echo

section "2. Deny: Schmidt is only a STUDENT on Data Ethics - no role bleed across courses"
check '{"institutionId":"cologne","subject":"user:schmidt","relation":"instructor","object":"cohort:data-ethics-2026"}'
echo

section "3. Deny: Mueller IS enrolled in intro-to-ai-2025, but that cohort's window has ended (ABAC gate)"
check '{"institutionId":"cologne","subject":"user:mueller","relation":"enrolled","object":"cohort:intro-to-ai-2025"}'
echo

section "4. The underlying relation from #3 is still there - it's a live-access denial, not deletion"
export PATH="$PATH:/c/Program Files/Docker/Docker/resources/bin"
docker compose exec -T postgres psql -U authz -d authz -tAc \
  "select subject, relation, object from tuples where subject='user:mueller';"

section "5. Grant with explanation: hierarchy propagation - course-level instructor covers this specific cohort"
check '{"institutionId":"cologne","subject":"user:schmidt","relation":"instructor","object":"cohort:intro-to-ai-2026"}'
echo

section "6. Deny response is minimal (no resource/rule detail); the rich trace lives only in audit_log"
echo "API response for #2 was just {allowed:false}. Audit log entry:"
docker compose exec -T postgres psql -U authz -d authz -c \
  "select subject, action, resource, decision, rule_trace from audit_log where subject='user:schmidt' and resource='cohort:data-ethics-2026' order by ts desc limit 1;"

section "7. Check reads the materialized table, not a live join - propagated rows exist immediately after write"
docker compose exec -T postgres psql -U authz -d authz -c \
  "select subject, relation, object, version from materialized_relations where subject='user:schmidt' order by object;"

section "8. Version bump: re-writing an existing tuple increments the materialized row's version"
echo "version before:"
docker compose exec -T postgres psql -U authz -d authz -tAc \
  "select version from materialized_relations where subject='user:schmidt' and relation='instructor' and object='course:intro-to-ai';"
addTuple '{"institutionId":"cologne","subject":"user:schmidt","relation":"instructor","object":"course:intro-to-ai"}'
echo
echo "version after:"
docker compose exec -T postgres psql -U authz -d authz -tAc \
  "select version from materialized_relations where subject='user:schmidt' and relation='instructor' and object='course:intro-to-ai';"

section "9a. Cross-tenant CHECK: WHU tenant context can't see Cologne's course (RLS, not app code)"
check '{"institutionId":"whu","subject":"user:schmidt","relation":"instructor","object":"course:intro-to-ai"}'
echo

section "9b. Cross-tenant WRITE: rejected - the object is invisible under RLS before app code even validates it"
addTuple '{"institutionId":"whu","subject":"user:klein","relation":"instructor","object":"course:intro-to-ai"}'
echo

echo
echo "Done."
