-- =============================================================================
-- SONORA migration 10: screen sharing (who is presenting, signaling, channels)
-- =============================================================================
-- Builds on migration 2 (rooms, members, is_room_member, room_role), migration 7
-- (room_is_open) and the realtime.send pattern of migrations 8 and 9. It adds,
-- and changes nothing that already works:
--
--   * screen_shares                who is presenting in which room (at most ONE
--                                  row per room), written only by functions
--   * screen_signal_budget         a per-person signal counter, unreadable by
--                                  browsers
--   * start_screen_share / stop_screen_share / screen_share_heartbeat /
--     get_screen_share / end_screen_share
--                                  the share lifecycle (end_screen_share lets a
--                                  host or moderator end someone else's share)
--   * send_screen_signal()         watch requests, offers, answers and ICE
--                                  candidates between the presenter and ONE
--                                  viewer; the database stamps WHO sent it
--   * realtime policies            a member may receive their room's share
--                                  announcements and ONLY the signals addressed
--                                  to themselves
--
-- Why a function stamps the sender: on a live channel a browser can type any
-- name it likes. Nothing in screen sharing may trust an id a browser supplied, so
-- signals go through send_screen_signal(), which reads auth.uid() itself, checks
-- that both people are members of the same open room and that exactly one of them
-- is the current presenter, checks the direction of the message, limits size and
-- rate, and only then sends with realtime.send().
--
-- A share that stops sending a heartbeat (closed laptop, dead connection) is
-- removed after 20 seconds by whoever next looks. A person who leaves or is
-- removed from the room, and a room that closes, lose their share at once.
--
-- Safe to run on the live database: it only adds. Run it ONCE. The app does not
-- need it for anything except screen sharing: until it runs, only the Screen card
-- says "Screen sharing is not available yet"; the room page itself keeps working.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Who is presenting
-- -----------------------------------------------------------------------------
create table if not exists public.screen_shares (
  -- One presenter per room: the room IS the key.
  room_id uuid primary key references public.rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- One per browser tab that started the share. A second tab of the same person
  -- replaces the first (the first finds out when its heartbeat is refused).
  session_id uuid not null,
  -- What is being shared, as the presenter's browser reported it. Only a label:
  -- nothing depends on it.
  surface text not null default 'unknown',
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  constraint screen_shares_surface_valid check (surface in ('monitor', 'window', 'browser', 'unknown'))
);

create index if not exists screen_shares_user_idx on public.screen_shares (user_id);

alter table public.screen_shares enable row level security;

-- Members of a room may SEE who is presenting there (and nothing more: when the
-- row was last refreshed stays private). Nobody can write the table from a
-- browser; every change goes through the functions below.
revoke all on public.screen_shares from anon, authenticated;
grant select (room_id, user_id, session_id, surface, started_at)
  on public.screen_shares to authenticated;

drop policy if exists screen_shares_select_members on public.screen_shares;
create policy screen_shares_select_members
  on public.screen_shares for select
  to authenticated
  using (public.is_room_member(room_id, (select auth.uid())));

-- A signal budget per person and room. A viewer is not a row in screen_shares,
-- and one person's flood must never use up somebody else's allowance, so each
-- sender has their own. No policies and no grants: only the functions touch it.
create table if not exists public.screen_signal_budget (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  window_start timestamptz not null default now(),
  used integer not null default 0,
  primary key (room_id, user_id)
);

alter table public.screen_signal_budget enable row level security;
revoke all on public.screen_signal_budget from anon, authenticated;


-- -----------------------------------------------------------------------------
-- 2. Helpers (internal: browsers cannot call them)
-- -----------------------------------------------------------------------------
-- Tell everyone in the room that who is presenting changed. They re-read it. A
-- failure to announce must never undo the change itself.
create or replace function public.notify_screen_changed(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform realtime.send(
      jsonb_build_object('kind', 'changed'),
      'changed',
      'screen:' || p_room_id::text,
      true
    );
  exception when others then
    null;
  end;
end;
$$;

-- Remove a share that stopped sending heartbeats. Returns whether it went.
create or replace function public.screen_prune(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.screen_shares
   where room_id = p_room_id
     and last_seen_at < now() - interval '20 seconds';
  get diagnostics removed = row_count;
  return removed > 0;
end;
$$;

revoke all on function public.notify_screen_changed(uuid) from public, anon, authenticated;
revoke all on function public.screen_prune(uuid) from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 3. The share lifecycle
-- -----------------------------------------------------------------------------
-- Start presenting (or take over from this person's other tab). Refused while
-- someone else is presenting.
create or replace function public.start_screen_share(
  p_room_id uuid,
  p_session_id uuid,
  p_surface text default 'unknown'
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  current_presenter uuid;
  label text := case when p_surface in ('monitor', 'window', 'browser') then p_surface else 'unknown' end;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_session_id is null then
    raise exception 'invalid_session' using errcode = '22023';
  end if;
  if not public.is_room_member(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not public.room_is_open(p_room_id) then
    raise exception 'room_closed' using errcode = '55000';
  end if;

  -- One start at a time per room, so two people cannot both win.
  perform pg_advisory_xact_lock(hashtextextended('sonora-screen:' || p_room_id::text, 0));
  perform public.screen_prune(p_room_id);

  select user_id into current_presenter from public.screen_shares where room_id = p_room_id;
  if current_presenter is not null and current_presenter <> caller then
    raise exception 'someone_is_presenting' using errcode = '55006';
  end if;

  insert into public.screen_shares (room_id, user_id, session_id, surface)
  values (p_room_id, caller, p_session_id, label)
  on conflict (room_id) do update
    set user_id = excluded.user_id,
        session_id = excluded.session_id,
        surface = excluded.surface,
        started_at = now(),
        last_seen_at = now();

  perform public.notify_screen_changed(p_room_id);
end;
$$;

-- Stop presenting. Only the session that is current can end its own share (a
-- stale tab cannot end the new one). Stopping something you are not doing is
-- not an error.
create or replace function public.stop_screen_share(p_room_id uuid, p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  removed integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  delete from public.screen_shares
   where room_id = p_room_id and user_id = caller and session_id = p_session_id;
  get diagnostics removed = row_count;
  if removed > 0 then
    perform public.notify_screen_changed(p_room_id);
  end if;
end;
$$;

-- A host or moderator ends whoever is presenting. True when a share was ended.
create or replace function public.end_screen_share(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  removed integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not public.is_room_member(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if public.room_role(p_room_id, caller) not in ('host', 'co_host') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  delete from public.screen_shares where room_id = p_room_id;
  get diagnostics removed = row_count;
  if removed > 0 then
    perform public.notify_screen_changed(p_room_id);
  end if;
  return removed > 0;
end;
$$;

-- "I am still sharing." True while this session is the current presenter; false
-- when it was replaced (another tab started), ended (a moderator, stale, removed
-- from the room, room closed) or never existed: the caller should stop sharing.
create or replace function public.screen_share_heartbeat(p_room_id uuid, p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  alive integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  update public.screen_shares
     set last_seen_at = now()
   where room_id = p_room_id and user_id = caller and session_id = p_session_id;
  get diagnostics alive = row_count;
  return alive > 0;
end;
$$;

-- Who is presenting right now (members only; a stale share is dropped first).
-- No row means nobody is.
create or replace function public.get_screen_share(p_room_id uuid)
returns table (
  user_id uuid,
  session_id uuid,
  surface text,
  started_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not public.is_room_member(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if public.screen_prune(p_room_id) then
    perform public.notify_screen_changed(p_room_id);
  end if;
  return query
    select s.user_id, s.session_id, s.surface, s.started_at
      from public.screen_shares s
     where s.room_id = p_room_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Signaling
-- -----------------------------------------------------------------------------
-- Sends one message from the caller to ONE other member of the room. Exactly one
-- of the two must be the current presenter:
--   viewer to presenter:  watch, unwatch, answer, candidates, hangup
--   presenter to viewer:  offer, candidates, hangup
-- `candidates` carries an array of at most 25 ICE candidates; every other kind
-- carries an object.
create or replace function public.send_screen_signal(
  p_room_id uuid,
  p_to_user uuid,
  p_kind text,
  p_data jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  presenter uuid;
  presenter_session uuid;
  used_count integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_to_user is null or p_to_user = caller then
    raise exception 'invalid_signal' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('watch', 'unwatch', 'offer', 'answer', 'candidates', 'hangup') then
    raise exception 'invalid_signal' using errcode = '22023';
  end if;
  if p_data is null then
    raise exception 'invalid_signal' using errcode = '22023';
  end if;
  if p_kind = 'candidates' then
    if jsonb_typeof(p_data) <> 'array' or jsonb_array_length(p_data) > 25 then
      raise exception 'invalid_signal' using errcode = '22023';
    end if;
  elsif jsonb_typeof(p_data) <> 'object' then
    raise exception 'invalid_signal' using errcode = '22023';
  end if;
  if octet_length(p_data::text) > 16384 then
    raise exception 'signal_too_large' using errcode = '54000';
  end if;

  if not public.is_room_member(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not public.is_room_member(p_room_id, p_to_user) then
    raise exception 'invalid_signal' using errcode = '22023';
  end if;
  if not public.room_is_open(p_room_id) then
    raise exception 'room_closed' using errcode = '55000';
  end if;

  -- This person's own allowance: 600 signals a minute per room.
  insert into public.screen_signal_budget as b (room_id, user_id, window_start, used)
  values (p_room_id, caller, now(), 1)
  on conflict (room_id, user_id) do update
    set window_start = case when now() - b.window_start > interval '60 seconds' then now() else b.window_start end,
        used = case when now() - b.window_start > interval '60 seconds' then 1 else b.used + 1 end
  returning used into used_count;
  if used_count > 600 then
    raise exception 'too_many_signals' using errcode = '54000';
  end if;

  select user_id, session_id into presenter, presenter_session
    from public.screen_shares
   where room_id = p_room_id
     and last_seen_at >= now() - interval '20 seconds';
  if presenter is null then
    raise exception 'nobody_presenting' using errcode = '55000';
  end if;

  if caller = presenter then
    -- The presenter talks to a viewer: offers, candidates, hang-ups.
    if p_kind not in ('offer', 'candidates', 'hangup') then
      raise exception 'invalid_signal' using errcode = '22023';
    end if;
  else
    -- A viewer talks to the presenter, and only to the presenter.
    if p_to_user <> presenter then
      raise exception 'invalid_signal' using errcode = '22023';
    end if;
    if p_kind not in ('watch', 'unwatch', 'answer', 'candidates', 'hangup') then
      raise exception 'invalid_signal' using errcode = '22023';
    end if;
  end if;

  perform realtime.send(
    jsonb_build_object(
      'from', caller,
      'presenterSession', presenter_session,
      'kind', p_kind,
      'data', p_data
    ),
    'signal',
    'screen-signal:' || p_room_id::text || ':' || p_to_user::text,
    true
  );
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Leaving the room ends the share
-- -----------------------------------------------------------------------------
create or replace function public.end_screen_for_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.screen_shares
   where room_id = old.room_id and user_id = old.user_id;
  get diagnostics removed = row_count;
  delete from public.screen_signal_budget
   where room_id = old.room_id and user_id = old.user_id;
  if removed > 0 then
    perform public.notify_screen_changed(old.room_id);
  end if;
  return old;
end;
$$;

drop trigger if exists room_members_end_screen on public.room_members;
create trigger room_members_end_screen
  after delete on public.room_members
  for each row execute function public.end_screen_for_member();

create or replace function public.end_screen_for_closed_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.screen_shares where room_id = new.id;
  get diagnostics removed = row_count;
  if removed > 0 then
    perform public.notify_screen_changed(new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists rooms_end_screen_on_close on public.rooms;
create trigger rooms_end_screen_on_close
  after update of status on public.rooms
  for each row
  when (new.status = 'closed' and old.status is distinct from new.status)
  execute function public.end_screen_for_closed_room();


-- -----------------------------------------------------------------------------
-- 6. Permissions on the functions
-- -----------------------------------------------------------------------------
revoke all on function public.start_screen_share(uuid, uuid, text) from public, anon;
revoke all on function public.stop_screen_share(uuid, uuid) from public, anon;
revoke all on function public.end_screen_share(uuid) from public, anon;
revoke all on function public.screen_share_heartbeat(uuid, uuid) from public, anon;
revoke all on function public.get_screen_share(uuid) from public, anon;
revoke all on function public.send_screen_signal(uuid, uuid, text, jsonb) from public, anon;
revoke all on function public.end_screen_for_member() from public, anon, authenticated;
revoke all on function public.end_screen_for_closed_room() from public, anon, authenticated;

grant execute on function public.start_screen_share(uuid, uuid, text) to authenticated;
grant execute on function public.stop_screen_share(uuid, uuid) to authenticated;
grant execute on function public.end_screen_share(uuid) to authenticated;
grant execute on function public.screen_share_heartbeat(uuid, uuid) to authenticated;
grant execute on function public.get_screen_share(uuid) to authenticated;
grant execute on function public.send_screen_signal(uuid, uuid, text, jsonb) to authenticated;


-- -----------------------------------------------------------------------------
-- 7. Who may receive what on the live channels
-- -----------------------------------------------------------------------------
-- Topic shapes (all private channels):
--   screen:<room id>                       "who is presenting changed" (members)
--   screen-signal:<room id>:<user id>      signals for ONE person (that person only)
-- Browsers cannot SEND on these channels (there is no insert policy for
-- broadcast messages); only the functions above can, with realtime.send().
create or replace function public.screen_room_from_topic(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic ~ '^screen:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substr(p_topic, 8)::uuid
    else null
  end;
$$;

create or replace function public.screen_signal_room(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic ~ '^screen-signal:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substr(p_topic, 15, 36)::uuid
    else null
  end;
$$;

create or replace function public.screen_signal_user(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic ~ '^screen-signal:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substr(p_topic, 52, 36)::uuid
    else null
  end;
$$;

revoke all on function public.screen_room_from_topic(text) from public, anon;
revoke all on function public.screen_signal_room(text) from public, anon;
revoke all on function public.screen_signal_user(text) from public, anon;
grant execute on function public.screen_room_from_topic(text) to authenticated, service_role;
grant execute on function public.screen_signal_room(text) to authenticated, service_role;
grant execute on function public.screen_signal_user(text) to authenticated, service_role;

do $realtime$
begin
  if to_regclass('realtime.messages') is null then
    raise notice 'realtime.messages not found: screen sharing policies skipped.';
  else
    execute 'drop policy if exists screen_members_receive_changes on realtime.messages';
    execute $policy$
      create policy screen_members_receive_changes
        on realtime.messages for select
        to authenticated
        using (
          realtime.messages.extension = 'broadcast'
          and public.is_room_member(
            public.screen_room_from_topic((select realtime.topic())),
            (select auth.uid())
          )
        )
    $policy$;

    execute 'drop policy if exists screen_user_receives_own_signals on realtime.messages';
    execute $policy$
      create policy screen_user_receives_own_signals
        on realtime.messages for select
        to authenticated
        using (
          realtime.messages.extension = 'broadcast'
          and public.screen_signal_user((select realtime.topic())) = (select auth.uid())
          and public.is_room_member(
            public.screen_signal_room((select realtime.topic())),
            (select auth.uid())
          )
        )
    $policy$;
  end if;
end
$realtime$;
