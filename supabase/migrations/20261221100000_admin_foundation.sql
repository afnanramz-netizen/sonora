-- =============================================================================
-- Migration 24: SONORA Control Room, the foundation
--
--   admin_roles       who is an administrator, and of what kind (one role each)
--   admin_audit_log   what administrators did, and when
--   admin_* functions the only way the web app reads anything for the Control
--                     Room: each one checks the caller's role in the database
--
-- Nothing here makes anyone an administrator. The first one is made by hand in
-- the SQL Editor (docs/ADMIN_ROLES_AND_PERMISSIONS.md, "The first administrator"),
-- which is the only way in: no browser can write to admin_roles.
--
-- It changes no existing table, function or policy. Safe to run twice.
-- Run it in the Supabase SQL Editor, after migration 23.
-- To undo: supabase/rollbacks/20261221100000_admin_foundation.down.sql
-- =============================================================================

create schema if not exists private;

-- -----------------------------------------------------------------------------
-- Who is an administrator
-- -----------------------------------------------------------------------------
create table if not exists public.admin_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users (id) on delete cascade,
  role text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admin_roles_role_valid check (role in ('super_admin', 'admin', 'moderator', 'content_manager', 'support'))
);

alter table public.admin_roles enable row level security;
revoke all on public.admin_roles from anon, authenticated;
-- A signed-in person may read their own row, if they have one. Nobody may write from a browser.
grant select on public.admin_roles to authenticated;

drop policy if exists admin_roles_select_own on public.admin_roles;
create policy admin_roles_select_own
  on public.admin_roles for select
  to authenticated
  using (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- What administrators did
-- -----------------------------------------------------------------------------
create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete set null,
  actor_role text,
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint admin_audit_action_format check (action ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$' and char_length(action) <= 64),
  constraint admin_audit_target_valid check (
    (target_type is null or char_length(target_type) <= 40) and (target_id is null or char_length(target_id) <= 80)
  ),
  constraint admin_audit_details_valid check (jsonb_typeof(details) = 'object' and octet_length(details::text) <= 4000)
);

create index if not exists admin_audit_log_recent_idx on public.admin_audit_log (created_at desc);
create index if not exists admin_audit_log_actor_idx on public.admin_audit_log (actor_id, created_at desc);

-- No rights and no policy at all: written and read only through the functions below.
alter table public.admin_audit_log enable row level security;
revoke all on public.admin_audit_log from anon, authenticated;

-- -----------------------------------------------------------------------------
-- The check every admin function starts with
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
  if mine is null or not (mine = any (p_roles)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return mine;
end;
$$;
revoke all on function private.admin_require(text[]) from public, anon, authenticated;

-- The caller's own role, or null. Used to decide what to show and where to send people.
create or replace function public.admin_my_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$ select a.role from public.admin_roles a where a.user_id = (select auth.uid()) $$;

-- -----------------------------------------------------------------------------
-- Giving and taking roles: super administrators only, never your own
-- -----------------------------------------------------------------------------
create or replace function public.admin_set_role(p_user uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mine text := private.admin_require(array['super_admin']);
  caller uuid := (select auth.uid());
  before text;
begin
  if p_user is null or p_user = caller then
    raise exception 'own_role' using errcode = '42501';
  end if;
  select a.role into before from public.admin_roles a where a.user_id = p_user;
  if p_role is null then
    delete from public.admin_roles a where a.user_id = p_user;
  else
    insert into public.admin_roles (user_id, role) values (p_user, p_role)
    on conflict (user_id) do update set role = excluded.role, updated_at = now();
  end if;
  insert into public.admin_audit_log (actor_id, actor_role, action, target_type, target_id, details)
  values (caller, mine, 'admin.role_changed', 'user', p_user::text, jsonb_build_object('from', before, 'to', p_role));
end;
$$;

-- -----------------------------------------------------------------------------
-- The audit log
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
  -- A log must never become a place where secrets collect.
  if coalesce(p_details, '{}'::jsonb)::text ~* '"[^"]*(password|passwd|token|secret|cookie|authorization|api_?key|service_role)[^"]*"\s*:' then
    raise exception 'secret_in_audit' using errcode = '22023';
  end if;
  insert into public.admin_audit_log (actor_id, actor_role, action, target_type, target_id, details)
  values ((select auth.uid()), mine, p_action, p_target_type, p_target_id, coalesce(p_details, '{}'::jsonb));
end;
$$;

create or replace function public.admin_audit_recent(p_limit integer default 50)
returns table (id bigint, actor_id uuid, actor_role text, action text, target_type text, target_id text, details jsonb, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.admin_require(array['super_admin', 'admin']);
  return query
    select l.id, l.actor_id, l.actor_role, l.action, l.target_type, l.target_id, l.details, l.created_at
      from public.admin_audit_log l
     order by l.created_at desc, l.id desc
     limit least(greatest(coalesce(p_limit, 50), 1), 200);
end;
$$;

-- -----------------------------------------------------------------------------
-- The dashboard. "Live" means somebody is there now: listening with their player
-- following the room, talking, or sharing a screen.
-- -----------------------------------------------------------------------------
create or replace function private.admin_live_now()
returns table (room_id uuid, listening integer, in_voice integer, sharing boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, l.n, v.n, s.yes
    from public.rooms r
   cross join lateral (
     select count(distinct x.user_id)::integer as n from public.listening_sessions x
      where x.room_id = r.id and x.last_beat_at > now() - interval '90 seconds'
   ) l
   cross join lateral (
     select count(*)::integer as n from public.voice_sessions y
      where y.room_id = r.id and y.last_seen_at > now() - interval '45 seconds'
   ) v
   cross join lateral (
     select exists (
       select 1 from public.screen_shares z where z.room_id = r.id and z.last_seen_at > now() - interval '45 seconds'
     ) as yes
   ) s
   where r.status = 'open' and (l.n > 0 or v.n > 0 or s.yes)
$$;
revoke all on function private.admin_live_now() from public, anon, authenticated;

create or replace function public.admin_dashboard_metrics()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  pending bigint;
  more bigint;
  sources text[] := array['rooms'];
begin
  perform private.admin_require(array['super_admin', 'admin', 'moderator', 'content_manager', 'support']);

  select count(*) into pending from public.room_reports r where r.status = 'open';
  -- Reports about people and messages arrive with migration 21; counted once it is there.
  if to_regclass('public.user_reports') is not null then
    execute 'select count(*) from public.user_reports where status = ''open''' into more;
    pending := pending + more;
    sources := array_append(sources, 'people');
  end if;
  if to_regclass('public.message_reports') is not null then
    execute 'select count(*) from public.message_reports where status = ''open''' into more;
    pending := pending + more;
    sources := array_append(sources, 'messages');
  end if;

  return jsonb_build_object(
    'total_users', (select count(*) from public.profiles),
    'active_users_30d', (select count(*) from public.user_presence p where p.last_seen_at > now() - interval '30 days'),
    'online_now', (select count(*) from public.user_presence p where p.last_seen_at > now() - interval '3 minutes'),
    'live_rooms', (select count(*) from private.admin_live_now()),
    'music_plays', (select coalesce(sum(d.sessions), 0) from public.listening_days d),
    'playlists', (select count(*) from public.playlists),
    'pending_reports', pending,
    'report_sources', to_jsonb(sources)
  );
end;
$$;

create or replace function public.admin_platform_activity(p_days integer default 14)
returns table (day date, new_users bigint, listeners bigint, listens bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  span integer := least(greatest(coalesce(p_days, 14), 1), 90);
begin
  perform private.admin_require(array['super_admin', 'admin', 'moderator', 'content_manager', 'support']);
  return query
    select g.d::date,
           (select count(*) from public.profiles p where (p.created_at at time zone 'UTC')::date = g.d::date),
           (select count(distinct l.user_id) from public.listening_days l where l.day = g.d::date and l.seconds > 0),
           (select coalesce(sum(l.sessions), 0)::bigint from public.listening_days l where l.day = g.d::date)
      from generate_series((now() at time zone 'UTC')::date - (span - 1), (now() at time zone 'UTC')::date, interval '1 day') as g(d)
     order by 1;
end;
$$;

-- A private room's name is its members' business: it is not sent.
create or replace function public.admin_live_rooms(p_limit integer default 8)
returns table (room_id uuid, name text, is_private boolean, source text, listening integer, in_voice integer, sharing boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.admin_require(array['super_admin', 'admin', 'moderator', 'support']);
  return query
    select r.id, case when r.is_private then null else r.name end, r.is_private, r.music_source, n.listening, n.in_voice, n.sharing
      from private.admin_live_now() n
      join public.rooms r on r.id = n.room_id
     order by n.listening + n.in_voice desc, r.created_at desc
     limit least(greatest(coalesce(p_limit, 8), 1), 50);
end;
$$;

create or replace function public.admin_recent_registrations(p_limit integer default 8)
returns table (user_id uuid, username text, display_name text, avatar_path text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.admin_require(array['super_admin', 'admin', 'support']);
  return query
    select p.id, p.username, p.display_name, p.avatar_path, p.created_at
      from public.profiles p
     order by p.created_at desc, p.id
     limit least(greatest(coalesce(p_limit, 8), 1), 50);
end;
$$;

-- Totals only: which tracks were listened to, never by whom.
create or replace function public.admin_popular_tracks(p_days integer default 30, p_limit integer default 8)
returns table (provider text, track_id text, seconds bigint, listeners bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.admin_require(array['super_admin', 'admin', 'content_manager']);
  return query
    select t.provider, t.track_id, sum(t.seconds)::bigint, count(distinct t.user_id)
      from public.listening_tracks t
     where t.day > (now() at time zone 'UTC')::date - least(greatest(coalesce(p_days, 30), 1), 365)
     group by t.provider, t.track_id
     order by 3 desc, 4 desc, t.track_id
     limit least(greatest(coalesce(p_limit, 8), 1), 50);
end;
$$;

-- Counts and the newest room reports. Who reported is not sent.
create or replace function public.admin_moderation_overview(p_limit integer default 5)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  people bigint;
  messages bigint;
begin
  perform private.admin_require(array['super_admin', 'admin', 'moderator']);
  if to_regclass('public.user_reports') is not null then
    execute 'select count(*) from public.user_reports where status = ''open''' into people;
  end if;
  if to_regclass('public.message_reports') is not null then
    execute 'select count(*) from public.message_reports where status = ''open''' into messages;
  end if;
  return jsonb_build_object(
    'open_rooms', (select count(*) from public.room_reports r where r.status = 'open'),
    'open_people', people,
    'open_messages', messages,
    'latest', coalesce((
      select jsonb_agg(x order by x.created_at desc)
        from (
          select r.reason, r.status, r.created_at, case when m.is_private then null else m.name end as room_name
            from public.room_reports r
            join public.rooms m on m.id = r.room_id
           order by r.created_at desc
           limit least(greatest(coalesce(p_limit, 5), 1), 20)
        ) x
    ), '[]'::jsonb)
  );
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
    'public.admin_my_role()',
    'public.admin_set_role(uuid, text)',
    'public.admin_log_action(text, text, text, jsonb)',
    'public.admin_audit_recent(integer)',
    'public.admin_dashboard_metrics()',
    'public.admin_platform_activity(integer)',
    'public.admin_live_rooms(integer)',
    'public.admin_recent_registrations(integer)',
    'public.admin_popular_tracks(integer, integer)',
    'public.admin_moderation_overview(integer)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end
$grants$;
