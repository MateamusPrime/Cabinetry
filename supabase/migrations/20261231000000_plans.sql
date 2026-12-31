-- Plans: what each account pays for, and the one limit the database itself
-- keeps (how many jobs a plan stores in the cloud).
--
-- Nothing here limits anyone until plans are switched on:
--
--   select cabinetry.start_plans('2027-02-01');  -- from that day
--   select cabinetry.start_plans(now());         -- right away
--   select cabinetry.start_plans(null);          -- off again
--
-- Giving someone a plan without a payment (the owner, a trial, a favour):
--
--   select cabinetry.give_plan('someone@example.com', 'shop');
--   select cabinetry.give_plan('someone@example.com', 'estimator', now() + interval '2 months', 'trial');
--   select cabinetry.give_plan('someone@example.com', 'free');  -- take it back
--
-- An account can read its own plan and nothing else. Only the site's Worker
-- (role cabinetry_server) records payments, and only the database owner can
-- give plans or switch plans on.
--
-- Needs the cabinetry schema from 20261205000000_cabinetry_schema.sql. Safe to
-- run more than once, and it touches nothing outside the cabinetry schema
-- except for creating the cabinetry_server role.

-- ---------------------------------------------------------------- the plans

-- The same ids and job limits as src/plans/plans.ts; a test keeps them equal.
create table if not exists cabinetry.plans (
  id         text primary key,
  rank       int  not null,
  -- Jobs kept in the cloud. Null means no limit.
  saved_jobs int
);

insert into cabinetry.plans (id, rank, saved_jobs) values
  ('free',      0, 1),
  ('estimator', 1, null),
  ('shop',      2, null)
on conflict (id) do update set rank = excluded.rank, saved_jobs = excluded.saved_jobs;

-- When plans start to count. One row; null means they don't.
create table if not exists cabinetry.plan_settings (
  only_row boolean primary key default true check (only_row),
  starts_at timestamptz
);
insert into cabinetry.plan_settings (only_row) values (true) on conflict do nothing;

-- Plans given by hand.
create table if not exists cabinetry.plan_grants (
  user_id    uuid        primary key references auth.users (id) on delete cascade,
  plan       text        not null references cabinetry.plans (id),
  -- Null means it does not run out.
  until      timestamptz,
  note       text        not null default '',
  created_at timestamptz not null default now()
);

-- Paid subscriptions, as the payment provider last reported them.
create table if not exists cabinetry.subscriptions (
  id                   text        primary key,
  user_id              uuid        not null references auth.users (id) on delete cascade,
  provider             text        not null default 'stripe',
  customer_id          text        not null,
  plan                 text        not null references cabinetry.plans (id),
  status               text        not null,
  current_period_end   timestamptz,
  cancel_at_period_end boolean     not null default false,
  -- When the Worker read this from the provider; an older read never wins.
  seen_at              timestamptz not null
);
create index if not exists subscriptions_user on cabinetry.subscriptions (user_id);

alter table cabinetry.plans enable row level security;
alter table cabinetry.plan_settings enable row level security;
alter table cabinetry.plan_grants enable row level security;
alter table cabinetry.subscriptions enable row level security;

-- No policies and no grants: these are reached only through the functions
-- below, so an account can never write its own plan.
revoke all on cabinetry.plans, cabinetry.plan_settings, cabinetry.plan_grants, cabinetry.subscriptions
  from public, anon, authenticated;
grant all on cabinetry.plans, cabinetry.plan_settings, cabinetry.plan_grants, cabinetry.subscriptions
  to service_role;

-- ------------------------------------------------------------ reading a plan

create or replace function cabinetry.plans_on()
returns boolean language sql stable security definer set search_path = pg_catalog as $$
  select coalesce((select starts_at <= now() from cabinetry.plan_settings), false)
$$;

-- The best plan an account has, given or paid. A payment that failed keeps
-- its plan while the provider retries it (past_due); once the provider gives
-- up or the subscription ends, it stops counting.
create or replace function cabinetry.effective_plan(p_user uuid)
returns text language sql stable security definer set search_path = pg_catalog as $$
  select p.id from cabinetry.plans p
  where p.id = 'free'
     or p.id = (select g.plan from cabinetry.plan_grants g
                where g.user_id = p_user and (g.until is null or g.until > now()))
     or p.id in (select s.plan from cabinetry.subscriptions s
                 where s.user_id = p_user and s.status in ('active', 'trialing', 'past_due'))
  order by p.rank desc limit 1
$$;

create or replace function cabinetry.plan_status(p_user uuid)
returns jsonb language sql stable security definer set search_path = pg_catalog as $$
  select jsonb_build_object(
    'plan', cabinetry.effective_plan(p_user),
    'starts_at', (select starts_at from cabinetry.plan_settings),
    'given_until', (select g.until from cabinetry.plan_grants g where g.user_id = p_user),
    'paid', (select jsonb_build_object(
               'plan', s.plan, 'status', s.status,
               'current_period_end', s.current_period_end,
               'cancel_at_period_end', s.cancel_at_period_end)
             from cabinetry.subscriptions s join cabinetry.plans p on p.id = s.plan
             where s.user_id = p_user and s.status in ('active', 'trialing', 'past_due')
             order by p.rank desc limit 1))
$$;

-- What the app asks for: the signed-in account's own plan.
create or replace function cabinetry.my_plan()
returns jsonb language sql stable security definer set search_path = pg_catalog as $$
  select cabinetry.plan_status(auth.uid())
$$;

-- When plans start, for visitors who are not signed in.
create or replace function cabinetry.plan_rollout()
returns jsonb language sql stable security definer set search_path = pg_catalog as $$
  select jsonb_build_object('starts_at', (select starts_at from cabinetry.plan_settings))
$$;

-- --------------------------------------------------------- recording payments

create or replace function cabinetry.billing_account(p_user uuid)
returns jsonb language sql stable security definer set search_path = pg_catalog as $$
  select jsonb_build_object(
    'customer_id', (select customer_id from cabinetry.subscriptions
                    where user_id = p_user order by seen_at desc limit 1),
    'subscription_id', (select id from cabinetry.subscriptions
                        where user_id = p_user and status in ('active', 'trialing', 'past_due')
                        order by seen_at desc limit 1))
$$;

-- False when the account no longer exists, so the Worker can stop retrying.
create or replace function cabinetry.record_subscription(
  p_id text, p_user uuid, p_customer text, p_plan text, p_status text,
  p_period_end timestamptz, p_cancel_at_period_end boolean, p_seen_at timestamptz)
returns boolean language plpgsql security definer set search_path = pg_catalog as $$
begin
  if not exists (select 1 from auth.users where id = p_user) then return false; end if;
  insert into cabinetry.subscriptions as s
    (id, user_id, customer_id, plan, status, current_period_end, cancel_at_period_end, seen_at)
  values (p_id, p_user, p_customer, p_plan, p_status, p_period_end, p_cancel_at_period_end, p_seen_at)
  on conflict (id) do update set
    customer_id = excluded.customer_id, plan = excluded.plan, status = excluded.status,
    current_period_end = excluded.current_period_end,
    cancel_at_period_end = excluded.cancel_at_period_end, seen_at = excluded.seen_at
  -- A subscription never moves to another account.
  where s.user_id = excluded.user_id and s.seen_at <= excluded.seen_at;
  return true;
end;
$$;

-- ------------------------------------------------- for the database owner only

create or replace function cabinetry.give_plan(
  p_email text, p_plan text, p_until timestamptz default null, p_note text default '')
returns text language plpgsql set search_path = pg_catalog as $$
declare v_user uuid;
begin
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then
    raise exception 'No account uses %. They need to sign in to Cabinetry once first.', p_email;
  end if;
  if p_plan = 'free' then
    delete from cabinetry.plan_grants where user_id = v_user;
  else
    insert into cabinetry.plan_grants (user_id, plan, until, note) values (v_user, p_plan, p_until, p_note)
    on conflict (user_id) do update set plan = excluded.plan, until = excluded.until, note = excluded.note;
  end if;
  return p_email || ' is now on ' || cabinetry.effective_plan(v_user);
end;
$$;

create or replace function cabinetry.start_plans(p_from timestamptz)
returns text language plpgsql set search_path = pg_catalog as $$
begin
  update cabinetry.plan_settings set starts_at = p_from where only_row;
  return case when p_from is null then 'Plans are off: every account can use everything.'
              when p_from <= now() then 'Plans are on.'
              else 'Plans start ' || p_from::text end;
end;
$$;

-- ------------------------------------------------ the job limit, kept here

-- A job over the plan's limit is skipped rather than refused, so one job over
-- the limit cannot stop the rest of a sync. The API returns only the rows it
-- kept, which is how the app knows (src/sync/engine.ts). A job already in the
-- cloud always keeps syncing, whatever the plan.
create or replace function cabinetry.limit_saved_jobs()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare v_limit int;
begin
  if new.deleted then return new; end if;
  if tg_op = 'UPDATE' and not old.deleted then return new; end if;
  if not cabinetry.plans_on() then return new; end if;
  select saved_jobs into v_limit from cabinetry.plans where id = cabinetry.effective_plan(new.user_id);
  if v_limit is null then return new; end if;
  -- One at a time per account, so two devices can't both take the last place.
  perform pg_advisory_xact_lock(hashtextextended('cabinetry.jobs:' || new.user_id::text, 0));
  if exists (select 1 from cabinetry.jobs where user_id = new.user_id and id = new.id and not deleted) then
    return new;
  end if;
  if (select count(*) from cabinetry.jobs where user_id = new.user_id and not deleted) >= v_limit then
    return null;
  end if;
  return new;
end;
$$;

-- Named to run before keep_newest, which stamps the rows that are kept.
drop trigger if exists a_limit_saved_jobs on cabinetry.jobs;
create trigger a_limit_saved_jobs
  before insert or update on cabinetry.jobs
  for each row execute function cabinetry.limit_saved_jobs();

-- ------------------------------------------------------------------- access

-- The site's Worker signs in to the API as this role, with a key made by
-- supabase/oracle/setup-cabinetry.sh. It can run the four functions granted
-- to it below and nothing else: no jobs, no clients, no other app's data.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'cabinetry_server') then
    create role cabinetry_server nologin noinherit;
  end if;
end $$;
grant cabinetry_server to authenticator;
grant usage on schema cabinetry to cabinetry_server;

revoke execute on all functions in schema cabinetry from public, anon, authenticated, cabinetry_server;
grant execute on function cabinetry.my_plan() to authenticated;
grant execute on function cabinetry.plan_status(uuid) to cabinetry_server;
grant execute on function cabinetry.plan_rollout() to cabinetry_server;
grant execute on function cabinetry.billing_account(uuid) to cabinetry_server;
grant execute on function cabinetry.record_subscription(text, uuid, text, text, text, timestamptz, boolean, timestamptz)
  to cabinetry_server;

notify pgrst, 'reload schema';
