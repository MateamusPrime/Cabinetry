-- Cloud copy of the Cabinetry job library.
--
-- Everything lives in its own `cabinetry` schema, so it can share a Supabase
-- instance with another app without touching any of that app's tables. The
-- only things shared are the Supabase services themselves and its sign-in
-- accounts (auth.users); each person still sees only their own jobs.
--
-- One row per saved job per signed-in user. The browser keeps its own copy in
-- local storage and treats this table as the place other browsers and devices
-- meet; see src/sync/ for the client side.
--
-- Safe to run more than once. It creates and replaces objects inside the
-- cabinetry schema only, and drops nothing outside it.

create schema if not exists cabinetry;

create table if not exists cabinetry.jobs (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id         text        not null,
  name       text        not null default '',
  client     text        not null default '',
  -- The whole project as the app saves it. Null once the job is deleted.
  data       jsonb,
  -- When the job was saved in the browser. Newest save wins.
  updated_at timestamptz not null,
  -- Deletes are kept as tombstones so other devices learn about them.
  deleted    boolean     not null default false,
  -- When the server last accepted a change. Browsers pull from this cursor.
  synced_at  timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists jobs_user_synced on cabinetry.jobs (user_id, synced_at);

-- Newest save wins, decided here so two devices pushing at once cannot let an
-- older copy overwrite a newer one. A stale write leaves the row untouched.
create or replace function cabinetry.keep_newest()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return old;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists keep_newest on cabinetry.jobs;
create trigger keep_newest
  before insert or update on cabinetry.jobs
  for each row execute function cabinetry.keep_newest();

-- Each user sees and changes only their own jobs. Nothing for anon.
alter table cabinetry.jobs enable row level security;

drop policy if exists "own jobs: read" on cabinetry.jobs;
create policy "own jobs: read" on cabinetry.jobs
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "own jobs: insert" on cabinetry.jobs;
create policy "own jobs: insert" on cabinetry.jobs
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "own jobs: update" on cabinetry.jobs;
create policy "own jobs: update" on cabinetry.jobs
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on schema cabinetry from public, anon;
revoke all on cabinetry.jobs from public, anon;
grant usage on schema cabinetry to authenticated, service_role;
grant select, insert, update on cabinetry.jobs to authenticated;
grant all on cabinetry.jobs to service_role;

-- Let the API pick up the new table without a restart (once the schema is
-- exposed; see supabase/oracle/setup-cabinetry.sh).
notify pgrst, 'reload schema';
