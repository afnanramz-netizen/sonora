-- =============================================================================
-- Migration 25: Control Room, the Overview dashboard (Stage 02)
--
--   admin_overview             the six cards, the charts, the distribution
--   admin_live_rooms_detail    rooms that are live now, with owner and counts
--   admin_recent_activity      the activity feed (newest first, page by page)
--   private.admin_activity_ping + triggers + one Realtime policy
--                              tell an open Control Room that something happened
--
-- It adds functions, triggers and one index (so reading a time window of listening
-- sessions stays quick as they grow): no table is added or changed, and no
-- existing function or policy is replaced. Every function checks the caller's
-- role itself. Needs migration 24. Safe to run twice.
-- To undo: supabase/rollbacks/20261222100000_admin_overview.down.sql
--
-- What is counted, in plain words (all days and hours are UTC):
--   active people   anyone who did something SONORA recorded: listened in a room,
--                   sent a message, made a playlist, made or joined a room, or
--                   liked a song. Merely opening the app leaves no record, so
--                   this undercounts people who only browse.
--   songs played    a member listening to a song on a day (listening_tracks):
--                   the same song twice on one day by the same member counts once.
--                   Recorded per day, so there is no hourly figure.
--   listening       a listening session with at least a second of credit.
-- =============================================================================

create schema if not exists private;

create index if not exists listening_sessions_started_idx on public.listening_sessions (started_at);

-- -----------------------------------------------------------------------------
-- Is the caller any kind of administrator? (A Realtime policy asks this.)
-- -----------------------------------------------------------------------------
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$ select exists (select 1 from public.admin_roles a where a.user_id = (select auth.uid())) $$;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- The time windows: this period, and the one before it of the same length.
-- -----------------------------------------------------------------------------
create or replace function private.admin_window(p_range text)
returns table (since_utc timestamp, prev_since_utc timestamp, bucket text, steps integer)
language plpgsql
stable
set search_path = ''
as $$
declare
  utc_now timestamp := now() at time zone 'UTC';
  days integer;
begin
  if p_range = '24h' then
    return query select date_trunc('hour', utc_now) - interval '23 hours', date_trunc('hour', utc_now) - interval '47 hours', 'hour'::text, 24;
    return;
  end if;
  days := case p_range when '7d' then 7 when '30d' then 30 when '90d' then 90 else null end;
  if days is null then
    raise exception 'invalid_range' using errcode = '22023';
  end if;
  return query select date_trunc('day', utc_now) - ((days - 1) * interval '1 day'), date_trunc('day', utc_now) - ((2 * days - 1) * interval '1 day'), 'day'::text, days;
end;
$$;
revoke all on function private.admin_window(text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Everything a person did that SONORA recorded, with when (see the top)
-- -----------------------------------------------------------------------------
create or replace function private.admin_activity(p_from timestamptz)
returns table (user_id uuid, ts timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.user_id, s.ts from (
    select l.user_id, l.started_at as ts from public.listening_sessions l where l.started_at >= p_from
    union all select m.sender_id, m.created_at from public.messages m where m.created_at >= p_from and m.deleted_at is null
    union all select p.owner_id, p.created_at from public.playlists p where p.created_at >= p_from
    union all select r.host_id, r.created_at from public.rooms r where r.created_at >= p_from
    union all select rm.user_id, rm.joined_at from public.room_members rm where rm.joined_at >= p_from and rm.role <> 'host'
    union all select t.user_id, t.created_at from public.user_liked_tracks t where t.created_at >= p_from
  ) s
  where s.user_id is not null
$$;
revoke all on function private.admin_activity(timestamptz) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- The Overview: cards, charts, distribution. One call, so a refresh is one request.
-- -----------------------------------------------------------------------------
create or replace function public.admin_overview(p_range text default '7d')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  w record;
  utc_now timestamp := now() at time zone 'UTC';
  today timestamp := date_trunc('day', now() at time zone 'UTC');
  since timestamptz;
  prev_since timestamptz;
  started timestamptz;
  step interval;
  users_total bigint;
  reports bigint := 0;
  more bigint;
  report_sources text[] := array['rooms'];
  act_now bigint;
  act_prev bigint;
  series jsonb;
  peaks jsonb;
  tiers jsonb;
  rooms jsonb;
begin
  perform private.admin_require(array['super_admin', 'admin', 'moderator', 'content_manager', 'support']);
  select * into w from private.admin_window(p_range);
  since := w.since_utc at time zone 'UTC';
  prev_since := w.prev_since_utc at time zone 'UTC';
  step := case w.bucket when 'hour' then interval '1 hour' else interval '1 day' end;
  select min(p.created_at) into started from public.profiles p;
  select count(*) into users_total from public.profiles;

  select count(distinct a.user_id) filter (where a.ts >= since), count(distinct a.user_id) filter (where a.ts < since)
    into act_now, act_prev from private.admin_activity(prev_since) a;

  select count(*) into reports from public.room_reports r where r.status = 'open';
  if to_regclass('public.user_reports') is not null then
    execute 'select count(*) from public.user_reports where status = ''open''' into more;
    reports := reports + more;
    report_sources := array_append(report_sources, 'people');
  end if;
  if to_regclass('public.message_reports') is not null then
    execute 'select count(*) from public.message_reports where status = ''open''' into more;
    reports := reports + more;
    report_sources := array_append(report_sources, 'messages');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           't', to_char(g.b, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
           'new_users', coalesce(nu.n, 0),
           'active_users', coalesce(au.n, 0),
           'sessions', coalesce(ls.n, 0),
           'minutes', coalesce(ls.m, 0),
           'songs', case when w.bucket = 'hour' then null else coalesce(sg.n, 0) end,
           'playlists', coalesce(pl.n, 0),
           'rooms', coalesce(rc.n, 0)
         ) order by g.b), '[]'::jsonb)
    into series
    from generate_series(w.since_utc, w.since_utc + ((w.steps - 1) * step), step) as g(b)
    left join (select date_trunc(w.bucket, p.created_at at time zone 'UTC') as b, count(*) as n
                 from public.profiles p where p.created_at >= since group by 1) nu on nu.b = g.b
    left join (select date_trunc(w.bucket, a.ts at time zone 'UTC') as b, count(distinct a.user_id) as n
                 from private.admin_activity(since) a group by 1) au on au.b = g.b
    left join (select date_trunc(w.bucket, s.started_at at time zone 'UTC') as b, count(*) as n, round(sum(s.credited_seconds) / 60.0)::bigint as m
                 from public.listening_sessions s where s.started_at >= since and s.credited_seconds > 0 group by 1) ls on ls.b = g.b
    left join (select t.day::timestamp as b, count(*) as n
                 from public.listening_tracks t where t.day >= w.since_utc::date group by 1) sg on sg.b = g.b
    left join (select date_trunc(w.bucket, p.created_at at time zone 'UTC') as b, count(*) as n
                 from public.playlists p where p.created_at >= since group by 1) pl on pl.b = g.b
    left join (select date_trunc(w.bucket, r.created_at at time zone 'UTC') as b, count(*) as n
                 from public.rooms r where r.created_at >= since group by 1) rc on rc.b = g.b;

  select coalesce(jsonb_agg(jsonb_build_object('hour', h.hour, 'sessions', coalesce(c.n, 0)) order by h.hour), '[]'::jsonb)
    into peaks
    from generate_series(0, 23) as h(hour)
    left join (select extract(hour from s.started_at at time zone 'UTC')::integer as hour, count(*) as n
                 from public.listening_sessions s where s.started_at >= since and s.credited_seconds > 0 group by 1) c on c.hour = h.hour;

  -- How many days each person did something in the last 30 days (see the top for what counts).
  with days as (
    select a.user_id, count(distinct (a.ts at time zone 'UTC')::date) as d
      from private.admin_activity(now() - interval '30 days') a group by 1
  )
  select jsonb_build_object(
           'frequent', count(*) filter (where d >= 10),
           'regular', count(*) filter (where d between 4 and 9),
           'occasional', count(*) filter (where d between 1 and 3),
           'inactive', greatest(users_total - count(*), 0)
         ) into tiers from days;

  select jsonb_build_object(
           'public', count(*) filter (where r.status = 'open' and not r.is_private),
           'private', count(*) filter (where r.status = 'open' and r.is_private),
           'closed', count(*) filter (where r.status = 'closed'),
           'live', (select count(*) from private.admin_live_now())
         ) into rooms from public.rooms r;

  return jsonb_build_object(
    'range', p_range,
    'bucket', w.bucket,
    'generated_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'platform_started', case when started is null then null else to_char(started at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') end,
    -- The one before it is shown only when the platform already existed through all of it.
    'has_previous', started is not null and started <= prev_since,
    'totals', jsonb_build_object(
      'users', users_total,
      'songs', (select count(*) from public.listening_tracks),
      'playlists', (select count(*) from public.playlists),
      'listening_minutes', (select coalesce(round(sum(s.credited_seconds) / 60.0), 0) from public.listening_sessions s)
    ),
    'period', jsonb_build_object(
      'new_users', jsonb_build_object('current', (select count(*) from public.profiles p where p.created_at >= since), 'previous', (select count(*) from public.profiles p where p.created_at >= prev_since and p.created_at < since)),
      'active_users', jsonb_build_object('current', coalesce(act_now, 0), 'previous', coalesce(act_prev, 0)),
      'playlists', jsonb_build_object('current', (select count(*) from public.playlists p where p.created_at >= since), 'previous', (select count(*) from public.playlists p where p.created_at >= prev_since and p.created_at < since)),
      'rooms', jsonb_build_object('current', (select count(*) from public.rooms r where r.created_at >= since), 'previous', (select count(*) from public.rooms r where r.created_at >= prev_since and r.created_at < since)),
      'sessions', jsonb_build_object('current', (select count(*) from public.listening_sessions s where s.started_at >= since and s.credited_seconds > 0), 'previous', (select count(*) from public.listening_sessions s where s.started_at >= prev_since and s.started_at < since and s.credited_seconds > 0)),
      'minutes', jsonb_build_object('current', (select coalesce(round(sum(s.credited_seconds) / 60.0), 0) from public.listening_sessions s where s.started_at >= since and s.credited_seconds > 0), 'previous', (select coalesce(round(sum(s.credited_seconds) / 60.0), 0) from public.listening_sessions s where s.started_at >= prev_since and s.started_at < since and s.credited_seconds > 0)),
      -- Songs are recorded per day: for 24 hours this is today against yesterday.
      'songs', jsonb_build_object(
        'current', (select count(*) from public.listening_tracks t where t.day >= case when w.bucket = 'hour' then today::date else w.since_utc::date end),
        'previous', (select count(*) from public.listening_tracks t where t.day >= case when w.bucket = 'hour' then today::date - 1 else w.prev_since_utc::date end and t.day < case when w.bucket = 'hour' then today::date else w.since_utc::date end),
        'per_day', w.bucket = 'hour'
      )
    ),
    'today', jsonb_build_object(
      'new_users', (select count(*) from public.profiles p where p.created_at >= today at time zone 'UTC'),
      -- Yesterday up to the same time of day, so the two are comparable.
      'new_users_yesterday', (select count(*) from public.profiles p where p.created_at >= (today - interval '1 day') at time zone 'UTC' and p.created_at < now() - interval '1 day')
    ),
    'now', jsonb_build_object(
      'live_rooms', (select count(*) from private.admin_live_now()),
      'online', (select count(*) from public.user_presence u where u.last_seen_at > now() - interval '3 minutes')
    ),
    'series', series,
    'peak_hours', peaks,
    'distribution', jsonb_build_object('rooms', rooms, 'engagement', tiers),
    'attention', jsonb_build_object('pending_reports', reports, 'report_sources', to_jsonb(report_sources))
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Rooms that are live now. A private room's name, owner and music stay hidden.
-- -----------------------------------------------------------------------------
create or replace function public.admin_live_rooms_detail(p_limit integer default 8, p_offset integer default 0)
returns table (
  room_id uuid, name text, owner_name text, is_private boolean, source text, status text, created_at timestamptz,
  members integer, max_members integer, listening integer, in_voice integer, sharing boolean, now_playing text, total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform private.admin_require(array['super_admin', 'admin', 'moderator', 'support']);
  return query
    select r.id,
           case when r.is_private then null else r.name end,
           case when r.is_private then null else (select p.display_name from public.profiles p where p.id = r.host_id) end,
           r.is_private,
           r.music_source,
           r.status,
           r.created_at,
           (select count(*)::integer from public.room_members m where m.room_id = r.id),
           r.max_members,
           n.listening,
           n.in_voice,
           n.sharing,
           case when r.is_private then null
                else (select s.provider_item_id from public.room_playback_state s where s.room_id = r.id and s.status = 'playing') end,
           count(*) over ()
      from private.admin_live_now() n
      join public.rooms r on r.id = n.room_id
     order by n.listening + n.in_voice desc, r.created_at desc, r.id
     limit least(greatest(coalesce(p_limit, 8), 1), 50)
    offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- -----------------------------------------------------------------------------
-- The activity feed. Each kind is shown only to the roles that may see that part
-- of the Control Room; a private room's name and who joined it are never sent.
-- -----------------------------------------------------------------------------
create or replace function public.admin_recent_activity(p_limit integer default 20, p_before timestamptz default null)
returns table (kind text, at timestamptz, actor_name text, actor_username text, entity_type text, entity_id text, entity_label text, is_private boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  mine text := private.admin_require(array['super_admin', 'admin', 'moderator', 'content_manager', 'support']);
  lim integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  upto timestamptz := coalesce(p_before, 'infinity'::timestamptz);
  see_people boolean := mine in ('super_admin', 'admin', 'support');
  see_rooms boolean := mine in ('super_admin', 'admin', 'moderator', 'support');
  see_content boolean := mine in ('super_admin', 'admin', 'content_manager');
begin
  return query
  select f.kind, f.at, f.actor_name, f.actor_username, f.entity_type, f.entity_id, f.entity_label, f.is_private
    from (
      select * from (
        select 'user_registered'::text as kind, p.created_at as at, p.display_name as actor_name, p.username as actor_username,
               'user'::text as entity_type, p.id::text as entity_id, ('@' || p.username)::text as entity_label, false as is_private
          from public.profiles p where see_people and p.created_at < upto order by p.created_at desc limit lim
      ) a
      union all
      select * from (
        select 'room_created', r.created_at,
               case when r.is_private then null else h.display_name end, case when r.is_private then null else h.username end,
               'room', r.id::text, case when r.is_private then null else r.name end, r.is_private
          from public.rooms r left join public.profiles h on h.id = r.host_id
         where see_rooms and r.created_at < upto order by r.created_at desc limit lim
      ) b
      union all
      select * from (
        select 'room_closed', r.closed_at,
               case when r.is_private then null else h.display_name end, case when r.is_private then null else h.username end,
               'room', r.id::text, case when r.is_private then null else r.name end, r.is_private
          from public.rooms r left join public.profiles h on h.id = r.host_id
         where see_rooms and r.closed_at is not null and r.closed_at < upto order by r.closed_at desc limit lim
      ) c
      union all
      select * from (
        select 'room_joined', m.joined_at,
               case when r.is_private then null else u.display_name end, case when r.is_private then null else u.username end,
               'room', r.id::text, case when r.is_private then null else r.name end, r.is_private
          from public.room_members m
          join public.rooms r on r.id = m.room_id
          left join public.profiles u on u.id = m.user_id
         where see_rooms and m.role <> 'host' and m.joined_at < upto order by m.joined_at desc limit lim
      ) d
      union all
      select * from (
        select 'playlist_created', pl.created_at,
               case when pl.visibility = 'public' then o.display_name else null end, case when pl.visibility = 'public' then o.username else null end,
               'playlist', pl.id::text, case when pl.visibility = 'public' then pl.name else null end, pl.visibility <> 'public'
          from public.playlists pl left join public.profiles o on o.id = pl.owner_id
         where see_content and pl.created_at < upto order by pl.created_at desc limit lim
      ) e
      union all
      select * from (
        select 'song_played', ev.created_at, null::text, null::text,
               'room', r.id::text, case when r.is_private then null else r.name end, r.is_private
          from public.room_events ev join public.rooms r on r.id = ev.room_id
         where see_content and ev.kind = 'track_started' and ev.created_at < upto order by ev.created_at desc limit lim
      ) f
    ) f
   order by f.at desc, f.kind, f.entity_id
   limit lim;
end;
$$;

-- -----------------------------------------------------------------------------
-- "Something happened": a tiny private message to an open Control Room, which
-- then reads the feed again. Nothing about what happened is in it.
-- -----------------------------------------------------------------------------
create or replace function private.admin_activity_ping()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- A host joining their own new room, and every kind of room event except a song starting, are not "activity".
  -- (Written as separate steps: PL/pgSQL would read "new.role" even on a table that has no such column.)
  if tg_table_name = 'room_members' then
    if new.role = 'host' then return null; end if;
  elsif tg_table_name = 'room_events' then
    if new.kind <> 'track_started' then return null; end if;
  elsif tg_table_name = 'rooms' and tg_op = 'UPDATE' then
    if new.status is not distinct from old.status then return null; end if;
  end if;
  begin
    perform realtime.send(jsonb_build_object('kind', tg_argv[0]), 'activity', 'admin:activity', true);
  exception when others then
    null; -- A missed ping only delays an update; it must never undo the change that caused it.
  end;
  return null;
end;
$$;
revoke all on function private.admin_activity_ping() from public, anon, authenticated;

drop trigger if exists admin_ping_profiles on public.profiles;
create trigger admin_ping_profiles after insert on public.profiles
  for each row execute function private.admin_activity_ping('user_registered');
drop trigger if exists admin_ping_rooms_new on public.rooms;
create trigger admin_ping_rooms_new after insert on public.rooms
  for each row execute function private.admin_activity_ping('room_created');
drop trigger if exists admin_ping_rooms_closed on public.rooms;
create trigger admin_ping_rooms_closed after update of status on public.rooms
  for each row execute function private.admin_activity_ping('room_status');
drop trigger if exists admin_ping_playlists on public.playlists;
create trigger admin_ping_playlists after insert on public.playlists
  for each row execute function private.admin_activity_ping('playlist_created');
drop trigger if exists admin_ping_members on public.room_members;
create trigger admin_ping_members after insert on public.room_members
  for each row execute function private.admin_activity_ping('room_joined');
drop trigger if exists admin_ping_events on public.room_events;
create trigger admin_ping_events after insert on public.room_events
  for each row execute function private.admin_activity_ping('song_played');

-- Only administrators may listen on the channel; nobody can send on it from a browser.
do $realtime$
begin
  if to_regclass('realtime.messages') is null then
    raise notice 'realtime.messages not found: Realtime policy skipped.';
  else
    execute 'drop policy if exists admin_receive_activity on realtime.messages';
    execute $policy$
      create policy admin_receive_activity
        on realtime.messages for select
        to authenticated
        using (
          realtime.messages.extension = 'broadcast'
          and (select realtime.topic()) = 'admin:activity'
          and private.is_admin()
        )
    $policy$;
  end if;
end
$realtime$;

-- -----------------------------------------------------------------------------
-- Signed-in people may call these; each one checks the role itself.
-- -----------------------------------------------------------------------------
do $grants$
declare
  fn text;
begin
  foreach fn in array array[
    'public.admin_overview(text)',
    'public.admin_live_rooms_detail(integer, integer)',
    'public.admin_recent_activity(integer, timestamptz)'
  ] loop
    execute format('revoke all on function %s from public, anon', fn);
    execute format('grant execute on function %s to authenticated, service_role', fn);
  end loop;
end
$grants$;
