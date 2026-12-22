-- =============================================================================
-- Migration 26: Control Room, user management (Stage 03)
--
--   user_account_status    who is suspended or deactivated now (absent = active)
--   user_account_actions   the history of what administrators did to an account
--                          (suspensions, restorations, deactivations, warnings, role changes)
--   user_admin_notes       private notes administrators keep about an account
--   admin_users_*          the directory, its summary, its insights and its export
--   admin_user_*           one account: detail, history, notes, and every action
--   my_account_state()     lets the web app ask "is the person signed in here restricted?"
--
-- NONE of the three tables can be read or written from a browser (row level
-- security is on, no policy, no grant). Everything goes through the functions,
-- each of which checks the caller's role AND rank, checks the input, changes the
-- data, writes the history row and writes the audit entry in ONE transaction.
--
-- It also makes three Stage 01/02 functions refuse a suspended or deactivated
-- account (admin_require, admin_my_role, private.is_admin), makes
-- admin_set_role follow the same rules as the new role function, and stops
-- admin_log_action writing the account and role entries by hand.
-- No existing table is changed. No data is changed. Needs migrations 24 and 25.
-- Safe to run twice. To undo: supabase/rollbacks/20261223100000_user_management.down.sql
--
-- Who may do what (the web app mirrors this table; a test compares them):
--   look at the directory and a profile   super_admin, admin, moderator, support
--   see an email address                  super_admin, admin, support
--   notes (read, add, edit own)           super_admin, admin, moderator, support  (only about someone you may act on)
--   warn, suspend, restore a suspension   super_admin, admin, moderator
--   deactivate, reactivate, change roles, export   super_admin, admin
-- Rank rule for every action on a person: you may act only on someone of LOWER rank
-- (super_admin 5, admin 4, moderator 3, content_manager 2, support 1, member 0);
-- a super admin may also act on another super admin; nobody acts on themselves; the
-- last ACTIVE super admin can never be suspended, deactivated or demoted. An admin may
-- only grant or take moderator, content_manager and support.
-- =============================================================================

create schema if not exists private;

-- -----------------------------------------------------------------------------
-- The tables
-- -----------------------------------------------------------------------------
create table if not exists public.user_account_status (
  user_id uuid primary key references auth.users (id) on delete cascade,
  status text not null,
  -- A suspension always has an end; a deactivation has none (it lasts until an administrator reactivates).
  suspended_until timestamptz,
  reason text not null,
  set_by uuid references auth.users (id) on delete set null,
  set_at timestamptz not null default now(),
  constraint user_account_status_valid check (
    (status = 'suspended' and suspended_until is not null) or (status = 'deactivated' and suspended_until is null)
  ),
  constraint user_account_status_reason_valid check (char_length(reason) between 5 and 500)
);
create index if not exists user_account_status_status_idx on public.user_account_status (status, suspended_until);

create table if not exists public.user_account_actions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  performed_by uuid references auth.users (id) on delete set null,
  actor_role text,
  action_type text not null,
  -- Only for warnings.
  category text,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint user_account_actions_type_valid check (action_type in ('suspended', 'restored', 'reactivated', 'deactivated', 'warned', 'role_changed')),
  constraint user_account_actions_category_valid check (
    (action_type = 'warned' and category in ('spam', 'harassment', 'inappropriate_content', 'copyright', 'impersonation', 'other'))
    or (action_type <> 'warned' and category is null)
  ),
  constraint user_account_actions_reason_valid check (reason is null or char_length(reason) between 1 and 500),
  constraint user_account_actions_metadata_valid check (jsonb_typeof(metadata) = 'object' and octet_length(metadata::text) <= 2000)
);
create index if not exists user_account_actions_user_idx on public.user_account_actions (user_id, created_at desc, id desc);

create table if not exists public.user_admin_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  admin_id uuid references auth.users (id) on delete set null,
  note text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_admin_notes_note_valid check (char_length(note) between 1 and 1000)
);
create index if not exists user_admin_notes_user_idx on public.user_admin_notes (user_id, created_at desc);

drop trigger if exists user_admin_notes_set_updated_at on public.user_admin_notes;
create trigger user_admin_notes_set_updated_at
  before update on public.user_admin_notes
  for each row execute function public.set_updated_at();

-- Nobody reads or writes these from a browser. Functions only.
alter table public.user_account_status enable row level security;
alter table public.user_account_actions enable row level security;
alter table public.user_admin_notes enable row level security;
revoke all on public.user_account_status from anon, authenticated;
revoke all on public.user_account_actions from anon, authenticated;
revoke all on public.user_admin_notes from anon, authenticated;
-- Supabase also hands every new counter (sequence) to the browser roles. The history table's id counter is not reachable
-- through the API, but nothing about it should be open either.
revoke all on sequence public.user_account_actions_id_seq from public, anon, authenticated;

-- For the directory's sort and filters (the registration date is the common one). Deliberately NO index on
-- user_presence: that table is rewritten every ~20 seconds per person who is online, and an index on the column that
-- changes would turn each of those cheap in-place updates into a full index write. The few queries that read it scan a
-- table with one row per member, which is instant at any size this app will have for a long time.
create index if not exists profiles_created_at_idx on public.profiles (created_at desc, id);

-- -----------------------------------------------------------------------------
-- Small helpers (not callable from a browser)
-- -----------------------------------------------------------------------------
create or replace function private.role_rank(p_role text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_role when 'super_admin' then 5 when 'admin' then 4 when 'moderator' then 3 when 'content_manager' then 2 when 'support' then 1 else 0 end
$$;
revoke all on function private.role_rank(text) from public, anon, authenticated;

-- 'active', 'suspended' or 'deactivated' RIGHT NOW. A suspension whose end has passed is active again by itself.
create or replace function private.account_state(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select case when s.status = 'suspended' and s.suspended_until <= now() then 'active' else s.status end
       from public.user_account_status s where s.user_id = p_user),
    'active')
$$;
revoke all on function private.account_state(uuid) from public, anon, authenticated;

create or replace function private.is_restricted(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select private.account_state(p_user) <> 'active' $$;
revoke all on function private.is_restricted(uuid) from public, anon, authenticated;

-- Text from a person: trimmed, within bounds, no control characters (a note may have line breaks).
create or replace function private.clean_text(p_text text, p_min integer, p_max integer, p_multiline boolean default false)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  t text := btrim(coalesce(p_text, ''));
begin
  if char_length(t) < p_min or char_length(t) > p_max then
    raise exception 'invalid_text' using errcode = '22023';
  end if;
  -- Control characters, and the invisible "bidi" characters that make text read backwards or hide what follows.
  if t ~ (case when p_multiline then '[\x01-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]' else '[[:cntrl:]\u202a-\u202e\u2066-\u2069]' end) then
    raise exception 'invalid_text' using errcode = '22023';
  end if;
  return t;
end;
$$;
revoke all on function private.clean_text(text, integer, integer, boolean) from public, anon, authenticated;

-- May this administrator act on that person? Not on yourself; only on someone of lower rank
-- (a super admin may also act on another super admin).
create or replace function private.may_act_on(p_actor uuid, p_actor_role text, p_target uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_actor is distinct from p_target
     and (
       private.role_rank(p_actor_role) > private.role_rank((select a.role from public.admin_roles a where a.user_id = p_target))
       or (p_actor_role = 'super_admin' and exists (select 1 from public.admin_roles a where a.user_id = p_target and a.role = 'super_admin'))
     )
$$;
revoke all on function private.may_act_on(uuid, text, uuid) from public, anon, authenticated;

-- The rank of whoever put the CURRENT restriction on this account: 0 when the account is not restricted right now
-- (including a suspension that has ended by itself) or when nothing is recorded. Nobody may replace, shorten, lift or
-- turn into something else a restriction that someone of higher rank put on.
create or replace function private.restriction_rank(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.account_state(p_user) = 'active' then 0
    else private.role_rank((select h.actor_role from public.user_account_actions h
                             where h.user_id = p_user and h.action_type in ('suspended', 'deactivated')
                             order by h.id desc limit 1))
  end
$$;
revoke all on function private.restriction_rank(uuid) from public, anon, authenticated;

-- Notes and history about a person are private records. Staff read or add them only for someone they may act on: never
-- about themselves, never about their own rank or above. (The profile itself is visible to every role that may open the list.)
create or replace function private.require_records_access(p_actor uuid, p_actor_role text, p_target uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_actor is not distinct from p_target then raise exception 'own_account' using errcode = '42501'; end if;
  if not private.may_act_on(p_actor, p_actor_role, p_target) then raise exception 'not_allowed_on_target' using errcode = '42501'; end if;
end;
$$;
revoke all on function private.require_records_access(uuid, text, uuid) from public, anon, authenticated;

-- Is there another super admin who is not suspended or deactivated?
create or replace function private.another_active_super_admin(p_except uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_roles a
     where a.role = 'super_admin' and a.user_id <> p_except and not private.is_restricted(a.user_id)
  )
$$;
revoke all on function private.another_active_super_admin(uuid) from public, anon, authenticated;

create or replace function private.write_audit(p_actor uuid, p_role text, p_action text, p_target uuid, p_details jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.admin_audit_log (actor_id, actor_role, action, target_type, target_id, details)
  values (p_actor, p_role, p_action, 'user', p_target::text, coalesce(p_details, '{}'::jsonb))
$$;
revoke all on function private.write_audit(uuid, text, text, uuid, jsonb) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- A suspended or deactivated administrator is no longer an administrator.
-- (Same bodies as migrations 24 and 25, plus one condition.)
-- -----------------------------------------------------------------------------
create or replace function private.admin_require(p_roles text[])
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  mine text;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select a.role into mine from public.admin_roles a where a.user_id = caller;
  if mine is null or not (mine = any (p_roles)) or private.is_restricted(caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return mine;
end;
$$;

create or replace function public.admin_my_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select a.role from public.admin_roles a
   where a.user_id = (select auth.uid()) and not private.is_restricted(a.user_id)
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_roles a where a.user_id = (select auth.uid()) and not private.is_restricted(a.user_id)
  )
$$;

-- -----------------------------------------------------------------------------
-- The audit log's entries about accounts and roles come only from the functions that do the work. Stage 01's hand-written
-- entry function (any staff role may call it) no longer accepts those names, so nobody can add a look-alike.
-- (Same body as migration 24, plus one condition.)
-- -----------------------------------------------------------------------------
create or replace function public.admin_log_action(
  p_action text,
  p_target_type text default null,
  p_target_id text default null,
  p_details jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mine text := private.admin_require(array['super_admin', 'admin', 'moderator', 'content_manager', 'support']);
begin
  if p_action ~ '^account\.' or p_action = 'admin.role_changed' then
    raise exception 'reserved_action' using errcode = '22023';
  end if;
  -- A log must never become a place where secrets collect.
  if coalesce(p_details, '{}'::jsonb)::text ~* '"[^"]*(password|passwd|token|secret|cookie|authorization|api_?key|service_role)[^"]*"\s*:' then
    raise exception 'secret_in_audit' using errcode = '22023';
  end if;
  insert into public.admin_audit_log (actor_id, actor_role, action, target_type, target_id, details)
  values ((select auth.uid()), mine, p_action, p_target_type, p_target_id, coalesce(p_details, '{}'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- The signed-in person asks about THEIR OWN account (the web app's gate)
-- -----------------------------------------------------------------------------
create or replace function public.my_account_state()
returns table (state text, until timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select private.account_state((select auth.uid())),
         (select s.suspended_until from public.user_account_status s
           where s.user_id = (select auth.uid()) and private.account_state((select auth.uid())) = 'suspended')
$$;

-- -----------------------------------------------------------------------------
-- The directory
-- -----------------------------------------------------------------------------
create or replace function private.admin_users_rows(
  p_with_email boolean,
  p_search text,
  p_status text,
  p_role text,
  p_verified text,
  p_from date,
  p_to date,
  p_sort text,
  p_dir text
)
returns table (
  user_id uuid, username text, display_name text, avatar_path text, email text, status text, status_until timestamptz,
  role text, verified boolean, created_at timestamptz, last_active timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  term text := nullif(btrim(coalesce(p_search, '')), '');
  pattern text;
begin
  if p_status is not null and p_status not in ('active', 'suspended', 'deactivated') then raise exception 'invalid_filter' using errcode = '22023'; end if;
  if p_role is not null and p_role not in ('member', 'super_admin', 'admin', 'moderator', 'content_manager', 'support') then raise exception 'invalid_filter' using errcode = '22023'; end if;
  if p_verified is not null and p_verified not in ('verified', 'unverified', 'na') then raise exception 'invalid_filter' using errcode = '22023'; end if;
  if p_sort is null or p_dir is null or p_sort not in ('registered', 'name', 'username', 'last_active') or p_dir not in ('asc', 'desc') then raise exception 'invalid_filter' using errcode = '22023'; end if;
  if term is not null then
    if char_length(term) > 100 then raise exception 'invalid_filter' using errcode = '22023'; end if;
    -- A typed % or _ is a letter, not a wildcard.
    pattern := '%' || replace(replace(replace(term, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  return query
  with x as (
    select p.id as uid, p.username as uname, p.display_name as dname, p.avatar_path as apath,
           u.email::text as raw_email,
           private.account_state(p.id) as state,
           (select s.suspended_until from public.user_account_status s where s.user_id = p.id) as until_at,
           (select a.role from public.admin_roles a where a.user_id = p.id) as arole,
           case when u.email is null then null else (u.email_confirmed_at is not null) end as is_verified,
           p.created_at as made_at,
           greatest(up.last_seen_at, u.last_sign_in_at) as active_at
      from public.profiles p
      left join auth.users u on u.id = p.id
      left join public.user_presence up on up.user_id = p.id
  )
  select x.uid, x.uname, x.dname, x.apath,
         case when p_with_email then x.raw_email else null end,
         x.state,
         case when x.state = 'suspended' then x.until_at else null end,
         x.arole, x.is_verified, x.made_at, x.active_at
    from x
   where (term is null
          or x.uname ilike pattern
          or x.dname ilike pattern
          or (p_with_email and x.raw_email ilike pattern))
     and (p_status is null or x.state = p_status)
     and (p_role is null or (p_role = 'member' and x.arole is null) or x.arole = p_role)
     and (p_verified is null
          or (p_verified = 'verified' and x.is_verified is true)
          or (p_verified = 'unverified' and x.is_verified is false)
          or (p_verified = 'na' and x.is_verified is null))
     and (p_from is null or x.made_at >= (p_from::timestamp at time zone 'UTC'))
     and (p_to is null or x.made_at < ((p_to + 1)::timestamp at time zone 'UTC'))
   order by
     case when p_sort = 'registered' and p_dir = 'asc' then x.made_at end asc,
     case when p_sort = 'registered' and p_dir = 'desc' then x.made_at end desc,
     case when p_sort = 'name' and p_dir = 'asc' then lower(x.dname) end asc,
     case when p_sort = 'name' and p_dir = 'desc' then lower(x.dname) end desc,
     case when p_sort = 'username' and p_dir = 'asc' then x.uname end asc,
     case when p_sort = 'username' and p_dir = 'desc' then x.uname end desc,
     case when p_sort = 'last_active' and p_dir = 'asc' then x.active_at end asc nulls last,
     case when p_sort = 'last_active' and p_dir = 'desc' then x.active_at end desc nulls last,
     x.uid;
end;
$$;
revoke all on function private.admin_users_rows(boolean, text, text, text, text, date, date, text, text) from public, anon, authenticated;

create or replace function public.admin_users_list(
  p_search text default null,
  p_status text default null,
  p_role text default null,
  p_verified text default null,
  p_from date default null,
  p_to date default null,
  p_sort text default 'registered',
  p_dir text default 'desc',
  p_limit integer default 25,
  p_offset integer default 0
)
returns table (
  user_id uuid, username text, display_name text, avatar_path text, email text, status text, status_until timestamptz,
  role text, verified boolean, created_at timestamptz, last_active timestamptz, total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  mine text := private.admin_require(array['super_admin', 'admin', 'moderator', 'support']);
begin
  return query
    select r.user_id, r.username, r.display_name, r.avatar_path, r.email, r.status, r.status_until,
           r.role, r.verified, r.created_at, r.last_active, count(*) over ()
      from private.admin_users_rows(mine in ('super_admin', 'admin', 'support'), p_search, p_status, p_role, p_verified, p_from, p_to, p_sort, p_dir) r
     limit least(greatest(coalesce(p_limit, 25), 1), 100)
    offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- CSV export: the same filters, up to 5000 people, with the email column for roles that may see emails.
-- The export writes its own audit entry (what was filtered, how many rows; never the search words or any address).
create or replace function public.admin_users_export(
  p_search text default null,
  p_status text default null,
  p_role text default null,
  p_verified text default null,
  p_from date default null,
  p_to date default null,
  p_sort text default 'registered',
  p_dir text default 'desc'
)
returns table (
  user_id uuid, username text, display_name text, email text, status text, role text, verified boolean, created_at timestamptz, last_active timestamptz
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  mine text := private.admin_require(array['super_admin', 'admin']);
  caller uuid := (select auth.uid());
  n integer;
begin
  return query
    select r.user_id, r.username, r.display_name, r.email, r.status, r.role, r.verified, r.created_at, r.last_active
      from private.admin_users_rows(true, p_search, p_status, p_role, p_verified, p_from, p_to, p_sort, p_dir) r
     limit 5000;
  get diagnostics n = row_count;
  perform private.write_audit(caller, mine, 'account.exported', null,
    jsonb_build_object('rows', n, 'status', p_status, 'role', p_role, 'verified', p_verified, 'from', p_from, 'to', p_to, 'searched', p_search is not null and btrim(p_search) <> '', 'capped', n >= 5000));
end;
$$;

-- -----------------------------------------------------------------------------
-- The six numbers
-- -----------------------------------------------------------------------------
create or replace function public.admin_users_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  today timestamptz := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  month_start timestamptz := date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
  active_n bigint;
begin
  perform private.admin_require(array['super_admin', 'admin', 'moderator', 'support']);
  -- "Active" is anyone who did something SONORA records, was seen online, or signed in, in the last 30 days.
  select count(*) into active_n from (
    select a.user_id from private.admin_activity(now() - interval '30 days') a
    union select up.user_id from public.user_presence up where up.last_seen_at >= now() - interval '30 days'
    union select u.id from auth.users u where u.last_sign_in_at >= now() - interval '30 days'
  ) t;
  return jsonb_build_object(
    'generated_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'total', (select count(*) from public.profiles),
    'active_30d', active_n,
    'new_today', (select count(*) from public.profiles p where p.created_at >= today),
    'new_month', (select count(*) from public.profiles p where p.created_at >= month_start),
    'suspended', (select count(*) from public.profiles p where private.account_state(p.id) = 'suspended'),
    'deactivated', (select count(*) from public.profiles p where private.account_state(p.id) = 'deactivated'),
    'verified', (select count(*) from public.profiles p join auth.users u on u.id = p.id where u.email_confirmed_at is not null),
    'with_email', (select count(*) from public.profiles p join auth.users u on u.id = p.id where u.email is not null)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Insights: how the membership is growing and how involved it is (numbers only, no addresses)
-- -----------------------------------------------------------------------------
create or replace function public.admin_users_insights(p_range text default '30d')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  w record;
  step interval;
  since timestamptz;
  before_total bigint;
  series jsonb;
  tiers jsonb;
  recent jsonb;
begin
  perform private.admin_require(array['super_admin', 'admin', 'moderator', 'support']);
  select * into w from private.admin_window(p_range);
  since := w.since_utc at time zone 'UTC';
  step := case w.bucket when 'hour' then interval '1 hour' else interval '1 day' end;
  select count(*) into before_total from public.profiles p where p.created_at < since;

  select coalesce(jsonb_agg(jsonb_build_object(
           't', to_char(q.b, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
           'new_users', q.c,
           'total', q.cum
         ) order by q.b), '[]'::jsonb)
    into series
    from (
      select g.b, coalesce(n.c, 0) as c, before_total + sum(coalesce(n.c, 0)) over (order by g.b) as cum
        from generate_series(w.since_utc, w.since_utc + ((w.steps - 1) * step), step) as g(b)
        left join (select date_trunc(w.bucket, p.created_at at time zone 'UTC') as b, count(*) as c
                     from public.profiles p where p.created_at >= since group by 1) n on n.b = g.b
    ) q;

  with days as (
    select a.user_id, count(distinct (a.ts at time zone 'UTC')::date) as d
      from private.admin_activity(now() - interval '30 days') a group by 1
  )
  select jsonb_build_object(
           'frequent', count(*) filter (where d >= 10),
           'regular', count(*) filter (where d between 4 and 9),
           'occasional', count(*) filter (where d between 1 and 3),
           'no_record', greatest((select count(*) from public.profiles) - count(*), 0)
         ) into tiers from days;

  select coalesce(jsonb_agg(jsonb_build_object(
           'user_id', r.id, 'display_name', r.display_name, 'username', r.username, 'avatar_path', r.avatar_path, 'at', r.at
         ) order by r.at desc), '[]'::jsonb)
    into recent
    from (
      select p.id, p.display_name, p.username, p.avatar_path, greatest(up.last_seen_at, u.last_sign_in_at) as at
        from public.profiles p
        left join auth.users u on u.id = p.id
        left join public.user_presence up on up.user_id = p.id
       where greatest(up.last_seen_at, u.last_sign_in_at) is not null
       order by greatest(up.last_seen_at, u.last_sign_in_at) desc
       limit 8
    ) r;

  return jsonb_build_object(
    'range', p_range,
    'bucket', w.bucket,
    'generated_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'series', series,
    'status', jsonb_build_object(
      'active', (select count(*) from public.profiles p where private.account_state(p.id) = 'active'),
      'suspended', (select count(*) from public.profiles p where private.account_state(p.id) = 'suspended'),
      'deactivated', (select count(*) from public.profiles p where private.account_state(p.id) = 'deactivated')),
    'verification', jsonb_build_object(
      'verified', (select count(*) from public.profiles p join auth.users u on u.id = p.id where u.email_confirmed_at is not null),
      'unverified', (select count(*) from public.profiles p join auth.users u on u.id = p.id where u.email is not null and u.email_confirmed_at is null),
      'not_applicable', (select count(*) from public.profiles p join auth.users u on u.id = p.id where u.email is null)),
    'roles', jsonb_build_object(
      'member', (select count(*) from public.profiles p where not exists (select 1 from public.admin_roles a where a.user_id = p.id)),
      'super_admin', (select count(*) from public.admin_roles a where a.role = 'super_admin'),
      'admin', (select count(*) from public.admin_roles a where a.role = 'admin'),
      'moderator', (select count(*) from public.admin_roles a where a.role = 'moderator'),
      'content_manager', (select count(*) from public.admin_roles a where a.role = 'content_manager'),
      'support', (select count(*) from public.admin_roles a where a.role = 'support')),
    -- Two different things, kept apart: what people RECORDED (listening, playlists, messages...) and whether they were SEEN (online or signed in).
    'engagement', jsonb_build_object(
      'recorded_activity_30d', tiers,
      'listened_30d', (select count(distinct s.user_id) from public.listening_sessions s where s.started_at >= now() - interval '30 days' and s.credited_seconds > 0),
      'seen_online_30d', (select count(*) from public.user_presence up where up.last_seen_at >= now() - interval '30 days'),
      'signed_in_30d', (select count(*) from auth.users u where u.last_sign_in_at >= now() - interval '30 days')),
    'recent_active', recent
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- One account
-- -----------------------------------------------------------------------------
create or replace function public.admin_user_detail(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  mine text := private.admin_require(array['super_admin', 'admin', 'moderator', 'support']);
  with_email boolean := mine in ('super_admin', 'admin', 'support');
  -- Notes and history are private records: only for someone you may act on (never about yourself, never about your own rank or above).
  can_see boolean := private.may_act_on((select auth.uid()), mine, p_user);
  p record;
  u record;
  s record;
  recent jsonb;
begin
  select pr.* into p from public.profiles pr where pr.id = p_user;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select au.email, au.email_confirmed_at, au.last_sign_in_at into u from auth.users au where au.id = p_user;
  select st.status, st.suspended_until, st.reason, st.set_at, st.set_by, setter.display_name as set_by_name
    into s
    from public.user_account_status st left join public.profiles setter on setter.id = st.set_by
   where st.user_id = p_user;

  select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.at, 'label', e.label, 'is_private', e.is_private, 'minutes', e.minutes) order by e.at desc), '[]'::jsonb)
    into recent
    from (
      select * from (
        select * from (
          select 'room_created'::text as kind, r.created_at as at, r.name as label, false as is_private, null::integer as minutes
            from public.rooms r where r.host_id = p_user and not r.is_private order by r.created_at desc limit 8) a
        union all
        select * from (
          select 'room_joined', m.joined_at, r.name, false, null::integer
            from public.room_members m join public.rooms r on r.id = m.room_id
           where m.user_id = p_user and m.role <> 'host' and not r.is_private order by m.joined_at desc limit 8) b
        union all
        select * from (
          select 'playlist_created', pl.created_at, pl.name, false, null::integer
            from public.playlists pl where pl.owner_id = p_user and pl.visibility = 'public' order by pl.created_at desc limit 8) c
        union all
        select * from (
          select 'listened', ls.started_at, null::text, false, round(ls.credited_seconds / 60.0)::integer
            from public.listening_sessions ls where ls.user_id = p_user and ls.credited_seconds > 0 order by ls.started_at desc limit 8) d
      ) all_events
      order by at desc limit 15
    ) e;

  return jsonb_build_object(
    'viewer', jsonb_build_object('role', mine),
    'profile', jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_path', p.avatar_path, 'bio', p.bio, 'created_at', p.created_at, 'updated_at', p.updated_at),
    'account', jsonb_build_object(
      'email', case when with_email then u.email else null end,
      'email_visible', with_email,
      'verified', case when u.email is null then null else (u.email_confirmed_at is not null) end,
      'last_sign_in_at', u.last_sign_in_at,
      'last_seen_at', (select up.last_seen_at from public.user_presence up where up.user_id = p_user)),
    'status', jsonb_build_object(
      'state', private.account_state(p_user),
      'until', case when private.account_state(p_user) = 'suspended' then s.suspended_until else null end,
      'reason', case when private.account_state(p_user) <> 'active' then s.reason else null end,
      'since', case when private.account_state(p_user) <> 'active' then s.set_at else null end,
      'by', case when private.account_state(p_user) <> 'active' then s.set_by_name else null end),
    'role', (select a.role from public.admin_roles a where a.user_id = p_user),
    'activity', jsonb_build_object(
      'listening_sessions', (select count(*) from public.listening_sessions ls where ls.user_id = p_user and ls.credited_seconds > 0),
      'listening_minutes', (select coalesce(round(sum(ls.credited_seconds) / 60.0), 0) from public.listening_sessions ls where ls.user_id = p_user and ls.credited_seconds > 0),
      'last_listened_at', (select max(ls.started_at) from public.listening_sessions ls where ls.user_id = p_user and ls.credited_seconds > 0),
      'songs_listened', (select count(distinct (t.provider, t.track_id)) from public.listening_tracks t where t.user_id = p_user),
      'rooms_hosted', (select count(*) from public.rooms r where r.host_id = p_user),
      'rooms_joined', (select count(*) from public.room_members m where m.user_id = p_user and m.role <> 'host'),
      'playlists', (select count(*) from public.playlists pl where pl.owner_id = p_user),
      'songs_liked', (select count(*) from public.user_liked_tracks l where l.user_id = p_user),
      'friends', (select count(*) from public.friendships f where f.status = 'accepted' and (f.requester_id = p_user or f.addressee_id = p_user)),
      'followers', (select count(*) from public.user_follows f where f.followee_id = p_user),
      'following', (select count(*) from public.user_follows f where f.follower_id = p_user),
      'messages_sent', (select count(*) from public.messages m where m.sender_id = p_user and m.deleted_at is null)),
    'recent', recent,
    'records_visible', can_see,
    'counts', jsonb_build_object(
      'warnings', case when can_see then (select count(*) from public.user_account_actions h where h.user_id = p_user and h.action_type = 'warned') else 0 end,
      'suspensions', case when can_see then (select count(*) from public.user_account_actions h where h.user_id = p_user and h.action_type = 'suspended') else 0 end,
      'notes', case when can_see then (select count(*) from public.user_admin_notes n where n.user_id = p_user) else 0 end)
  );
end;
$$;

create or replace function public.admin_user_history(p_user uuid, p_limit integer default 50)
returns table (id bigint, action_type text, category text, reason text, metadata jsonb, performed_by uuid, actor_name text, actor_role text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  mine text := private.admin_require(array['super_admin', 'admin', 'moderator', 'support']);
begin
  perform private.require_records_access((select auth.uid()), mine, p_user);
  return query
    select h.id, h.action_type, h.category, h.reason, h.metadata, h.performed_by, pr.display_name, h.actor_role, h.created_at
      from public.user_account_actions h
      left join public.profiles pr on pr.id = h.performed_by
     where h.user_id = p_user
     order by h.created_at desc, h.id desc
     limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- -----------------------------------------------------------------------------
-- Notes. Never visible to the person they are about: no grant, no policy, and the
-- data export ("Download my data") reads only the tables it names.
-- -----------------------------------------------------------------------------
create or replace function public.admin_user_notes(p_user uuid)
returns table (id uuid, note text, admin_id uuid, author_name text, author_role text, created_at timestamptz, updated_at timestamptz, mine boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  mine text := private.admin_require(array['super_admin', 'admin', 'moderator', 'support']);
begin
  perform private.require_records_access((select auth.uid()), mine, p_user);
  return query
    select n.id, n.note, n.admin_id, pr.display_name, (select a.role from public.admin_roles a where a.user_id = n.admin_id),
           n.created_at, n.updated_at, n.admin_id = (select auth.uid())
      from public.user_admin_notes n
      left join public.profiles pr on pr.id = n.admin_id
     where n.user_id = p_user
     order by n.created_at desc, n.id
     limit 100;
end;
$$;

create or replace function public.admin_user_note_add(p_user uuid, p_note text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  mine text := private.admin_require(array['super_admin', 'admin', 'moderator', 'support']);
  caller uuid := (select auth.uid());
  text_ text := private.clean_text(p_note, 1, 1000, true);
  new_id uuid;
begin
  if not exists (select 1 from public.profiles pr where pr.id = p_user) then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_records_access(caller, mine, p_user);
  insert into public.user_admin_notes (user_id, admin_id, note) values (p_user, caller, text_) returning id into new_id;
  perform private.write_audit(caller, mine, 'account.note_added', p_user, jsonb_build_object('note_id', new_id));
  return new_id;
end;
$$;

-- Only the author changes a note's words (so a note always says what its named author wrote). A super admin or admin may remove
-- a note written by someone of lower rank (a super admin, anyone's), never one about themselves.
create or replace function public.admin_user_note_update(p_note uuid, p_note_text text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mine text := private.admin_require(array['super_admin', 'admin', 'moderator', 'support']);
  caller uuid := (select auth.uid());
  text_ text := private.clean_text(p_note_text, 1, 1000, true);
  target uuid;
  author uuid;
begin
  select n.user_id, n.admin_id into target, author from public.user_admin_notes n where n.id = p_note;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_records_access(caller, mine, target);
  if author is distinct from caller then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.user_admin_notes n set note = text_ where n.id = p_note;
  perform private.write_audit(caller, mine, 'account.note_edited', target, jsonb_build_object('note_id', p_note));
end;
$$;

create or replace function public.admin_user_note_delete(p_note uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mine text := private.admin_require(array['super_admin', 'admin', 'moderator', 'support']);
  caller uuid := (select auth.uid());
  target uuid;
  author uuid;
begin
  select n.user_id, n.admin_id into target, author from public.user_admin_notes n where n.id = p_note;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_records_access(caller, mine, target);
  if author is distinct from caller
     and not (mine = 'super_admin'
              or (mine = 'admin' and private.role_rank(mine) > private.role_rank((select a.role from public.admin_roles a where a.user_id = author)))) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  delete from public.user_admin_notes n where n.id = p_note;
  perform private.write_audit(caller, mine, 'account.note_deleted', target, jsonb_build_object('note_id', p_note));
end;
$$;

-- -----------------------------------------------------------------------------
-- The actions. Each: role, rank, input, change, history row, audit entry: one transaction.
-- -----------------------------------------------------------------------------
create or replace function private.act_lock()
returns void
language sql
security definer
set search_path = ''
as $$ select pg_advisory_xact_lock(7260301) $$;
revoke all on function private.act_lock() from public, anon, authenticated;

create or replace function public.admin_user_suspend(p_user uuid, p_reason text, p_days integer)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  mine text := private.admin_require(array['super_admin', 'admin', 'moderator']);
  caller uuid := (select auth.uid());
  why text := private.clean_text(p_reason, 5, 500);
  until_at timestamptz;
  state text;
begin
  perform private.act_lock();
  mine := private.admin_require(array['super_admin', 'admin', 'moderator']);
  if p_days is null or p_days < 1 or p_days > 365 then raise exception 'invalid_days' using errcode = '22023'; end if;
  if not exists (select 1 from public.profiles pr where pr.id = p_user) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_user = caller then raise exception 'own_account' using errcode = '42501'; end if;
  if not private.may_act_on(caller, mine, p_user) then raise exception 'not_allowed_on_target' using errcode = '42501'; end if;
  state := private.account_state(p_user);
  if state = 'deactivated' then raise exception 'already_deactivated' using errcode = 'P0001'; end if;
  -- A second suspension replaces the first, so it must not be a way to shorten what someone of higher rank decided.
  if private.restriction_rank(p_user) > private.role_rank(mine) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.admin_roles a where a.user_id = p_user and a.role = 'super_admin') and not private.another_active_super_admin(p_user) then
    raise exception 'last_super_admin' using errcode = 'P0001';
  end if;
  until_at := now() + make_interval(days => p_days);
  insert into public.user_account_status (user_id, status, suspended_until, reason, set_by, set_at)
  values (p_user, 'suspended', until_at, why, caller, now())
  on conflict (user_id) do update set status = 'suspended', suspended_until = excluded.suspended_until, reason = excluded.reason, set_by = excluded.set_by, set_at = excluded.set_at;
  insert into public.user_account_actions (user_id, performed_by, actor_role, action_type, reason, metadata)
  values (p_user, caller, mine, 'suspended', why, jsonb_build_object('days', p_days, 'until', to_char(until_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')));
  perform private.write_audit(caller, mine, 'account.suspended', p_user, jsonb_build_object('days', p_days, 'reason', why));
  return until_at;
end;
$$;

create or replace function public.admin_user_restore(p_user uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mine text := private.admin_require(array['super_admin', 'admin', 'moderator']);
  caller uuid := (select auth.uid());
  why text := private.clean_text(p_reason, 5, 500);
  current_status text;
begin
  perform private.act_lock();
  mine := private.admin_require(array['super_admin', 'admin', 'moderator']);
  select s.status into current_status from public.user_account_status s where s.user_id = p_user;
  if current_status is null then
    if not exists (select 1 from public.profiles pr where pr.id = p_user) then raise exception 'not_found' using errcode = 'P0002'; end if;
    raise exception 'not_restricted' using errcode = 'P0001';
  end if;
  if p_user = caller then raise exception 'own_account' using errcode = '42501'; end if;
  if not private.may_act_on(caller, mine, p_user) then raise exception 'not_allowed_on_target' using errcode = '42501'; end if;
  -- A suspension that has already ended by itself is nothing to restore.
  if private.account_state(p_user) = 'active' then raise exception 'not_restricted' using errcode = 'P0001'; end if;
  -- Bringing back a deactivated account is for admins and super admins; moderators lift suspensions.
  if current_status = 'deactivated' and mine = 'moderator' then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- Nobody lifts a restriction that someone of a higher rank put on.
  if private.restriction_rank(p_user) > private.role_rank(mine) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.user_account_status s where s.user_id = p_user;
  insert into public.user_account_actions (user_id, performed_by, actor_role, action_type, reason, metadata)
  values (p_user, caller, mine, case when current_status = 'deactivated' then 'reactivated' else 'restored' end, why, jsonb_build_object('was', current_status));
  perform private.write_audit(caller, mine, 'account.restored', p_user, jsonb_build_object('was', current_status, 'reason', why));
end;
$$;

create or replace function public.admin_user_deactivate(p_user uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mine text := private.admin_require(array['super_admin', 'admin']);
  caller uuid := (select auth.uid());
  why text := private.clean_text(p_reason, 5, 500);
begin
  perform private.act_lock();
  mine := private.admin_require(array['super_admin', 'admin']);
  if not exists (select 1 from public.profiles pr where pr.id = p_user) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_user = caller then raise exception 'own_account' using errcode = '42501'; end if;
  if not private.may_act_on(caller, mine, p_user) then raise exception 'not_allowed_on_target' using errcode = '42501'; end if;
  if private.account_state(p_user) = 'deactivated' then raise exception 'already_deactivated' using errcode = 'P0001'; end if;
  -- Deactivating replaces a suspension, so it must not be a way around one that someone of higher rank put on.
  if private.restriction_rank(p_user) > private.role_rank(mine) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.admin_roles a where a.user_id = p_user and a.role = 'super_admin') and not private.another_active_super_admin(p_user) then
    raise exception 'last_super_admin' using errcode = 'P0001';
  end if;
  insert into public.user_account_status (user_id, status, suspended_until, reason, set_by, set_at)
  values (p_user, 'deactivated', null, why, caller, now())
  on conflict (user_id) do update set status = 'deactivated', suspended_until = null, reason = excluded.reason, set_by = excluded.set_by, set_at = excluded.set_at;
  insert into public.user_account_actions (user_id, performed_by, actor_role, action_type, reason)
  values (p_user, caller, mine, 'deactivated', why);
  perform private.write_audit(caller, mine, 'account.deactivated', p_user, jsonb_build_object('reason', why));
end;
$$;

-- A warning is a record. Nothing is sent to the person: SONORA has no kind of notification for it.
create or replace function public.admin_user_warn(p_user uuid, p_category text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mine text := private.admin_require(array['super_admin', 'admin', 'moderator']);
  caller uuid := (select auth.uid());
  why text := private.clean_text(p_reason, 5, 500);
begin
  if p_category is null or p_category not in ('spam', 'harassment', 'inappropriate_content', 'copyright', 'impersonation', 'other') then
    raise exception 'invalid_category' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles pr where pr.id = p_user) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if p_user = caller then raise exception 'own_account' using errcode = '42501'; end if;
  if not private.may_act_on(caller, mine, p_user) then raise exception 'not_allowed_on_target' using errcode = '42501'; end if;
  insert into public.user_account_actions (user_id, performed_by, actor_role, action_type, category, reason)
  values (p_user, caller, mine, 'warned', p_category, why);
  perform private.write_audit(caller, mine, 'account.warned', p_user, jsonb_build_object('category', p_category, 'reason', why));
end;
$$;

-- Role changes. p_role null takes the administrator role away (the person becomes a regular member).
create or replace function public.admin_user_set_role(p_user uuid, p_role text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mine text := private.admin_require(array['super_admin', 'admin']);
  caller uuid := (select auth.uid());
  why text := private.clean_text(p_reason, 5, 500);
  before text;
begin
  perform private.act_lock();
  mine := private.admin_require(array['super_admin', 'admin']);
  if p_role is not null and p_role not in ('super_admin', 'admin', 'moderator', 'content_manager', 'support') then
    raise exception 'invalid_role' using errcode = '23514';
  end if;
  if not exists (select 1 from public.profiles pr where pr.id = p_user) then raise exception 'not_found' using errcode = 'P0002'; end if;
  -- Nobody promotes, demotes or removes themselves.
  if p_user = caller then raise exception 'own_account' using errcode = '42501'; end if;
  select a.role into before from public.admin_roles a where a.user_id = p_user;
  if before is not distinct from p_role then raise exception 'no_change' using errcode = 'P0001'; end if;
  if mine = 'admin' then
    -- An admin only ever deals in the three lower roles: giving one, taking one, or moving between them.
    if before in ('super_admin', 'admin') or p_role in ('super_admin', 'admin') then raise exception 'not_allowed_on_target' using errcode = '42501'; end if;
  end if;
  if p_role is not null and private.is_restricted(p_user) then raise exception 'target_restricted' using errcode = 'P0001'; end if;
  if before = 'super_admin' and p_role is distinct from 'super_admin' and not private.another_active_super_admin(p_user) then
    raise exception 'last_super_admin' using errcode = 'P0001';
  end if;
  if p_role is null then
    delete from public.admin_roles a where a.user_id = p_user;
  else
    insert into public.admin_roles (user_id, role) values (p_user, p_role)
    on conflict (user_id) do update set role = excluded.role, updated_at = now();
  end if;
  insert into public.user_account_actions (user_id, performed_by, actor_role, action_type, reason, metadata)
  values (p_user, caller, mine, 'role_changed', why, jsonb_build_object('from', before, 'to', p_role));
  perform private.write_audit(caller, mine, 'admin.role_changed', p_user, jsonb_build_object('from', before, 'to', p_role, 'reason', why));
end;
$$;

-- Stage 01's function now follows the same rules instead of keeping its own, looser ones.
create or replace function public.admin_set_role(p_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.admin_require(array['super_admin']);
  perform public.admin_user_set_role(p_user, p_role, 'Changed with the older role function');
end;
$$;

-- -----------------------------------------------------------------------------
-- Signed-in people may call these; each one checks the role itself.
-- -----------------------------------------------------------------------------
do $grants$
declare
  fn text;
begin
  foreach fn in array array[
    'public.my_account_state()',
    'public.admin_users_list(text, text, text, text, date, date, text, text, integer, integer)',
    'public.admin_users_export(text, text, text, text, date, date, text, text)',
    'public.admin_users_summary()',
    'public.admin_users_insights(text)',
    'public.admin_user_detail(uuid)',
    'public.admin_user_history(uuid, integer)',
    'public.admin_user_notes(uuid)',
    'public.admin_user_note_add(uuid, text)',
    'public.admin_user_note_update(uuid, text)',
    'public.admin_user_note_delete(uuid)',
    'public.admin_user_suspend(uuid, text, integer)',
    'public.admin_user_restore(uuid, text)',
    'public.admin_user_deactivate(uuid, text)',
    'public.admin_user_warn(uuid, text, text)',
    'public.admin_user_set_role(uuid, text, text)',
    'public.admin_set_role(uuid, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end
$grants$;
