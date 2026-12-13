-- =============================================================================
-- SONORA migration 7: rooms and invitations
-- =============================================================================
-- Builds on migration 2 (rooms) and migration 6 (friends). Changes and creates:
--   * public.rooms            + description, cover image, capacity, who may
--                               invite, links on/off, whether moderators may
--                               remove people, open/closed status
--   * public.room_events      the short "what happened in this room" list
--   * public.room_invitations an invitation to ONE friend (accept / decline / revoke)
--   * public.room_invite_links shareable links; only a HASH of each token is kept
--   * functions for: roles, removing people, ownership transfer, closing,
--     inviting, links, and searching public rooms
--   * join functions that now respect capacity and closed rooms
--   * the Realtime rules for presence ("who is online in this room") and for
--     room settings / role changes
--   * a public Storage bucket "room-covers" that only a room's host can write to
--
-- Safe to run more than once (idempotent). It rewrites no existing row except to
-- fill the new columns with their defaults. It does not touch profiles, friends,
-- the queue data or playback data. Existing rooms keep working: they stay
-- "open", with capacity 50 (what the old code enforced), moderators may remove
-- members, and managers may invite.
--
-- Same rules as migrations 1, 2 and 6: RLS on in the same migration that
-- creates a table, narrow explicit grants, elevated functions that set
-- search_path = '' and use schema-qualified names, short error codes the app
-- turns into sentences. The roles stay host / co_host / member in the database;
-- the app calls co_host "Moderator".
-- =============================================================================


-- -----------------------------------------------------------------------------
-- rooms: new columns and their rules
-- -----------------------------------------------------------------------------
alter table public.rooms
  add column if not exists description text,
  add column if not exists cover_path text,
  add column if not exists max_members integer not null default 50,
  -- Who may invite: only the host, the host and moderators, or any member.
  add column if not exists invite_policy text not null default 'managers',
  -- Whether shareable links may be made and used.
  add column if not exists links_enabled boolean not null default true,
  -- Whether moderators may remove ordinary members.
  add column if not exists mods_can_remove boolean not null default true,
  add column if not exists status text not null default 'open',
  add column if not exists closed_at timestamptz;

do $constraints$
begin
  if not exists (select 1 from pg_constraint where conname = 'rooms_description_valid') then
    alter table public.rooms add constraint rooms_description_valid
      check (description is null
             or (char_length(description) between 1 and 280
                 and translate(description, E'\n', '') !~ '[[:cntrl:]]'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rooms_cover_path_valid') then
    -- A cover must live in the room's OWN folder: <room id>/<random id>.<ext>.
    alter table public.rooms add constraint rooms_cover_path_valid
      check (cover_path is null
             or cover_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rooms_max_members_valid') then
    alter table public.rooms add constraint rooms_max_members_valid
      check (max_members between 2 and 50);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rooms_invite_policy_valid') then
    alter table public.rooms add constraint rooms_invite_policy_valid
      check (invite_policy in ('host_only', 'managers', 'members'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rooms_status_valid') then
    alter table public.rooms add constraint rooms_status_valid
      check (status in ('open', 'closed'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'rooms_closed_at_matches_status') then
    alter table public.rooms add constraint rooms_closed_at_matches_status
      check ((status = 'closed') = (closed_at is not null));
  end if;
end
$constraints$;

create index if not exists rooms_discovery_idx
  on public.rooms (created_at desc, id) where not is_private and status = 'open';


-- -----------------------------------------------------------------------------
-- Small helpers (readable by policies; they read tables with the owner's rights)
-- -----------------------------------------------------------------------------
create or replace function public.room_is_open(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.rooms r where r.id = p_room_id and r.status = 'open');
$$;

create or replace function public.room_mods_can_remove(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select r.mods_can_remove from public.rooms r where r.id = p_room_id), false);
$$;

-- Is this text the id of a room this person hosts? (Storage folder names are text.)
create or replace function public.is_room_host_text(p_room text, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_room ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     and exists (
       select 1 from public.rooms r
       where r.id::text = p_room and r.host_id = p_user
     );
$$;

-- May this person invite to this room, under the room's own setting? Needs the
-- room to be open and the person to be in it.
create or replace function public.can_invite_to_room(p_room_id uuid, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.rooms r
    join public.room_members m on m.room_id = r.id and m.user_id = p_user
    where r.id = p_room_id
      and r.status = 'open'
      and (
        m.role = 'host'
        or (m.role = 'co_host' and r.invite_policy in ('managers', 'members'))
        or (m.role = 'member' and r.invite_policy = 'members')
      )
  );
$$;

revoke all on function public.room_is_open(uuid) from public, anon, authenticated;
revoke all on function public.room_mods_can_remove(uuid) from public, anon, authenticated;
revoke all on function public.is_room_host_text(text, uuid) from public, anon, authenticated;
revoke all on function public.can_invite_to_room(uuid, uuid) from public, anon, authenticated;
-- authenticated needs execute because policies run as the signed-in role.
grant execute on function public.room_is_open(uuid) to authenticated, service_role;
grant execute on function public.room_mods_can_remove(uuid) to authenticated, service_role;
grant execute on function public.is_room_host_text(text, uuid) to authenticated, service_role;
grant execute on function public.can_invite_to_room(uuid, uuid) to authenticated, service_role;


-- -----------------------------------------------------------------------------
-- room_events: what happened in a room (members only; written by the database)
-- -----------------------------------------------------------------------------
-- actor_id and subject_id are plain ids, NOT foreign keys: an event must survive
-- (and must be writable) while an account is being deleted. The newest 200 per
-- room are kept. Invitations are not logged here, so members never learn who
-- was invited.
create table if not exists public.room_events (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.rooms (id) on delete cascade,
  kind text not null,
  actor_id uuid,
  subject_id uuid,
  detail text,
  created_at timestamptz not null default now(),

  constraint room_events_kind_valid check (
    kind in ('joined', 'left', 'removed', 'role_changed', 'host_transferred', 'settings_updated', 'closed')
  ),
  constraint room_events_detail_valid check (detail is null or char_length(detail) <= 40)
);

create index if not exists room_events_room_idx on public.room_events (room_id, id desc);

alter table public.room_events enable row level security;
revoke all on table public.room_events from anon, authenticated;
grant select on public.room_events to authenticated;
grant select, insert, update, delete on public.room_events to service_role;

drop policy if exists room_events_select_members on public.room_events;
create policy room_events_select_members
  on public.room_events for select
  to authenticated
  using (public.is_room_member(room_id, (select auth.uid())));

create or replace function public.log_room_event(
  p_room uuid,
  p_kind text,
  p_actor uuid,
  p_subject uuid,
  p_detail text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.room_events (room_id, kind, actor_id, subject_id, detail)
  values (p_room, p_kind, p_actor, p_subject, p_detail);

  -- Keep the newest 200.
  delete from public.room_events e
   where e.room_id = p_room
     and e.id < coalesce(
       (select e2.id from public.room_events e2 where e2.room_id = p_room order by e2.id desc offset 199 limit 1),
       0
     );
end;
$$;
revoke all on function public.log_room_event(uuid, text, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.log_room_event(uuid, text, uuid, uuid, text) to service_role;

-- Joins and leaves are logged by the database, whichever way they happen.
create or replace function public.log_member_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    -- The host's own row is made with the room; that is not a "join".
    if new.role <> 'host' then
      perform public.log_room_event(new.room_id, 'joined', new.user_id, new.user_id);
    end if;
  elsif tg_op = 'DELETE' then
    -- When the whole room (or the account) is being deleted there is no room
    -- left to log into.
    if old.role <> 'host' and exists (select 1 from public.rooms r where r.id = old.room_id) then
      if actor is null or actor = old.user_id then
        perform public.log_room_event(old.room_id, 'left', old.user_id, old.user_id);
      else
        perform public.log_room_event(old.room_id, 'removed', actor, old.user_id);
      end if;
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.log_member_change() from public, anon, authenticated;

drop trigger if exists room_members_log on public.room_members;
create trigger room_members_log
  after insert or delete on public.room_members
  for each row execute function public.log_member_change();


-- -----------------------------------------------------------------------------
-- rooms: the source stays fixed; the host and visibility may now change
-- -----------------------------------------------------------------------------
-- Migration 2 also froze the host and the public/private flag. Both may now
-- change: the host only through transfer_room_ownership (nobody has an update
-- grant on host_id), the flag by the host. The MUSIC SOURCE still never changes:
-- queue rows and playback state point at it.
create or replace function public.prevent_room_source_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.music_source is distinct from old.music_source then
    raise exception 'room_source_fixed' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_room_source_change() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- rooms: guard rails on every update
-- -----------------------------------------------------------------------------
-- (1) A closed room can no longer be changed. (2) Capacity cannot be set below
-- the number of people already inside. (3) Changes to what a room IS are logged.
create or replace function public.guard_room_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'closed' then
    raise exception 'room_closed' using errcode = 'P0001';
  end if;
  if new.max_members < (select count(*) from public.room_members m where m.room_id = new.id) then
    raise exception 'capacity_below_members' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_room_update() from public, anon, authenticated;

drop trigger if exists rooms_guard_update on public.rooms;
create trigger rooms_guard_update
  before update on public.rooms
  for each row execute function public.guard_room_update();

create or replace function public.log_room_settings_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.name, new.category, new.is_private, new.description, new.cover_path, new.max_members,
      new.invite_policy, new.links_enabled, new.mods_can_remove)
     is distinct from
     (old.name, old.category, old.is_private, old.description, old.cover_path, old.max_members,
      old.invite_policy, old.links_enabled, old.mods_can_remove) then
    perform public.log_room_event(new.id, 'settings_updated', (select auth.uid()), null);
  end if;
  return null;
end;
$$;
revoke all on function public.log_room_settings_change() from public, anon, authenticated;

drop trigger if exists rooms_log_settings on public.rooms;
create trigger rooms_log_settings
  after update on public.rooms
  for each row execute function public.log_room_settings_change();


-- -----------------------------------------------------------------------------
-- Row rules that changed
-- -----------------------------------------------------------------------------
-- The host may now change more than the name. Status, the host and the music
-- source are NOT in this list: they change only through the functions below
-- (and the source never changes).
revoke update on public.rooms from authenticated;
grant update (name, category, is_private, description, cover_path, max_members, invite_policy, links_enabled, mods_can_remove)
  on public.rooms to authenticated;
-- A new room may set its details when it is made. (The cover is added afterwards:
-- its file name needs the room's id.)
grant insert (description, max_members, invite_policy, links_enabled, mods_can_remove)
  on public.rooms to authenticated;

-- Leaving: anyone but the host may leave. Removing: the host may remove anyone
-- else; a moderator may remove ordinary members, if the host allows it.
drop policy if exists room_members_delete on public.room_members;
create policy room_members_delete
  on public.room_members for delete
  to authenticated
  using (
    role <> 'host'
    and (
      user_id = (select auth.uid())
      or public.room_role(room_id, (select auth.uid())) = 'host'
      or (
        public.room_role(room_id, (select auth.uid())) = 'co_host'
        and role = 'member'
        and public.room_mods_can_remove(room_id)
      )
    )
  );

-- A closed room takes no new songs and no playback changes.
drop policy if exists room_queue_items_insert on public.room_queue_items;
create policy room_queue_items_insert
  on public.room_queue_items for insert
  to authenticated
  with check (
    added_by = (select auth.uid())
    and public.is_room_member(room_id, (select auth.uid()))
    and public.room_is_open(room_id)
  );

drop policy if exists room_playback_state_update_managers on public.room_playback_state;
create policy room_playback_state_update_managers
  on public.room_playback_state for update
  to authenticated
  using (public.is_room_manager(room_id, (select auth.uid())) and public.room_is_open(room_id))
  with check (public.is_room_manager(room_id, (select auth.uid())) and public.room_is_open(room_id));


-- -----------------------------------------------------------------------------
-- Joining (capacity and closed rooms), now serialised per room
-- -----------------------------------------------------------------------------
-- The room row is locked while someone joins, so two people cannot both take
-- the last place.
create or replace function public.join_room(p_room_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  target public.rooms%rowtype;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select r.* into target from public.rooms r where r.id = p_room_id and not r.is_private for update;
  if not found then
    raise exception 'room_not_found' using errcode = 'P0002';
  end if;
  if target.status = 'closed' then
    raise exception 'room_closed' using errcode = 'P0001';
  end if;
  if public.is_room_member(p_room_id, caller) then
    return p_room_id;
  end if;
  if (select count(*) from public.room_members m where m.room_id = p_room_id) >= target.max_members then
    raise exception 'room_full' using errcode = '54000';
  end if;
  insert into public.room_members (room_id, user_id, role) values (p_room_id, caller, 'member')
  on conflict (room_id, user_id) do nothing;
  return p_room_id;
end;
$$;

-- The OLD permanent code. Still works for rooms that have one, unless the room
-- is closed or has links switched off. New rooms do not get one (see below).
create or replace function public.join_room_by_code(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  target public.rooms%rowtype;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select r.* into target
  from public.room_invites i
  join public.rooms r on r.id = i.room_id
  where i.code = lower(btrim(coalesce(p_code, '')))
  for update of r;
  if not found or not target.links_enabled then
    raise exception 'invite_not_found' using errcode = 'P0002';
  end if;
  if target.status = 'closed' then
    raise exception 'room_closed' using errcode = 'P0001';
  end if;
  if public.is_room_member(target.id, caller) then
    return target.id;
  end if;
  if (select count(*) from public.room_members m where m.room_id = target.id) >= target.max_members then
    raise exception 'room_full' using errcode = '54000';
  end if;
  insert into public.room_members (room_id, user_id, role) values (target.id, caller, 'member')
  on conflict (room_id, user_id) do nothing;
  return target.id;
end;
$$;

-- New rooms: the host's own row, and the shared playback state where the source
-- can share one. No permanent code any more: invitations and links replace it.
create or replace function public.handle_new_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.room_members (room_id, user_id, role)
  values (new.id, new.host_id, 'host');

  if new.music_source in ('sonora', 'youtube') then
    insert into public.room_playback_state (room_id, music_source, anchor_server_time_ms)
    values (new.id, new.music_source, (extract(epoch from clock_timestamp()) * 1000)::bigint);
  end if;
  return new;
end;
$$;

-- Public rooms that are still open, newest first (the short list on the Rooms page).
create or replace function public.list_open_rooms(p_limit integer default 12)
returns table (
  id uuid,
  name text,
  category text,
  music_source text,
  member_count bigint,
  created_at timestamptz,
  is_member boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.name, r.category, r.music_source,
         (select count(*) from public.room_members m where m.room_id = r.id),
         r.created_at,
         public.is_room_member(r.id, (select auth.uid()))
  from public.rooms r
  where not r.is_private
    and r.status = 'open'
    and (select auth.uid()) is not null
  order by r.created_at desc
  limit greatest(1, least(coalesce(p_limit, 12), 50));
$$;


-- -----------------------------------------------------------------------------
-- Roles, removing people, ownership, closing
-- -----------------------------------------------------------------------------
-- Only the host can promote or demote. The host's own role never changes here.
create or replace function public.set_member_role(p_room_id uuid, p_user_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  target_role text;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_role not in ('co_host', 'member') then
    raise exception 'invalid_role' using errcode = '22023';
  end if;
  if public.room_role(p_room_id, caller) is distinct from 'host' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not public.room_is_open(p_room_id) then
    raise exception 'room_closed' using errcode = 'P0001';
  end if;
  target_role := public.room_role(p_room_id, p_user_id);
  if target_role is null then
    raise exception 'not_member' using errcode = 'P0002';
  end if;
  if target_role = 'host' or p_user_id = caller then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  if target_role <> p_role then
    update public.room_members set role = p_role where room_id = p_room_id and user_id = p_user_id;
    perform public.log_room_event(p_room_id, 'role_changed', caller, p_user_id, p_role);
  end if;
end;
$$;

-- Hand the room to another member. The old host becomes a moderator. Both role
-- changes and the room's host_id change together or not at all.
create or replace function public.transfer_room_ownership(p_room_id uuid, p_new_host uuid)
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
  -- Lock the room so two transfers cannot cross.
  perform 1 from public.rooms r where r.id = p_room_id for update;
  if public.room_role(p_room_id, caller) is distinct from 'host' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not public.room_is_open(p_room_id) then
    raise exception 'room_closed' using errcode = 'P0001';
  end if;
  if p_new_host = caller or not public.is_room_member(p_room_id, p_new_host) then
    raise exception 'not_member' using errcode = 'P0002';
  end if;
  if (select count(*) from public.rooms r where r.host_id = p_new_host) >= 10 then
    raise exception 'too_many_rooms' using errcode = '54000';
  end if;

  update public.room_members set role = 'co_host' where room_id = p_room_id and user_id = caller;
  update public.room_members set role = 'host' where room_id = p_room_id and user_id = p_new_host;
  update public.rooms set host_id = p_new_host where id = p_room_id;
  perform public.log_room_event(p_room_id, 'host_transferred', caller, p_new_host);
end;
$$;

-- Closing: read-only from now on, no new members, nothing left to accept.
create or replace function public.close_room(p_room_id uuid)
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
  perform 1 from public.rooms r where r.id = p_room_id for update;
  if public.room_role(p_room_id, caller) is distinct from 'host' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not public.room_is_open(p_room_id) then
    raise exception 'room_closed' using errcode = 'P0001';
  end if;

  update public.rooms set status = 'closed', closed_at = now() where id = p_room_id;
  update public.room_invitations
     set status = 'revoked', responded_at = now()
   where room_id = p_room_id and status = 'pending';
  update public.room_invite_links
     set revoked_at = now()
   where room_id = p_room_id and revoked_at is null;
  perform public.log_room_event(p_room_id, 'closed', caller, null);
end;
$$;

-- Switch off the OLD permanent code of a room for good.
create or replace function public.retire_room_code(p_room_id uuid)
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
  if public.room_role(p_room_id, caller) is distinct from 'host' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  delete from public.room_invites where room_id = p_room_id;
end;
$$;

-- Does this room still have an old permanent code? (Only managers may ask.)
create or replace function public.room_has_old_code(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_room_manager(p_room_id, (select auth.uid()))
     and exists (select 1 from public.room_invites i where i.room_id = p_room_id);
$$;


-- -----------------------------------------------------------------------------
-- room_invitations: an invitation to one friend
-- -----------------------------------------------------------------------------
create table if not exists public.room_invitations (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  inviter_id uuid not null references auth.users (id) on delete cascade,
  invitee_id uuid not null references auth.users (id) on delete cascade,
  -- "expired" is also worked out on the fly from expires_at, so an invitation
  -- reads as expired the moment its time is up, before anything marks it.
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  responded_at timestamptz,

  constraint room_invitations_status_valid
    check (status in ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  constraint room_invitations_not_self check (inviter_id <> invitee_id),
  constraint room_invitations_expiry_valid
    check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);

-- One waiting invitation per person per room.
create unique index if not exists room_invitations_one_pending
  on public.room_invitations (room_id, invitee_id) where status = 'pending';
create index if not exists room_invitations_invitee_idx on public.room_invitations (invitee_id, status);
create index if not exists room_invitations_room_idx on public.room_invitations (room_id, status);

alter table public.room_invitations enable row level security;
revoke all on table public.room_invitations from anon, authenticated;
grant select on public.room_invitations to authenticated;
grant select, insert, update, delete on public.room_invitations to service_role;

drop policy if exists room_invitations_select_involved on public.room_invitations;
create policy room_invitations_select_involved
  on public.room_invitations for select
  to authenticated
  using (
    invitee_id = (select auth.uid())
    or inviter_id = (select auth.uid())
    or public.is_room_manager(room_id, (select auth.uid()))
  );


-- -----------------------------------------------------------------------------
-- room_invite_links: shareable links (only a hash of each token is stored)
-- -----------------------------------------------------------------------------
-- The server makes a 256-bit random token, shows it ONCE, and sends only its
-- SHA-256 hash here. Nobody with database access can rebuild a link. Every link
-- has an expiry (at most 30 days) and an explicit number of uses (1 = single-use).
create table if not exists public.room_invite_links (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  token_hash text not null unique,
  max_uses integer not null,
  use_count integer not null default 0,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,

  constraint room_invite_links_hash_format check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint room_invite_links_uses_valid
    check (max_uses between 1 and 100 and use_count between 0 and max_uses),
  constraint room_invite_links_expiry_valid
    check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);

create index if not exists room_invite_links_room_idx on public.room_invite_links (room_id);

alter table public.room_invite_links enable row level security;
revoke all on table public.room_invite_links from anon, authenticated;
-- Not even a select grant: the token hash never leaves the database. The app
-- lists links through list_room_invite_links, which leaves it out.
grant select, insert, update, delete on public.room_invite_links to service_role;


-- -----------------------------------------------------------------------------
-- Direct invitations
-- -----------------------------------------------------------------------------
create or replace function public.invite_to_room(p_room_id uuid, p_invitee uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  target public.rooms%rowtype;
  new_id uuid;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select r.* into target from public.rooms r where r.id = p_room_id for update;
  -- Not in the room: it does not exist as far as this person is concerned.
  if not found or not public.is_room_member(p_room_id, caller) then
    raise exception 'room_not_found' using errcode = 'P0002';
  end if;
  if target.status = 'closed' then
    raise exception 'room_closed' using errcode = 'P0001';
  end if;
  if not public.can_invite_to_room(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_invitee is null or p_invitee = caller then
    raise exception 'invalid_invitee' using errcode = '22023';
  end if;
  if not public.are_friends(caller, p_invitee) then
    raise exception 'not_friends' using errcode = '42501';
  end if;
  if public.is_room_member(p_room_id, p_invitee) then
    raise exception 'already_member' using errcode = '23505';
  end if;
  if (select count(*) from public.room_members m where m.room_id = p_room_id) >= target.max_members then
    raise exception 'room_full' using errcode = '54000';
  end if;

  -- An invitation whose time ran out stops blocking a new one.
  update public.room_invitations
     set status = 'expired', responded_at = now()
   where room_id = p_room_id and invitee_id = p_invitee and status = 'pending' and expires_at <= now();
  if exists (
    select 1 from public.room_invitations i
    where i.room_id = p_room_id and i.invitee_id = p_invitee and i.status = 'pending'
  ) then
    raise exception 'already_invited' using errcode = '23505';
  end if;
  if (select count(*) from public.room_invitations i
       where i.room_id = p_room_id and i.status = 'pending' and i.expires_at > now()) >= 50 then
    raise exception 'too_many_invitations' using errcode = '54000';
  end if;

  insert into public.room_invitations (room_id, inviter_id, invitee_id)
  values (p_room_id, caller, p_invitee)
  returning id into new_id;
  return new_id;
end;
$$;

-- The invited person says yes or no. Returns 'accepted', 'declined' or 'expired'.
create or replace function public.respond_to_invitation(p_id uuid, p_accept boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  invitation public.room_invitations%rowtype;
  target public.rooms%rowtype;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select i.* into invitation
  from public.room_invitations i
  where i.id = p_id and i.invitee_id = caller and i.status in ('pending', 'expired')
  for update;
  if not found then
    raise exception 'invitation_not_found' using errcode = 'P0002';
  end if;

  -- One that ran out cannot be accepted (it is marked expired, and the answer says
  -- so rather than raising, so the mark is kept). Declining it just tidies it away.
  if invitation.expires_at <= now() then
    if coalesce(p_accept, false) then
      update public.room_invitations set status = 'expired', responded_at = now() where id = invitation.id;
      return 'expired';
    end if;
    update public.room_invitations set status = 'declined', responded_at = now() where id = invitation.id;
    return 'declined';
  end if;

  if not coalesce(p_accept, false) then
    update public.room_invitations set status = 'declined', responded_at = now() where id = invitation.id;
    return 'declined';
  end if;

  select r.* into target from public.rooms r where r.id = invitation.room_id for update;
  if not found or target.status = 'closed' then
    raise exception 'room_closed' using errcode = 'P0001';
  end if;
  if not public.is_room_member(target.id, caller) then
    if (select count(*) from public.room_members m where m.room_id = target.id) >= target.max_members then
      raise exception 'room_full' using errcode = '54000';
    end if;
    insert into public.room_members (room_id, user_id, role) values (target.id, caller, 'member')
    on conflict (room_id, user_id) do nothing;
  end if;
  update public.room_invitations set status = 'accepted', responded_at = now() where id = invitation.id;
  return 'accepted';
end;
$$;

-- Take an invitation back: the person who sent it, or the host or a moderator.
create or replace function public.revoke_invitation(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  invitation public.room_invitations%rowtype;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select i.* into invitation from public.room_invitations i where i.id = p_id and i.status = 'pending' for update;
  if not found
     or not (invitation.inviter_id = caller or public.is_room_manager(invitation.room_id, caller)) then
    raise exception 'invitation_not_found' using errcode = 'P0002';
  end if;
  update public.room_invitations set status = 'revoked', responded_at = now() where id = invitation.id;
end;
$$;

-- Invitations waiting for ME (and ones that ran out in the last 7 days, shown as
-- expired). Only what an inbox needs.
create or replace function public.list_my_invitations()
returns table (
  id uuid,
  room_id uuid,
  room_name text,
  room_cover_path text,
  music_source text,
  is_private boolean,
  member_count bigint,
  max_members integer,
  inviter_id uuid,
  inviter_username text,
  inviter_display_name text,
  inviter_avatar_path text,
  created_at timestamptz,
  expires_at timestamptz,
  state text
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, r.id, r.name, r.cover_path, r.music_source, r.is_private,
         (select count(*) from public.room_members m where m.room_id = r.id),
         r.max_members,
         p.id, p.username, p.display_name, p.avatar_path,
         i.created_at, i.expires_at,
         case when i.expires_at <= now() then 'expired' else 'pending' end
  from public.room_invitations i
  join public.rooms r on r.id = i.room_id
  join public.profiles p on p.id = i.inviter_id
  where i.invitee_id = (select auth.uid())
    and i.status in ('pending', 'expired')
    and r.status = 'open'
    and i.expires_at > now() - interval '7 days'
  order by i.created_at desc
  limit 50;
$$;

-- The invitations of ONE room, for its host and moderators.
create or replace function public.list_room_invitations(p_room_id uuid)
returns table (
  id uuid,
  invitee_id uuid,
  invitee_username text,
  invitee_display_name text,
  invitee_avatar_path text,
  inviter_display_name text,
  created_at timestamptz,
  expires_at timestamptz,
  state text
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, p.id, p.username, p.display_name, p.avatar_path, inv.display_name,
         i.created_at, i.expires_at,
         case when i.status = 'pending' and i.expires_at <= now() then 'expired' else i.status end
  from public.room_invitations i
  join public.profiles p on p.id = i.invitee_id
  join public.profiles inv on inv.id = i.inviter_id
  where i.room_id = p_room_id
    and public.is_room_manager(p_room_id, (select auth.uid()))
    and i.status in ('pending', 'expired')
    and i.expires_at > now() - interval '7 days'
  order by i.created_at desc
  limit 50;
$$;


-- -----------------------------------------------------------------------------
-- Invitation links
-- -----------------------------------------------------------------------------
create or replace function public.create_invite_link(
  p_room_id uuid,
  p_token_hash text,
  p_max_uses integer,
  p_expires_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  target public.rooms%rowtype;
  new_id uuid;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select r.* into target from public.rooms r where r.id = p_room_id for update;
  if not found or not public.is_room_member(p_room_id, caller) then
    raise exception 'room_not_found' using errcode = 'P0002';
  end if;
  if target.status = 'closed' then
    raise exception 'room_closed' using errcode = 'P0001';
  end if;
  if not target.links_enabled then
    raise exception 'links_disabled' using errcode = '42501';
  end if;
  if not public.can_invite_to_room(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$'
     or p_max_uses is null or p_max_uses not between 1 and 100
     or p_expires_at is null
     or p_expires_at < now() + interval '5 minutes'
     or p_expires_at > now() + interval '30 days' then
    raise exception 'invalid_link' using errcode = '22023';
  end if;
  if (select count(*) from public.room_invite_links l
       where l.room_id = p_room_id and l.revoked_at is null
         and l.expires_at > now() and l.use_count < l.max_uses) >= 20 then
    raise exception 'too_many_links' using errcode = '54000';
  end if;

  insert into public.room_invite_links (room_id, created_by, token_hash, max_uses, expires_at)
  values (p_room_id, caller, p_token_hash, p_max_uses, p_expires_at)
  returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.revoke_invite_link(p_link_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  link public.room_invite_links%rowtype;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select l.* into link from public.room_invite_links l where l.id = p_link_id for update;
  if not found
     or link.revoked_at is not null
     or not (link.created_by = caller or public.is_room_manager(link.room_id, caller)) then
    raise exception 'link_not_found' using errcode = 'P0002';
  end if;
  update public.room_invite_links set revoked_at = now() where id = link.id;
end;
$$;

-- A room's links, without the token (and without its hash). Managers see all of
-- them; anyone else sees only the ones they made.
create or replace function public.list_room_invite_links(p_room_id uuid)
returns table (
  id uuid,
  created_by uuid,
  creator_display_name text,
  max_uses integer,
  use_count integer,
  created_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  state text
)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.created_by, p.display_name, l.max_uses, l.use_count, l.created_at, l.expires_at, l.revoked_at,
         case
           when l.revoked_at is not null then 'revoked'
           when l.expires_at <= now() then 'expired'
           when l.use_count >= l.max_uses then 'used_up'
           else 'active'
         end
  from public.room_invite_links l
  left join public.profiles p on p.id = l.created_by
  where l.room_id = p_room_id
    and public.is_room_member(p_room_id, (select auth.uid()))
    and (public.is_room_manager(p_room_id, (select auth.uid())) or l.created_by = (select auth.uid()))
  order by l.created_at desc
  limit 50;
$$;

-- Join with a link. The app hashes the token it was given and passes only the
-- hash. Someone who is already in the room just gets taken there (no use spent).
create or replace function public.join_room_by_link(p_token_hash text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  link public.room_invite_links%rowtype;
  target public.rooms%rowtype;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'link_not_found' using errcode = 'P0002';
  end if;

  select l.* into link from public.room_invite_links l where l.token_hash = p_token_hash for update;
  if not found then
    raise exception 'link_not_found' using errcode = 'P0002';
  end if;
  select r.* into target from public.rooms r where r.id = link.room_id for update;
  if not found then
    raise exception 'link_not_found' using errcode = 'P0002';
  end if;

  if public.is_room_member(target.id, caller) then
    return target.id;
  end if;
  if target.status = 'closed' then
    raise exception 'room_closed' using errcode = 'P0001';
  end if;
  if link.revoked_at is not null or not target.links_enabled then
    raise exception 'link_revoked' using errcode = 'P0002';
  end if;
  if link.expires_at <= now() then
    raise exception 'link_expired' using errcode = 'P0002';
  end if;
  if link.use_count >= link.max_uses then
    raise exception 'link_used_up' using errcode = 'P0002';
  end if;
  if (select count(*) from public.room_members m where m.room_id = target.id) >= target.max_members then
    raise exception 'room_full' using errcode = '54000';
  end if;

  insert into public.room_members (room_id, user_id, role) values (target.id, caller, 'member')
  on conflict (room_id, user_id) do nothing;
  update public.room_invite_links set use_count = use_count + 1 where id = link.id;
  return target.id;
end;
$$;

-- What the page needs to say "you were invited to <room>" BEFORE joining. Reveals
-- only the room's name, cover, source and head-count, and only for a valid link.
create or replace function public.peek_invite_link(p_token_hash text)
returns table (
  room_id uuid,
  room_name text,
  room_cover_path text,
  music_source text,
  member_count bigint,
  max_members integer,
  state text
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.name, r.cover_path, r.music_source,
         (select count(*) from public.room_members m where m.room_id = r.id),
         r.max_members,
         case
           when r.status = 'closed' then 'closed'
           when l.revoked_at is not null or not r.links_enabled then 'revoked'
           when l.expires_at <= now() then 'expired'
           when l.use_count >= l.max_uses then 'used_up'
           else 'valid'
         end
  from public.room_invite_links l
  join public.rooms r on r.id = l.room_id
  where l.token_hash = p_token_hash
    and p_token_hash ~ '^[0-9a-f]{64}$'
    and (select auth.uid()) is not null;
$$;


-- -----------------------------------------------------------------------------
-- Finding public rooms
-- -----------------------------------------------------------------------------
-- Public, open rooms only. Search by name, filter by source, sort by newest or
-- by the most people inside right now, one page at a time. total_count is the
-- number of matches (for the pager).
create or replace function public.discover_rooms(
  p_query text default null,
  p_source text default null,
  p_sort text default 'newest',
  p_limit integer default 12,
  p_offset integer default 0
)
returns table (
  id uuid,
  name text,
  description text,
  category text,
  music_source text,
  cover_path text,
  host_id uuid,
  host_username text,
  host_display_name text,
  host_avatar_path text,
  member_count bigint,
  max_members integer,
  has_space boolean,
  is_member boolean,
  created_at timestamptz,
  total_count bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  with counted as (
    select r.*,
           (select count(*) from public.room_members m where m.room_id = r.id) as members
    from public.rooms r
    where not r.is_private
      and r.status = 'open'
      and (select auth.uid()) is not null
      and (p_source is null or p_source = '' or r.music_source = p_source)
      and (
        p_query is null or btrim(p_query) = ''
        or r.name ilike '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%'
      )
  )
  select c.id, c.name, c.description, c.category, c.music_source, c.cover_path,
         p.id, p.username, p.display_name, p.avatar_path,
         c.members, c.max_members, c.members < c.max_members,
         public.is_room_member(c.id, (select auth.uid())),
         c.created_at,
         count(*) over ()
  from counted c
  join public.profiles p on p.id = c.host_id
  order by
    case when p_sort = 'active' then c.members end desc nulls last,
    c.created_at desc,
    c.id
  limit greatest(1, least(coalesce(p_limit, 12), 24))
  offset greatest(0, least(coalesce(p_offset, 0), 10000));
$$;


-- -----------------------------------------------------------------------------
-- Who may call what
-- -----------------------------------------------------------------------------
revoke all on function public.join_room(uuid) from public, anon, authenticated;
revoke all on function public.join_room_by_code(text) from public, anon, authenticated;
revoke all on function public.list_open_rooms(integer) from public, anon, authenticated;
revoke all on function public.set_member_role(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.transfer_room_ownership(uuid, uuid) from public, anon, authenticated;
revoke all on function public.close_room(uuid) from public, anon, authenticated;
revoke all on function public.retire_room_code(uuid) from public, anon, authenticated;
revoke all on function public.room_has_old_code(uuid) from public, anon, authenticated;
revoke all on function public.invite_to_room(uuid, uuid) from public, anon, authenticated;
revoke all on function public.respond_to_invitation(uuid, boolean) from public, anon, authenticated;
revoke all on function public.revoke_invitation(uuid) from public, anon, authenticated;
revoke all on function public.list_my_invitations() from public, anon, authenticated;
revoke all on function public.list_room_invitations(uuid) from public, anon, authenticated;
revoke all on function public.create_invite_link(uuid, text, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.revoke_invite_link(uuid) from public, anon, authenticated;
revoke all on function public.list_room_invite_links(uuid) from public, anon, authenticated;
revoke all on function public.join_room_by_link(text) from public, anon, authenticated;
revoke all on function public.peek_invite_link(text) from public, anon, authenticated;
revoke all on function public.discover_rooms(text, text, text, integer, integer) from public, anon, authenticated;

grant execute on function public.join_room(uuid) to authenticated;
grant execute on function public.join_room_by_code(text) to authenticated;
grant execute on function public.list_open_rooms(integer) to authenticated;
grant execute on function public.set_member_role(uuid, uuid, text) to authenticated;
grant execute on function public.transfer_room_ownership(uuid, uuid) to authenticated;
grant execute on function public.close_room(uuid) to authenticated;
grant execute on function public.retire_room_code(uuid) to authenticated;
grant execute on function public.room_has_old_code(uuid) to authenticated;
grant execute on function public.invite_to_room(uuid, uuid) to authenticated;
grant execute on function public.respond_to_invitation(uuid, boolean) to authenticated;
grant execute on function public.revoke_invitation(uuid) to authenticated;
grant execute on function public.list_my_invitations() to authenticated;
grant execute on function public.list_room_invitations(uuid) to authenticated;
grant execute on function public.create_invite_link(uuid, text, integer, timestamptz) to authenticated;
grant execute on function public.revoke_invite_link(uuid) to authenticated;
grant execute on function public.list_room_invite_links(uuid) to authenticated;
grant execute on function public.join_room_by_link(text) to authenticated;
grant execute on function public.peek_invite_link(text) to authenticated;
grant execute on function public.discover_rooms(text, text, text, integer, integer) to authenticated;


-- -----------------------------------------------------------------------------
-- The activity list, with the names to show
-- -----------------------------------------------------------------------------
-- Profiles are readable only by their owner, so the names come through this
-- function. Members of the room only; the people named are people the member
-- already sees in the room's own activity. A deleted account has no name (null).
create or replace function public.list_room_events(p_room_id uuid, p_limit integer default 30)
returns table (
  id bigint,
  kind text,
  actor_id uuid,
  actor_display_name text,
  actor_avatar_path text,
  subject_id uuid,
  subject_display_name text,
  subject_avatar_path text,
  detail text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.kind, e.actor_id, a.display_name, a.avatar_path,
         e.subject_id, s.display_name, s.avatar_path, e.detail, e.created_at
  from public.room_events e
  left join public.profiles a on a.id = e.actor_id
  left join public.profiles s on s.id = e.subject_id
  where e.room_id = p_room_id
    and public.is_room_member(p_room_id, (select auth.uid()))
  order by e.id desc
  limit least(greatest(coalesce(p_limit, 30), 1), 100);
$$;
revoke all on function public.list_room_events(uuid, integer) from public, anon, authenticated;
grant execute on function public.list_room_events(uuid, integer) to authenticated;


-- -----------------------------------------------------------------------------
-- Live updates
-- -----------------------------------------------------------------------------
-- Room channel "room:<id>" (members only): now also role changes, settings and
-- closure, and the activity list. Invitation changes go to the two people's own
-- channels "user:<id>" (see migration 6), never to the whole room.
drop trigger if exists room_members_broadcast on public.room_members;
create trigger room_members_broadcast
  after insert or update or delete on public.room_members
  for each row execute function public.broadcast_room_change();

drop trigger if exists room_events_broadcast on public.room_events;
create trigger room_events_broadcast
  after insert on public.room_events
  for each row execute function public.broadcast_room_change();

create or replace function public.broadcast_room_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform realtime.broadcast_changes(
      'room:' || new.id::text, tg_op, tg_op, tg_table_name, tg_table_schema, new, old
    );
  exception when others then
    null;
  end;
  return null;
end;
$$;
revoke all on function public.broadcast_room_row_change() from public, anon, authenticated;

drop trigger if exists rooms_broadcast on public.rooms;
create trigger rooms_broadcast
  after update on public.rooms
  for each row execute function public.broadcast_room_row_change();

create or replace function public.broadcast_invitation_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform realtime.broadcast_changes('user:' || new.invitee_id::text, tg_op, tg_op, tg_table_name, tg_table_schema, new, old);
    perform realtime.broadcast_changes('user:' || new.inviter_id::text, tg_op, tg_op, tg_table_name, tg_table_schema, new, old);
  exception when others then
    null;
  end;
  return null;
end;
$$;
revoke all on function public.broadcast_invitation_change() from public, anon, authenticated;

drop trigger if exists room_invitations_broadcast on public.room_invitations;
create trigger room_invitations_broadcast
  after insert or update on public.room_invitations
  for each row execute function public.broadcast_invitation_change();

-- Presence ("who is online in this room"): members of a room may send and
-- receive presence on that room's channel, and nothing else. Sending ordinary
-- broadcast messages from a browser stays impossible (no insert policy for it).
do $realtime$
begin
  if to_regclass('realtime.messages') is null then
    raise notice 'realtime.messages not found: presence policies skipped.';
  else
    execute 'drop policy if exists room_members_receive_presence on realtime.messages';
    execute $policy$
      create policy room_members_receive_presence
        on realtime.messages for select
        to authenticated
        using (
          realtime.messages.extension = 'presence'
          and public.is_room_member(
            public.room_id_from_topic((select realtime.topic())),
            (select auth.uid())
          )
        )
    $policy$;
    execute 'drop policy if exists room_members_send_presence on realtime.messages';
    execute $policy$
      create policy room_members_send_presence
        on realtime.messages for insert
        to authenticated
        with check (
          realtime.messages.extension = 'presence'
          and public.is_room_member(
            public.room_id_from_topic((select realtime.topic())),
            (select auth.uid())
          )
        )
    $policy$;
  end if;
end
$realtime$;


-- -----------------------------------------------------------------------------
-- Storage: the "room-covers" bucket
-- -----------------------------------------------------------------------------
-- Public on purpose, like profile pictures: a cover is meant to be shown (in
-- the list of public rooms, to people about to join), and files are named with a
-- random id, so an address cannot be guessed. Nobody can list the bucket. Only
-- the HOST of a room can add, replace or remove files in that room's folder.
-- Storage itself enforces 2 MB and JPEG / PNG / WebP only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'room-covers',
  'room-covers',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists room_covers_insert_host on storage.objects;
create policy room_covers_insert_host
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'room-covers'
    and public.is_room_host_text((storage.foldername(name))[1], (select auth.uid()))
  );

drop policy if exists room_covers_select_host on storage.objects;
create policy room_covers_select_host
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'room-covers'
    and public.is_room_host_text((storage.foldername(name))[1], (select auth.uid()))
  );

drop policy if exists room_covers_update_host on storage.objects;
create policy room_covers_update_host
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'room-covers'
    and public.is_room_host_text((storage.foldername(name))[1], (select auth.uid()))
  )
  with check (
    bucket_id = 'room-covers'
    and public.is_room_host_text((storage.foldername(name))[1], (select auth.uid()))
  );

drop policy if exists room_covers_delete_host on storage.objects;
create policy room_covers_delete_host
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'room-covers'
    and public.is_room_host_text((storage.foldername(name))[1], (select auth.uid()))
  );
