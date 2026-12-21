-- Shop standards: the settings a shop builds every job with, one row per
-- signed-in user. New jobs start from them; see src/domain/shopStandards.ts.
--
-- Needs the cabinetry schema and its keep_newest() trigger function from
-- 20261205000000_cabinetry_schema.sql. Safe to run more than once, and it
-- touches nothing outside the cabinetry schema.

create table if not exists cabinetry.shop_standards (
  user_id    uuid        primary key default auth.uid() references auth.users (id) on delete cascade,
  -- The standards as the app saves them. Null once they are cleared.
  data       jsonb,
  -- When they were saved in the browser. Newest save wins.
  updated_at timestamptz not null,
  -- When the server last accepted a change.
  synced_at  timestamptz not null default now()
);

-- The same newest-save-wins rule as jobs, so an older copy pushed late
-- cannot overwrite a newer one.
drop trigger if exists keep_newest on cabinetry.shop_standards;
create trigger keep_newest
  before insert or update on cabinetry.shop_standards
  for each row execute function cabinetry.keep_newest();

alter table cabinetry.shop_standards enable row level security;

drop policy if exists "own standards: read" on cabinetry.shop_standards;
create policy "own standards: read" on cabinetry.shop_standards
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "own standards: insert" on cabinetry.shop_standards;
create policy "own standards: insert" on cabinetry.shop_standards
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "own standards: update" on cabinetry.shop_standards;
create policy "own standards: update" on cabinetry.shop_standards
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on cabinetry.shop_standards from public, anon;
grant select, insert, update on cabinetry.shop_standards to authenticated;
grant all on cabinetry.shop_standards to service_role;

notify pgrst, 'reload schema';
