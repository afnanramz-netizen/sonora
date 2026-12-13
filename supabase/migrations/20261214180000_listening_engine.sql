-- =============================================================================
-- SONORA migration 8: the listening engine (queue order, repeat, "song started")
-- =============================================================================
-- Builds on migrations 2 (rooms, queue, playback), 6 (friends) and 7 (rooms and
-- invitations). It adds, and changes nothing that already works:
--
--   * room_queue_items.sort_key        the order of the queue (until now: only the
--                                      time each song was added)
--   * move_room_queue_item()           put one song somewhere else in the queue
--   * shuffle_room_queue()             shuffle the songs that are still to come
--   * room_playback_state.repeat_mode  off, the whole queue, or one song; part of
--                                      the shared state, so everyone sees it
--   * room_events 'track_started'      "Sam started a song" in the activity list
--
-- Who may do what (the app checks the same rules, the database decides):
--   * Reorder and shuffle: the host and moderators, in a room that is open.
--   * Repeat: changed together with the rest of the playback state, so exactly
--     like play, pause and seek (host and moderators, open room, revision check).
--   * Nobody can write sort_key from a browser: there is no update grant on the
--     queue table, and the insert grant lists its columns without it.
--
-- Safe to run on the live database: existing queue rows are numbered in the order
-- they already have; nothing is deleted. Run it ONCE, before publishing the
-- matching app version. Old app code keeps working against the new database (it
-- ignores the new columns and still orders by time added).
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. The order of the queue
-- -----------------------------------------------------------------------------
-- The default is only a fallback: a trigger gives every new row a key after the
-- last one, whatever a client sends.
alter table public.room_queue_items
  add column if not exists sort_key bigint not null default 0;

-- Number the songs that already exist, in the order the queue has today
-- (oldest first), in steps of 1024. Safe to run twice: only rows still at the
-- default are numbered.
update public.room_queue_items q
   set sort_key = o.rn * 1024
  from (
    select id, row_number() over (partition by room_id order by created_at, id) as rn
      from public.room_queue_items
  ) o
 where o.id = q.id
   and q.sort_key = 0;

create index if not exists room_queue_items_order_idx
  on public.room_queue_items (room_id, sort_key, created_at, id);

-- A new song goes to the end. Two songs added at the same instant may get the
-- same key; the queue is then ordered by (key, time added, id), which is a fixed
-- order, so nobody ever sees them swap.
create or replace function public.assign_queue_sort_key()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.sort_key := coalesce(
    (select max(q.sort_key) from public.room_queue_items q where q.room_id = new.room_id),
    0
  ) + 1024;
  return new;
end;
$$;
revoke all on function public.assign_queue_sort_key() from public, anon, authenticated;

drop trigger if exists room_queue_items_sort_key on public.room_queue_items;
create trigger room_queue_items_sort_key
  before insert on public.room_queue_items
  for each row execute function public.assign_queue_sort_key();


-- -----------------------------------------------------------------------------
-- 2. Reordering and shuffling (one at a time per room, so nothing is overwritten)
-- -----------------------------------------------------------------------------
-- One short message tells the room's members the queue changed. It goes to the
-- same private channel as every other room update ("room:<id>", members only).
-- A failure to send must never undo the change; the app also re-reads the room
-- on a timer, so a missed message only delays the update.
create or replace function public.notify_queue_changed(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform realtime.send(
      jsonb_build_object('table', 'room_queue_items', 'kind', 'reordered'),
      'queue_changed',
      'room:' || p_room_id::text,
      true
    );
  exception when others then
    null;
  end;
end;
$$;
revoke all on function public.notify_queue_changed(uuid) from public, anon, authenticated;

-- Writes a whole new order. Only rows whose number changes are touched.
create or replace function public.apply_queue_order(p_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  update public.room_queue_items q
     set sort_key = o.ord * 1024
    from unnest(p_ids) with ordinality as o(id, ord)
   where q.id = o.id
     and q.sort_key is distinct from o.ord * 1024;
$$;
revoke all on function public.apply_queue_order(uuid[]) from public, anon, authenticated;

-- Moves one song. p_after_item_id is the song it should come right after;
-- null puts it first. The whole queue is renumbered while a per-room lock is
-- held, so two people moving songs at once are applied one after the other,
-- each against the order the other left behind.
create or replace function public.move_room_queue_item(
  p_room_id uuid,
  p_item_id uuid,
  p_after_item_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  others uuid[];
  at_index integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not public.is_room_manager(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not public.room_is_open(p_room_id) then
    raise exception 'room_closed' using errcode = '55000';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sonora-queue:' || p_room_id::text, 0));

  if not exists (select 1 from public.room_queue_items q where q.id = p_item_id and q.room_id = p_room_id) then
    raise exception 'item_not_found' using errcode = 'P0002';
  end if;
  if p_after_item_id is not null then
    if p_after_item_id = p_item_id then
      return;
    end if;
    if not exists (select 1 from public.room_queue_items q where q.id = p_after_item_id and q.room_id = p_room_id) then
      raise exception 'item_not_found' using errcode = 'P0002';
    end if;
  end if;

  others := array(
    select q.id from public.room_queue_items q
     where q.room_id = p_room_id and q.id <> p_item_id
     order by q.sort_key, q.created_at, q.id
  );
  at_index := case when p_after_item_id is null then 0 else array_position(others, p_after_item_id) end;

  perform public.apply_queue_order(others[1:at_index] || p_item_id || others[at_index + 1:]);
  perform public.notify_queue_changed(p_room_id);
end;
$$;
revoke all on function public.move_room_queue_item(uuid, uuid, uuid) from public, anon;
grant execute on function public.move_room_queue_item(uuid, uuid, uuid) to authenticated;

-- Shuffles the songs still to come. Whatever has been played, and the song that
-- is loaded now, stay exactly where they are. With nothing loaded the whole queue
-- is shuffled.
create or replace function public.shuffle_room_queue(p_room_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  everything uuid[];
  current_id uuid;
  current_index integer;
  kept uuid[];
  rest uuid[];
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not public.is_room_manager(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not public.room_is_open(p_room_id) then
    raise exception 'room_closed' using errcode = '55000';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sonora-queue:' || p_room_id::text, 0));

  everything := array(
    select q.id from public.room_queue_items q
     where q.room_id = p_room_id
     order by q.sort_key, q.created_at, q.id
  );
  select s.queue_item_id into current_id from public.room_playback_state s where s.room_id = p_room_id;
  current_index := coalesce(array_position(everything, current_id), 0);

  kept := everything[1:current_index];
  rest := everything[current_index + 1:];
  if coalesce(cardinality(rest), 0) < 2 then
    return;
  end if;

  rest := array(select r from unnest(rest) as r order by random());
  perform public.apply_queue_order(kept || rest);
  perform public.notify_queue_changed(p_room_id);
end;
$$;
revoke all on function public.shuffle_room_queue(uuid) from public, anon;
grant execute on function public.shuffle_room_queue(uuid) to authenticated;


-- -----------------------------------------------------------------------------
-- 3. Repeat (part of the shared playback state)
-- -----------------------------------------------------------------------------
alter table public.room_playback_state
  add column if not exists repeat_mode text not null default 'off';

do $repeat$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'room_playback_state_repeat_valid'
  ) then
    alter table public.room_playback_state
      add constraint room_playback_state_repeat_valid check (repeat_mode in ('off', 'all', 'one'));
  end if;
end
$repeat$;

-- Same rule as the other columns: the row is changed only by the host and
-- moderators, through the revision-checked update (guard_playback_update).
grant update (repeat_mode) on public.room_playback_state to authenticated;


-- -----------------------------------------------------------------------------
-- 4. "Started a song" in the activity list
-- -----------------------------------------------------------------------------
-- The detail is only the provider's own song id (11 characters for YouTube);
-- the page looks the title up itself and never stores it.
alter table public.room_events drop constraint if exists room_events_kind_valid;
alter table public.room_events
  add constraint room_events_kind_valid check (
    kind in ('joined', 'left', 'removed', 'role_changed', 'host_transferred', 'settings_updated', 'closed', 'track_started')
  );

create or replace function public.log_track_started()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.queue_item_id is not null
     and new.queue_item_id is distinct from old.queue_item_id
     and new.provider_item_id is not null then
    perform public.log_room_event(new.room_id, 'track_started', new.updated_by, null, new.provider_item_id);
  end if;
  return null;
end;
$$;
revoke all on function public.log_track_started() from public, anon, authenticated;

drop trigger if exists room_playback_state_log_track on public.room_playback_state;
create trigger room_playback_state_log_track
  after update on public.room_playback_state
  for each row execute function public.log_track_started();
