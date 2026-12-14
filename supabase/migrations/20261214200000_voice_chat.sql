-- =============================================================================
-- SONORA migration 9: voice chat (who is in voice, signaling, private channels)
-- =============================================================================
-- Builds on migration 2 (rooms, members, is_room_member), migration 7
-- (room_is_open, room status) and migration 8 (the realtime.send pattern). It
-- adds, and changes nothing that already works:
--
--   * voice_sessions               who is in voice in which room (one row per
--                                  person per room), written only by functions
--   * join_voice / leave_voice / voice_heartbeat / update_voice_state /
--     list_voice_participants      the session lifecycle
--   * send_voice_signal()          offers, answers and ICE candidates between two
--                                  people in voice; the database stamps WHO sent
--                                  it, so a browser cannot pretend to be someone
--   * realtime policies            a member may receive their room's voice
--                                  announcements and ONLY the signals addressed
--                                  to themselves
--
-- Why a function stamps the sender: on a live channel a browser can type any
-- name it likes (presence keys, message bodies). Nothing in voice may trust an
-- id a browser supplied, so signals go through send_voice_signal(), which reads
-- auth.uid() itself, checks both people are in the room and in voice, limits the
-- size and the rate, and only then sends the message with realtime.send().
--
-- Sessions that stop sending a heartbeat (closed laptop, dead connection) are
-- removed after 45 seconds by whoever next joins, lists or beats. People who
-- leave or are removed from the room, and rooms that close, lose their sessions
-- at once (triggers).
--
-- Safe to run on the live database: it only adds. Run it ONCE. The app does not
-- need it for anything except voice: until it runs, only the voice panel says
-- "Voice chat is not available yet"; the room page itself keeps working.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Who is in voice
-- -----------------------------------------------------------------------------
create table if not exists public.voice_sessions (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- One per browser tab that joined. A second tab of the same person replaces the
  -- first (the first finds out when its heartbeat is refused).
  session_id uuid not null,
  muted boolean not null default false,
  -- Joined without a microphone (denied or missing). Informational only.
  listen_only boolean not null default false,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  -- A simple per-person signal budget (see send_voice_signal).
  signal_window_start timestamptz not null default now(),
  signal_count integer not null default 0,
  primary key (room_id, user_id)
);

create index if not exists voice_sessions_last_seen_idx on public.voice_sessions (room_id, last_seen_at);

alter table public.voice_sessions enable row level security;

-- Members of a room may SEE who is in voice there (and nothing else about a
-- session: the signal counters stay private). Nobody can write the table from a
-- browser; every change goes through the functions below.
revoke all on public.voice_sessions from anon, authenticated;
grant select (room_id, user_id, session_id, muted, listen_only, joined_at)
  on public.voice_sessions to authenticated;

drop policy if exists voice_sessions_select_members on public.voice_sessions;
create policy voice_sessions_select_members
  on public.voice_sessions for select
  to authenticated
  using (public.is_room_member(room_id, (select auth.uid())));


-- -----------------------------------------------------------------------------
-- 2. Helpers (internal: browsers cannot call them)
-- -----------------------------------------------------------------------------
-- Tell everyone in the room's voice channel that the list changed. They re-read
-- it. A failure to announce must never undo the change itself.
create or replace function public.notify_voice_changed(p_room_id uuid)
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
      'voice:' || p_room_id::text,
      true
    );
  exception when others then
    null;
  end;
end;
$$;

-- Remove sessions that stopped sending heartbeats. Returns whether anything went.
create or replace function public.voice_prune(p_room_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.voice_sessions
   where room_id = p_room_id
     and last_seen_at < now() - interval '45 seconds';
  get diagnostics removed = row_count;
  return removed > 0;
end;
$$;

revoke all on function public.notify_voice_changed(uuid) from public, anon, authenticated;
revoke all on function public.voice_prune(uuid) from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- 3. The session lifecycle
-- -----------------------------------------------------------------------------
-- Join (or take over from another tab). At most 8 people in voice per room: a
-- mesh of peer connections stops being sensible beyond that.
create or replace function public.join_voice(
  p_room_id uuid,
  p_session_id uuid,
  p_muted boolean default false,
  p_listen_only boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  others integer;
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

  -- One join at a time per room, so the capacity check cannot be raced.
  perform pg_advisory_xact_lock(hashtextextended('sonora-voice:' || p_room_id::text, 0));
  perform public.voice_prune(p_room_id);

  select count(*) into others
    from public.voice_sessions
   where room_id = p_room_id and user_id <> caller;
  if others >= 8 then
    raise exception 'voice_full' using errcode = '54000';
  end if;

  insert into public.voice_sessions (room_id, user_id, session_id, muted, listen_only)
  values (p_room_id, caller, p_session_id, coalesce(p_muted, false), coalesce(p_listen_only, false))
  on conflict (room_id, user_id) do update
    set session_id = excluded.session_id,
        muted = excluded.muted,
        listen_only = excluded.listen_only,
        joined_at = now(),
        last_seen_at = now(),
        signal_window_start = now(),
        signal_count = 0;

  perform public.notify_voice_changed(p_room_id);
end;
$$;

-- Leave. Only the session that is current can end it (a stale tab cannot kick the
-- new one). Leaving something you are not in is not an error.
create or replace function public.leave_voice(p_room_id uuid, p_session_id uuid)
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
  delete from public.voice_sessions
   where room_id = p_room_id and user_id = caller and session_id = p_session_id;
  get diagnostics removed = row_count;
  if removed > 0 then
    perform public.notify_voice_changed(p_room_id);
  end if;
end;
$$;

-- "I am still here." True while this session is current; false when it was
-- replaced (another tab joined), removed (stale, removed from the room, room
-- closed) or never existed: the caller should leave voice.
create or replace function public.voice_heartbeat(p_room_id uuid, p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  alive integer;
  pruned boolean;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  update public.voice_sessions
     set last_seen_at = now()
   where room_id = p_room_id and user_id = caller and session_id = p_session_id;
  get diagnostics alive = row_count;
  pruned := public.voice_prune(p_room_id);
  if pruned then
    perform public.notify_voice_changed(p_room_id);
  end if;
  return alive > 0;
end;
$$;

-- Microphone muted / listening only. Returns false when the session is not current.
create or replace function public.update_voice_state(
  p_room_id uuid,
  p_session_id uuid,
  p_muted boolean,
  p_listen_only boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  changed integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  update public.voice_sessions
     set muted = coalesce(p_muted, muted),
         listen_only = coalesce(p_listen_only, listen_only),
         last_seen_at = now()
   where room_id = p_room_id and user_id = caller and session_id = p_session_id
     and (muted is distinct from coalesce(p_muted, muted)
          or listen_only is distinct from coalesce(p_listen_only, listen_only));
  get diagnostics changed = row_count;
  if changed > 0 then
    perform public.notify_voice_changed(p_room_id);
  end if;
  return exists (
    select 1 from public.voice_sessions
     where room_id = p_room_id and user_id = caller and session_id = p_session_id
  );
end;
$$;

-- Who is in voice right now (members only; stale sessions are dropped first).
create or replace function public.list_voice_participants(p_room_id uuid)
returns table (
  user_id uuid,
  session_id uuid,
  muted boolean,
  listen_only boolean,
  joined_at timestamptz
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
  if public.voice_prune(p_room_id) then
    perform public.notify_voice_changed(p_room_id);
  end if;
  return query
    select v.user_id, v.session_id, v.muted, v.listen_only, v.joined_at
      from public.voice_sessions v
     where v.room_id = p_room_id
     order by v.joined_at, v.user_id;
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Signaling
-- -----------------------------------------------------------------------------
-- Sends one signaling message from the caller to ONE other person in voice in
-- the same room. kind is 'offer' or 'answer' (data: an object), 'candidates'
-- (data: an array of at most 25 ICE candidates) or 'hangup' (data: an object).
create or replace function public.send_voice_signal(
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
  from_session uuid;
  to_session uuid;
  used integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_to_user is null or p_to_user = caller then
    raise exception 'invalid_signal' using errcode = '22023';
  end if;
  if p_kind is null or p_kind not in ('offer', 'answer', 'candidates', 'hangup') then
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
  if not public.room_is_open(p_room_id) then
    raise exception 'room_closed' using errcode = '55000';
  end if;

  -- The caller must be in voice, and counts against a budget of 600 signals a
  -- minute (a 7-peer join sends a few hundred candidates and offers at most).
  update public.voice_sessions
     set signal_window_start = case when now() - signal_window_start > interval '60 seconds' then now() else signal_window_start end,
         signal_count = case when now() - signal_window_start > interval '60 seconds' then 1 else signal_count + 1 end
   where room_id = p_room_id and user_id = caller
  returning session_id, signal_count into from_session, used;
  if from_session is null then
    raise exception 'not_in_voice' using errcode = '55000';
  end if;
  if used > 600 then
    raise exception 'too_many_signals' using errcode = '54000';
  end if;

  -- The other person must be in voice too (and a member, which a session implies:
  -- removing a member removes their session).
  select session_id into to_session
    from public.voice_sessions
   where room_id = p_room_id and user_id = p_to_user
     and last_seen_at >= now() - interval '45 seconds';
  if to_session is null then
    raise exception 'peer_not_in_voice' using errcode = '55000';
  end if;

  perform realtime.send(
    jsonb_build_object(
      'from', caller,
      'fromSession', from_session,
      'toSession', to_session,
      'kind', p_kind,
      'data', p_data
    ),
    'signal',
    'voice-signal:' || p_room_id::text || ':' || p_to_user::text,
    true
  );
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Leaving the room ends voice
-- -----------------------------------------------------------------------------
create or replace function public.end_voice_for_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.voice_sessions
   where room_id = old.room_id and user_id = old.user_id;
  get diagnostics removed = row_count;
  if removed > 0 then
    perform public.notify_voice_changed(old.room_id);
  end if;
  return old;
end;
$$;

drop trigger if exists room_members_end_voice on public.room_members;
create trigger room_members_end_voice
  after delete on public.room_members
  for each row execute function public.end_voice_for_member();

create or replace function public.end_voice_for_closed_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.voice_sessions where room_id = new.id;
  get diagnostics removed = row_count;
  if removed > 0 then
    perform public.notify_voice_changed(new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists rooms_end_voice_on_close on public.rooms;
create trigger rooms_end_voice_on_close
  after update of status on public.rooms
  for each row
  when (new.status = 'closed' and old.status is distinct from new.status)
  execute function public.end_voice_for_closed_room();


-- -----------------------------------------------------------------------------
-- 6. Permissions on the functions
-- -----------------------------------------------------------------------------
revoke all on function public.join_voice(uuid, uuid, boolean, boolean) from public, anon;
revoke all on function public.leave_voice(uuid, uuid) from public, anon;
revoke all on function public.voice_heartbeat(uuid, uuid) from public, anon;
revoke all on function public.update_voice_state(uuid, uuid, boolean, boolean) from public, anon;
revoke all on function public.list_voice_participants(uuid) from public, anon;
revoke all on function public.send_voice_signal(uuid, uuid, text, jsonb) from public, anon;
revoke all on function public.end_voice_for_member() from public, anon, authenticated;
revoke all on function public.end_voice_for_closed_room() from public, anon, authenticated;

grant execute on function public.join_voice(uuid, uuid, boolean, boolean) to authenticated;
grant execute on function public.leave_voice(uuid, uuid) to authenticated;
grant execute on function public.voice_heartbeat(uuid, uuid) to authenticated;
grant execute on function public.update_voice_state(uuid, uuid, boolean, boolean) to authenticated;
grant execute on function public.list_voice_participants(uuid) to authenticated;
grant execute on function public.send_voice_signal(uuid, uuid, text, jsonb) to authenticated;


-- -----------------------------------------------------------------------------
-- 7. Who may receive what on the live channels
-- -----------------------------------------------------------------------------
-- Topic shapes (all private channels):
--   voice:<room id>                       "the voice list changed" (members)
--   voice-signal:<room id>:<user id>      signals for ONE person (that person only)
-- Browsers cannot SEND on these channels (there is no insert policy for
-- broadcast messages); only the functions above can, with realtime.send().
create or replace function public.voice_room_from_topic(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic ~ '^voice:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substr(p_topic, 7)::uuid
    else null
  end;
$$;

create or replace function public.voice_signal_room(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic ~ '^voice-signal:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substr(p_topic, 14, 36)::uuid
    else null
  end;
$$;

create or replace function public.voice_signal_user(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic ~ '^voice-signal:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substr(p_topic, 51, 36)::uuid
    else null
  end;
$$;

revoke all on function public.voice_room_from_topic(text) from public, anon;
revoke all on function public.voice_signal_room(text) from public, anon;
revoke all on function public.voice_signal_user(text) from public, anon;
grant execute on function public.voice_room_from_topic(text) to authenticated, service_role;
grant execute on function public.voice_signal_room(text) to authenticated, service_role;
grant execute on function public.voice_signal_user(text) to authenticated, service_role;

do $realtime$
begin
  if to_regclass('realtime.messages') is null then
    raise notice 'realtime.messages not found: voice policies skipped.';
  else
    execute 'drop policy if exists voice_members_receive_changes on realtime.messages';
    execute $policy$
      create policy voice_members_receive_changes
        on realtime.messages for select
        to authenticated
        using (
          realtime.messages.extension = 'broadcast'
          and public.is_room_member(
            public.voice_room_from_topic((select realtime.topic())),
            (select auth.uid())
          )
        )
    $policy$;

    execute 'drop policy if exists voice_user_receives_own_signals on realtime.messages';
    execute $policy$
      create policy voice_user_receives_own_signals
        on realtime.messages for select
        to authenticated
        using (
          realtime.messages.extension = 'broadcast'
          and public.voice_signal_user((select realtime.topic())) = (select auth.uid())
          and public.is_room_member(
            public.voice_signal_room((select realtime.topic())),
            (select auth.uid())
          )
        )
    $policy$;
  end if;
end
$realtime$;
