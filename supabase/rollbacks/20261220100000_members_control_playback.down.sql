-- Undoes migration 23: only the host and moderators control playback again.
-- No data is touched.

drop function if exists public.members_can_control_playback();

drop policy if exists room_playback_state_update_members on public.room_playback_state;
drop policy if exists room_playback_state_update_managers on public.room_playback_state;
create policy room_playback_state_update_managers
  on public.room_playback_state for update
  to authenticated
  using (private.is_room_manager(room_id, (select auth.uid())) and public.room_is_open(room_id))
  with check (private.is_room_manager(room_id, (select auth.uid())) and public.room_is_open(room_id));
