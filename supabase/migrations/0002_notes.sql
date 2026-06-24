-- ===========================================================================
-- Notes feature — tenant-scoped with Row-Level Security.
--
-- A user may read or create notes only for groups they belong to, as
-- determined by the `memberships` table. Tenant isolation is enforced
-- entirely at the database level — no application-code filtering required.
-- ===========================================================================

create table notes (
  id         uuid primary key default gen_random_uuid(),
  group_id   uuid not null references groups(id) on delete cascade,
  author_id  uuid not null references users(id) on delete cascade,
  body       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

grant select, insert on notes to authenticated;

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------------
alter table notes enable row level security;

-- SELECT: caller can only read notes for groups they are a member of.
create policy "notes_select_own_groups"
  on notes for select
  to authenticated
  using (
    group_id in (
      select group_id
      from memberships
      where user_id = (
        select (current_setting('request.jwt.claims', true)::json->>'sub')::uuid
      )
    )
  );

-- INSERT: caller may only create notes in their own groups,
-- and cannot forge a different author_id.
create policy "notes_insert_own_groups"
  on notes for insert
  to authenticated
  with check (
    author_id = (
      select (current_setting('request.jwt.claims', true)::json->>'sub')::uuid
    )
    and group_id in (
      select group_id
      from memberships
      where user_id = (
        select (current_setting('request.jwt.claims', true)::json->>'sub')::uuid
      )
    )
  );

-- ---------------------------------------------------------------------------
-- Keep updated_at current automatically
-- ---------------------------------------------------------------------------
create or replace function notes_set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger notes_updated_at
  before update on notes
  for each row execute procedure notes_set_updated_at();