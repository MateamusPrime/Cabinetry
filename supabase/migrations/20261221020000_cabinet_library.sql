-- My cabinets: cabinets a user saved to reuse on any job, one row each.
-- See src/domain/cabinetLibrary.ts and src/sync/cabinetLibrary.ts.
--
-- Needs the cabinetry schema and its keep_newest() trigger function from
-- 20261205000000_cabinetry_schema.sql. Safe to run more than once, and it
-- touches nothing outside the cabinetry schema.

create table if not exists cabinetry.cabinet_library (
  user_id      uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id           text        not null,
  name         text        not null default '',
  -- base, wall, tall, vanity or filler: which run it joins.
  cabinet_type text        not null default '',
  -- The cabinet as the app saves it, with no place in any job. Null once deleted.
  data         jsonb,
  created_at   timestamptz not null default now(),
  -- When it was saved in the browser. Newest save wins.
  updated_at   timestamptz not null,
  -- Deletes are kept as tombstones so other devices learn about them.
  deleted      boolean     not null default false,
  -- When the server last accepted a change. Browsers pull from this cursor.
  synced_at    timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists cabinet_library_user_synced on cabinetry.cabinet_library (user_id, synced_at);
create index if not exists cabinet_library_user_name on cabinetry.cabinet_library (user_id, lower(name));

drop trigger if exists keep_newest on cabinetry.cabinet_library;
create trigger keep_newest
  before insert or update on cabinetry.cabinet_library
  for each row execute function cabinetry.keep_newest();

alter table cabinetry.cabinet_library enable row level security;

drop policy if exists "own library: read" on cabinetry.cabinet_library;
create policy "own library: read" on cabinetry.cabinet_library
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "own library: insert" on cabinetry.cabinet_library;
create policy "own library: insert" on cabinetry.cabinet_library
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "own library: update" on cabinetry.cabinet_library;
create policy "own library: update" on cabinetry.cabinet_library
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on cabinetry.cabinet_library from public, anon;
grant select, insert, update on cabinetry.cabinet_library to authenticated;
grant all on cabinetry.cabinet_library to service_role;

notify pgrst, 'reload schema';
