-- Undoes migration 25: the Overview's functions, the "something happened" triggers
-- and the Realtime policy are removed. The index added for it is dropped too. No table or data is touched.

do $realtime$
begin
  if to_regclass('realtime.messages') is not null then
    execute 'drop policy if exists admin_receive_activity on realtime.messages';
  end if;
end
$realtime$;

drop trigger if exists admin_ping_events on public.room_events;
drop trigger if exists admin_ping_members on public.room_members;
drop trigger if exists admin_ping_playlists on public.playlists;
drop trigger if exists admin_ping_rooms_closed on public.rooms;
drop trigger if exists admin_ping_rooms_new on public.rooms;
drop trigger if exists admin_ping_profiles on public.profiles;
drop function if exists private.admin_activity_ping();

drop function if exists public.admin_recent_activity(integer, timestamptz);
drop function if exists public.admin_live_rooms_detail(integer, integer);
drop function if exists public.admin_overview(text);
drop function if exists private.admin_activity(timestamptz);
drop function if exists private.admin_window(text);
drop function if exists private.is_admin();
drop index if exists public.listening_sessions_started_idx;
