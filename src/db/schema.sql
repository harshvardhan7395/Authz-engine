-- Domain hierarchy: institution -> faculty -> course -> cohort -> users
create table if not exists institutions (
  id text primary key,
  name text not null
);

create table if not exists faculties (
  id text primary key,
  institution_id text not null references institutions(id),
  name text not null
);

create table if not exists courses (
  id text primary key,
  faculty_id text not null references faculties(id),
  institution_id text not null references institutions(id),
  name text not null
);

create table if not exists cohorts (
  id text primary key,
  course_id text not null references courses(id),
  institution_id text not null references institutions(id),
  name text not null,
  start_date date not null,
  end_date date not null
);

create table if not exists app_users (
  id text primary key,
  institution_id text not null references institutions(id),
  name text not null,
  status text not null default 'active' check (status in ('active', 'suspended'))
);

-- ReBac tuples: (subject, relation, object), e.g.
--   (user:schmidt, instructor, course:intro-to-ai)
--   (user:schmidt, enrolled,   cohort:leadership-101-2026)
-- institution_id is denormalized at write time from the object's owning institution,
-- purely so RLS can enforce tenant isolation without trusting application code to filter.
create table if not exists tuples (
  id bigserial primary key,
  subject text not null,
  relation text not null,
  object text not null,
  institution_id text not null references institutions(id),
  created_at timestamptz not null default now()
);
create index if not exists idx_tuples_subject on tuples(subject);
create index if not exists idx_tuples_object on tuples(object);

-- Materialized, flattened closure of effective relations, so Check never walks
-- the tuple graph live. Recomputed incrementally by the Materializer on every
-- tuple write. version is bumped on every recompute touching this row so a
-- caller can detect a stale read against an in-flight write.
create table if not exists materialized_relations (
  subject text not null,
  relation text not null,
  object text not null,
  institution_id text not null references institutions(id),
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  primary key (subject, relation, object)
);
create index if not exists idx_materialized_subject on materialized_relations(subject);

-- Rich, internal-only decision trace. Never returned to the API caller directly -
-- the caller-facing deny response is deliberately minimal (see Explain).
create table if not exists audit_log (
  id bigserial primary key,
  ts timestamptz not null default now(),
  institution_id text not null,
  subject text not null,
  action text not null,
  resource text not null,
  decision text not null check (decision in ('allow', 'deny')),
  rule_trace jsonb not null
);

-- Row Level Security: tenant isolation is enforced by Postgres itself, not by
-- application code remembering to filter by institution_id. Every session must
-- SET LOCAL app.current_institution_id before querying a scoped table; rows
-- belonging to other institutions are structurally invisible.
-- The docker-compose POSTGRES_USER (authz) becomes the cluster *superuser*,
-- and superusers bypass RLS unconditionally - FORCE ROW LEVEL SECURITY does
-- NOT override that. So the running API must connect as a separate,
-- non-superuser role for isolation to actually be enforced; authz is kept
-- only for migrations/seeding, which need to write across all tenants.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_user') then
    create role app_user login password 'app_user' nosuperuser nobypassrls;
  end if;
end
$$;
grant usage on schema public to app_user;
grant select, insert, update on
  faculties, courses, cohorts, app_users, tuples, materialized_relations, audit_log, institutions
  to app_user;
grant usage on all sequences in schema public to app_user;

-- FORCE is still required on top of that: by default Postgres exempts the
-- table *owner* from RLS too, and our migration/seed role (authz) owns these
-- tables. Without FORCE, an owner-run query would silently skip RLS.
alter table faculties enable row level security;
alter table faculties force row level security;
alter table courses enable row level security;
alter table courses force row level security;
alter table cohorts enable row level security;
alter table cohorts force row level security;
alter table app_users enable row level security;
alter table app_users force row level security;
alter table tuples enable row level security;
alter table tuples force row level security;
alter table materialized_relations enable row level security;
alter table materialized_relations force row level security;
alter table audit_log enable row level security;
alter table audit_log force row level security;

create policy tenant_isolation on faculties
  using (institution_id = current_setting('app.current_institution_id', true));
create policy tenant_isolation on courses
  using (institution_id = current_setting('app.current_institution_id', true));
create policy tenant_isolation on cohorts
  using (institution_id = current_setting('app.current_institution_id', true));
create policy tenant_isolation on app_users
  using (institution_id = current_setting('app.current_institution_id', true));
create policy tenant_isolation on tuples
  using (institution_id = current_setting('app.current_institution_id', true));
create policy tenant_isolation on materialized_relations
  using (institution_id = current_setting('app.current_institution_id', true));
create policy tenant_isolation on audit_log
  using (institution_id = current_setting('app.current_institution_id', true));
