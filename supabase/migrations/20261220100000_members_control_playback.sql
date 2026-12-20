-- =============================================================================
-- Migration 23: everyone in a room may change the song
--
-- Until now only the host and moderators could press play, pause, next or
-- "Play for everyone" (adding songs was already open to every member). This lets
-- every member of an open room do it. It changes nothing else: who may remove
-- someone else's song, reorder the queue, manage people, or edit the room stays
-- as it was. Only YouTube rooms have shared playback, and they are private, so
-- this reaches only people who were let into the room.
--
-- The app keeps the old rule until this has been run: it asks
-- public.members_can_control_playback(), which exists only afterwards.
--
-- Safe to run twice. Run it in the Supabase SQL Editor, after migration 22.
-- To undo: supabase/rollbacks/20261220100000_members_control_playback.down.sql
-- =============================================================================

-- private.is_room_member: since migration 19, rules call the private copies of the permission checks.
drop policy if exists room_playback_state_update_managers on public.room_playback_state;
drop policy if exists room_playback_state_update_members on public.room_playback_state;
create policy room_playback_state_update_members
  on public.room_playback_state for update
  to authenticated
  using (private.is_room_member(room_id, (select auth.uid())) and public.room_is_open(room_id))
  with check (private.is_room_member(room_id, (select auth.uid())) and public.room_is_open(room_id));

create or replace function public.members_can_control_playback()
returns boolean
language sql
immutable
set search_path = ''
as $$ select true $$;

revoke all on function public.members_can_control_playback() from public, anon;
grant execute on function public.members_can_control_playback() to authenticated;
