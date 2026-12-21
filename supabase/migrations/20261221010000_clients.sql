-- Clients, with each part of the address in a column of its own, and the
-- job library opened up for searching by client and job site.
--
-- Needs the cabinetry schema and its keep_newest() trigger function from
-- 20261205000000_cabinetry_schema.sql. Safe to run more than once, and it
-- touches nothing outside the cabinetry schema.

create table if not exists cabinetry.clients (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id         text        not null,
  name       text        not null default '',
  company    text        not null default '',
  phone      text        not null default '',
  email      text        not null default '',
  street     text        not null default '',
  unit       text        not null default '',
  city       text        not null default '',
  state      text        not null default '',
  zip        text        not null default '',
  notes      text        not null default '',
  created_at timestamptz not null default now(),
  -- When the client was saved in the browser. Newest save wins.
  updated_at timestamptz not null,
  -- Deletes are kept as tombstones so other devices learn about them.
  deleted    boolean     not null default false,
  -- When the server last accepted a change. Browsers pull from this cursor.
  synced_at  timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists clients_user_synced on cabinetry.clients (user_id, synced_at);
create index if not exists clients_user_name on cabinetry.clients (user_id, lower(name));
create index if not exists clients_user_city on cabinetry.clients (user_id, lower(city), state);
create index if not exists clients_user_zip on cabinetry.clients (user_id, zip);

drop trigger if exists keep_newest on cabinetry.clients;
create trigger keep_newest
  before insert or update on cabinetry.clients
  for each row execute function cabinetry.keep_newest();

alter table cabinetry.clients enable row level security;

drop policy if exists "own clients: read" on cabinetry.clients;
create policy "own clients: read" on cabinetry.clients
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "own clients: insert" on cabinetry.clients;
create policy "own clients: insert" on cabinetry.clients
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "own clients: update" on cabinetry.clients;
create policy "own clients: update" on cabinetry.clients
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on cabinetry.clients from public, anon;
grant select, insert, update on cabinetry.clients to authenticated;
grant all on cabinetry.clients to service_role;

-- Jobs keep the whole project in `data`. These columns are worked out from it
-- by the database on every save, so the app sends nothing new and an older
-- copy of the app keeps syncing as before. They make "every job for this
-- client" and "every job in Tyler" plain queries:
--
--   select name, site_street, site_city from cabinetry.jobs
--    where not deleted and lower(site_city) = 'tyler';
--
-- Jobs saved before the address was split into parts have nulls here until
-- they are next saved.
alter table cabinetry.jobs
  add column if not exists client_id   text generated always as (nullif(data ->> 'clientId', '')) stored,
  add column if not exists site_street text generated always as (data -> 'address' ->> 'street') stored,
  add column if not exists site_unit   text generated always as (data -> 'address' ->> 'unit') stored,
  add column if not exists site_city   text generated always as (data -> 'address' ->> 'city') stored,
  add column if not exists site_state  text generated always as (data -> 'address' ->> 'state') stored,
  add column if not exists site_zip    text generated always as (data -> 'address' ->> 'zip') stored;

create index if not exists jobs_user_client on cabinetry.jobs (user_id, client_id);
create index if not exists jobs_user_site_city on cabinetry.jobs (user_id, lower(site_city), site_state);
create index if not exists jobs_user_site_zip on cabinetry.jobs (user_id, site_zip);

notify pgrst, 'reload schema';
