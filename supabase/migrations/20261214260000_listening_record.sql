-- =============================================================================
-- SONORA migration 14: the listening record and insights (Phase 10B)
-- =============================================================================
-- Until now SONORA kept no trustworthy record of listening (only the last 50
-- songs a browser reported, with no durations). This adds one, with strict
-- counting rules, and the reads behind the Insights page.
--
-- Creates:
--   * user_privacy.time_zone       the person's own time zone (days, streaks and
--                                  "night" are counted in it); null = UTC
--   * public.listening_sessions    one row per listening session (the audit trail)
--   * public.listening_days        seconds per person, day and music source
--   * public.listening_tracks      seconds per person, day and song
--   * public.listening_companions  seconds shared with each other member, per day
--   * functions the app calls: listening_heartbeat, get_my_time_zone,
--     set_my_time_zone, get_listening_summary, get_listening_top_tracks,
--     clear_my_listening_history
--
-- Safe to run more than once. It only adds. Run it AFTER migrations 1 to 13.
-- Nothing earlier than the day it first runs can ever be counted: no past
-- listening is invented.
--
-- THE COUNTING RULES (the whole point of this file)
--   * A page sends a "heartbeat" about every 30 seconds while it is in an open
--     room it belongs to. The browser can only say "I am here, this page is
--     visible, my player is playing". It can never send minutes or a total.
--   * The database credits only the real time since the person's previous
--     heartbeat, at most 45 seconds each, and only when BOTH that heartbeat and
--     this one were "good": page visible, player playing and (YouTube rooms) the
--     room's own saved state says the music is playing. A pause, a hidden page
--     or a missing heartbeat earns nothing. A heartbeat can never earn more than
--     the real time that passed, so spamming them earns nothing extra.
--   * A person has ONE listening session at a time. A second tab or room cannot
--     earn while the first is alive (it is told "replaced"). A gap of more than
--     90 seconds ends a session; the next heartbeat starts a new one.
--   * A session counts as a real one ("qualifying") after 2 minutes of credited
--     time. A day is an "active day" with at least 2 minutes of credited time.
--   * "Shared" time is credited only while at least one other member of the same
--     room also had a good heartbeat in the last minute (blocked people never
--     count). It is the base for group sessions and for companions.
--   * "Night" time is credited time between 00:00 and 05:00 in the person's own
--     time zone.
--   * Two trust levels, always kept apart: YouTube rooms are VERIFIED (the
--     server's own room state says playing); Spotify rooms are REPORTED (each
--     person plays on their own Spotify; only the player says it is playing).
--
-- Same rules as the earlier migrations: RLS on, no browser rights on the new
-- tables, elevated functions with search_path = '', limits in the database.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Time zone
-- -----------------------------------------------------------------------------
alter table public.user_privacy add column if not exists time_zone text;

do $constraints$
begin
  if not exists (select 1 from pg_constraint where conname = 'user_privacy_time_zone_shape') then
    alter table public.user_privacy add constraint user_privacy_time_zone_shape
      check (time_zone is null or time_zone ~ '^[A-Za-z0-9_+./-]{1,64}$');
  end if;
end
$constraints$;

-- True when the database knows this time zone.
create or replace function public.valid_time_zone(p_zone text)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_zone is null or p_zone !~ '^[A-Za-z0-9_+./-]{1,64}$' then
    return false;
  end if;
  perform now() at time zone p_zone;
  return true;
exception when others then
  return false;
end;
$$;

create or replace function public.get_my_time_zone()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  return (select p.time_zone from public.user_privacy p where p.user_id = caller);
end;
$$;

create or replace function public.set_my_time_zone(p_zone text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not public.valid_time_zone(p_zone) then
    raise exception 'invalid_time_zone' using errcode = '22023';
  end if;
  perform public.chat_take('time_zone', 20, 3600);
  insert into public.user_privacy as up (user_id, time_zone, updated_at)
  values (caller, p_zone, now())
  on conflict (user_id) do update set time_zone = excluded.time_zone, updated_at = now();
  return p_zone;
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. Tables
-- -----------------------------------------------------------------------------
create table if not exists public.listening_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- One value per open page (made by the page); lets a second tab be told "replaced".
  client_session_id uuid not null,
  -- The room can be deleted later without erasing anyone's history.
  room_id uuid references public.rooms (id) on delete set null,
  source text not null,
  started_at timestamptz not null default now(),
  last_beat_at timestamptz not null default now(),
  -- Was the last heartbeat "good"? Time between two good heartbeats is credited.
  last_ok boolean not null default false,
  credited_seconds integer not null default 0,
  shared_seconds integer not null default 0,
  night_seconds integer not null default 0,
  -- Set once, when credited_seconds first reaches 2 minutes.
  qualified_at timestamptz,
  constraint listening_sessions_source_valid check (source in ('youtube', 'spotify')),
  constraint listening_sessions_credit_valid check (
    credited_seconds >= 0 and shared_seconds between 0 and credited_seconds and night_seconds between 0 and credited_seconds
  )
);

comment on table public.listening_sessions is
  'One listening session: written only by listening_heartbeat, which credits real elapsed time between good heartbeats.';

create index if not exists listening_sessions_user_recent_idx on public.listening_sessions (user_id, last_beat_at desc);
create index if not exists listening_sessions_room_beat_idx on public.listening_sessions (room_id, last_beat_at desc) where room_id is not null;

create table if not exists public.listening_days (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The calendar day in the person's own time zone at the time it was credited.
  day date not null,
  source text not null,
  seconds integer not null default 0,
  shared_seconds integer not null default 0,
  night_seconds integer not null default 0,
  -- Sessions that reached 2 minutes on this day.
  sessions integer not null default 0,
  primary key (user_id, day, source),
  constraint listening_days_source_valid check (source in ('youtube', 'spotify')),
  constraint listening_days_values_valid check (
    seconds >= 0 and shared_seconds between 0 and seconds and night_seconds between 0 and seconds and sessions >= 0
  )
);

create table if not exists public.listening_tracks (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  provider text not null,
  track_id text not null,
  seconds integer not null default 0,
  primary key (user_id, day, provider, track_id),
  constraint listening_tracks_provider_valid check (provider in ('youtube', 'spotify')),
  constraint listening_tracks_id_format check (
    (provider = 'youtube' and track_id ~ '^[A-Za-z0-9_-]{11}$')
    or (provider = 'spotify' and track_id ~ '^[A-Za-z0-9]{22}$')
  ),
  constraint listening_tracks_seconds_valid check (seconds >= 0)
);

create table if not exists public.listening_companions (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  other_user_id uuid not null references auth.users (id) on delete cascade,
  seconds integer not null default 0,
  primary key (user_id, day, other_user_id),
  constraint listening_companions_not_self check (user_id <> other_user_id),
  constraint listening_companions_seconds_valid check (seconds >= 0)
);

create index if not exists listening_days_user_day_idx on public.listening_days (user_id, day);
create index if not exists listening_tracks_user_day_idx on public.listening_tracks (user_id, day);
create index if not exists listening_companions_user_day_idx on public.listening_companions (user_id, day);
create index if not exists listening_companions_other_idx on public.listening_companions (other_user_id);

-- Nobody reads or writes these from a browser.
do $lock$
declare
  t text;
begin
  foreach t in array array['listening_sessions', 'listening_days', 'listening_tracks', 'listening_companions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end
$lock$;


-- -----------------------------------------------------------------------------
-- 3. The heartbeat: the ONLY way listening is ever recorded
-- -----------------------------------------------------------------------------
-- Returns 'counted' (the page is the person's active session; whether anything
-- was credited depends on the rules above) or 'replaced' (another page or room
-- is the person's active session right now; nothing is credited, and the page
-- may simply keep asking: it takes over once the other one is gone).
create or replace function public.listening_heartbeat(
  p_room_id uuid,
  p_session_id uuid,
  p_playing boolean,
  p_visible boolean,
  p_track text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  room public.rooms%rowtype;
  st public.room_playback_state%rowtype;
  sess public.listening_sessions%rowtype;
  now_ts timestamptz := now();
  zone text;
  local_ts timestamp;
  good boolean := false;
  track text := null;
  elapsed integer;
  delta integer := 0;
  shared_delta integer := 0;
  night_delta integer := 0;
  others uuid[] := '{}';
  qualifies boolean := false;
  active_day date;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_room_id is null or p_session_id is null then
    raise exception 'not_member' using errcode = '42501';
  end if;

  select r.* into room from public.rooms r where r.id = p_room_id;
  if not found or not public.is_room_member(p_room_id, caller) then
    raise exception 'not_member' using errcode = '42501';
  end if;
  if room.status <> 'open' then
    raise exception 'room_closed' using errcode = '55000';
  end if;
  perform public.chat_take('listening', 8, 60);

  -- Rooms whose source cannot play anything record nothing.
  if room.music_source not in ('youtube', 'spotify') then
    return 'counted';
  end if;

  -- What makes a heartbeat "good", by source.
  if room.music_source = 'youtube' then
    select s.* into st from public.room_playback_state s where s.room_id = p_room_id;
    good := coalesce(p_playing, false) and coalesce(p_visible, false)
            and found and st.status = 'playing' and st.provider_item_id is not null;
    if good then track := st.provider_item_id; end if;
  else
    good := coalesce(p_playing, false) and coalesce(p_visible, false);
    -- A claimed song only counts if it really is in this room's queue.
    if good and p_track is not null and p_track ~ '^[A-Za-z0-9]{22}$'
       and exists (select 1 from public.room_queue_items q
                    where q.room_id = p_room_id and q.provider = 'spotify' and q.provider_item_id = p_track) then
      track := p_track;
    end if;
  end if;

  -- One person's heartbeats are handled one at a time.
  perform pg_advisory_xact_lock(hashtextextended('sonora-listening:' || caller::text, 0));

  select s.* into sess
  from public.listening_sessions s
  where s.user_id = caller
  order by s.last_beat_at desc
  limit 1;

  if found and now_ts - sess.last_beat_at <= interval '90 seconds' then
    -- A live session exists. It must be this page, in this room.
    if sess.client_session_id <> p_session_id or sess.room_id is distinct from p_room_id then
      return 'replaced';
    end if;

    elapsed := floor(extract(epoch from (now_ts - sess.last_beat_at)))::integer;
    if sess.last_ok and good and elapsed > 0 then
      delta := least(elapsed, 45);
    end if;

    if delta > 0 then
      zone := coalesce((select p.time_zone from public.user_privacy p where p.user_id = caller), 'UTC');
      local_ts := now_ts at time zone zone;
      active_day := local_ts::date;
      if extract(hour from local_ts) < 5 then
        night_delta := delta;
      end if;

      -- Other members who also have a good heartbeat in this room right now.
      others := array(
        select o.user_id
        from public.listening_sessions o
        where o.room_id = p_room_id
          and o.user_id <> caller
          and o.last_ok
          and o.last_beat_at > now_ts - interval '60 seconds'
          and not public.is_blocked_between(caller, o.user_id)
        order by o.last_beat_at desc, o.user_id
        limit 10
      );
      if coalesce(array_length(others, 1), 0) >= 1 then
        shared_delta := delta;
      end if;

      qualifies := sess.qualified_at is null and sess.credited_seconds + delta >= 120;

      update public.listening_sessions
         set credited_seconds = credited_seconds + delta,
             shared_seconds = shared_seconds + shared_delta,
             night_seconds = night_seconds + night_delta,
             qualified_at = case when qualifies then now_ts else qualified_at end
       where id = sess.id;

      insert into public.listening_days as d (user_id, day, source, seconds, shared_seconds, night_seconds, sessions)
      values (caller, active_day, room.music_source, delta, shared_delta, night_delta, case when qualifies then 1 else 0 end)
      on conflict (user_id, day, source) do update
        set seconds = d.seconds + excluded.seconds,
            shared_seconds = d.shared_seconds + excluded.shared_seconds,
            night_seconds = d.night_seconds + excluded.night_seconds,
            sessions = d.sessions + excluded.sessions;

      if track is not null then
        insert into public.listening_tracks as t (user_id, day, provider, track_id, seconds)
        values (caller, active_day, room.music_source, track, delta)
        on conflict (user_id, day, provider, track_id) do update set seconds = t.seconds + excluded.seconds;
      end if;

      if shared_delta > 0 then
        insert into public.listening_companions as c (user_id, day, other_user_id, seconds)
        select caller, active_day, o.uid, delta from unnest(others) as o(uid)
        on conflict (user_id, day, other_user_id) do update set seconds = c.seconds + excluded.seconds;
      end if;
    end if;

    update public.listening_sessions set last_beat_at = now_ts, last_ok = good where id = sess.id;
  else
    -- No live session: this heartbeat starts one. Nothing is credited yet.
    insert into public.listening_sessions (user_id, client_session_id, room_id, source, started_at, last_beat_at, last_ok)
    values (caller, p_session_id, p_room_id, room.music_source, now_ts, now_ts, good);
  end if;

  return 'counted';
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Reading your own record
-- -----------------------------------------------------------------------------
-- Everything between two dates (inclusive, at most 366 days), your own data only.
create or replace function public.get_listening_summary(p_from date, p_to date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  zone text;
  today date;
  prev_to date;
  prev_from date;
  totals jsonb;
  previous jsonb;
  days jsonb;
  top_tracks jsonb;
  companions jsonb;
  longest integer := 0;
  current_run integer := 0;
  first_day date;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;
  perform public.chat_take('insights_read', 60, 60);

  zone := coalesce((select p.time_zone from public.user_privacy p where p.user_id = caller), 'UTC');
  today := (now() at time zone zone)::date;
  prev_to := p_from - 1;
  prev_from := prev_to - (p_to - p_from);

  select jsonb_build_object(
           'seconds', coalesce(sum(d.seconds), 0),
           'verified_seconds', coalesce(sum(d.seconds) filter (where d.source = 'youtube'), 0),
           'reported_seconds', coalesce(sum(d.seconds) filter (where d.source = 'spotify'), 0),
           'shared_seconds', coalesce(sum(d.shared_seconds), 0),
           'night_seconds', coalesce(sum(d.night_seconds), 0),
           'sessions', coalesce(sum(d.sessions), 0),
           'active_days', (
             select count(*) from (
               select x.day from public.listening_days x
               where x.user_id = caller and x.day between p_from and p_to
               group by x.day having sum(x.seconds) >= 120
             ) a
           )
         )
    into totals
  from public.listening_days d
  where d.user_id = caller and d.day between p_from and p_to;

  select jsonb_build_object(
           'from', prev_from,
           'to', prev_to,
           'seconds', coalesce(sum(d.seconds), 0)
         )
    into previous
  from public.listening_days d
  where d.user_id = caller and d.day between prev_from and prev_to;

  select coalesce(jsonb_agg(jsonb_build_object('day', g.day, 'seconds', coalesce(s.sec, 0)) order by g.day), '[]'::jsonb)
    into days
  from (select generate_series(p_from, p_to, interval '1 day')::date as day) g
  left join (
    select x.day, sum(x.seconds) as sec
    from public.listening_days x
    where x.user_id = caller and x.day between p_from and p_to
    group by x.day
  ) s on s.day = g.day;

  select coalesce(jsonb_agg(jsonb_build_object('provider', t.provider, 'id', t.track_id, 'seconds', t.seconds) order by t.seconds desc, t.track_id), '[]'::jsonb)
    into top_tracks
  from (
    select x.provider, x.track_id, sum(x.seconds)::integer as seconds
    from public.listening_tracks x
    where x.user_id = caller and x.day between p_from and p_to
    group by x.provider, x.track_id
    order by sum(x.seconds) desc, x.track_id
    limit 10
  ) t;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_path', p.avatar_path, 'seconds', c.seconds)
           order by c.seconds desc, p.id), '[]'::jsonb)
    into companions
  from (
    select x.other_user_id, sum(x.seconds)::integer as seconds
    from public.listening_companions x
    where x.user_id = caller and x.day between p_from and p_to
      and not public.is_blocked_between(caller, x.other_user_id)
    group by x.other_user_id
    having sum(x.seconds) >= 60
    order by sum(x.seconds) desc, x.other_user_id
    limit 5
  ) c
  join public.profiles p on p.id = c.other_user_id;

  -- Streaks over the whole history: a day counts with at least 2 minutes.
  with active as (
    select x.day from public.listening_days x
    where x.user_id = caller
    group by x.day having sum(x.seconds) >= 120
  ),
  numbered as (
    select a.day, a.day - (row_number() over (order by a.day))::integer as grp from active a
  ),
  runs as (
    select n.grp, count(*)::integer as len, max(n.day) as last_day from numbered n group by n.grp
  )
  select coalesce(max(r.len), 0),
         coalesce(max(r.len) filter (where r.last_day >= today - 1), 0)
    into longest, current_run
  from runs r;

  select min(x.day) into first_day from public.listening_days x where x.user_id = caller;

  return jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'time_zone', zone,
    'today', today,
    'first_day', first_day,
    'totals', totals,
    'previous', previous,
    'days', days,
    'streak', jsonb_build_object('current', current_run, 'longest', longest),
    'top_tracks', top_tracks,
    'companions', companions
  );
end;
$$;

-- Your most-listened Spotify songs in a range, for the genre chart (the server
-- looks the songs up with your own Spotify connection; nothing is stored).
create or replace function public.get_listening_top_tracks(p_from date, p_to date, p_limit integer default 40)
returns table (provider text, track_id text, seconds integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 365 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;
  return query
    select t.provider, t.track_id, sum(t.seconds)::integer
    from public.listening_tracks t
    where t.user_id = caller and t.provider = 'spotify' and t.day between p_from and p_to
    group by t.provider, t.track_id
    order by sum(t.seconds) desc, t.track_id
    limit greatest(1, least(coalesce(p_limit, 40), 50));
end;
$$;

-- Erases your own listening record: sessions, days, songs and companions.
create or replace function public.clear_my_listening_history()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  perform public.chat_take('clear_history', 5, 3600);
  delete from public.listening_sessions where user_id = caller;
  delete from public.listening_days where user_id = caller;
  delete from public.listening_tracks where user_id = caller;
  delete from public.listening_companions where user_id = caller;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Who may call what
-- -----------------------------------------------------------------------------
revoke all on function public.valid_time_zone(text) from public, anon, authenticated;
revoke all on function public.get_my_time_zone() from public, anon, authenticated;
revoke all on function public.set_my_time_zone(text) from public, anon, authenticated;
revoke all on function public.listening_heartbeat(uuid, uuid, boolean, boolean, text) from public, anon, authenticated;
revoke all on function public.get_listening_summary(date, date) from public, anon, authenticated;
revoke all on function public.get_listening_top_tracks(date, date, integer) from public, anon, authenticated;
revoke all on function public.clear_my_listening_history() from public, anon, authenticated;

grant execute on function public.valid_time_zone(text) to service_role;
grant execute on function public.get_my_time_zone() to authenticated;
grant execute on function public.set_my_time_zone(text) to authenticated;
grant execute on function public.listening_heartbeat(uuid, uuid, boolean, boolean, text) to authenticated;
grant execute on function public.get_listening_summary(date, date) to authenticated;
grant execute on function public.get_listening_top_tracks(date, date, integer) to authenticated;
grant execute on function public.clear_my_listening_history() to authenticated;
