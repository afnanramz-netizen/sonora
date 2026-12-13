-- =============================================================================
-- SONORA migration 2: listening rooms, shared queue and shared playback state
-- =============================================================================
-- Creates:
--   * public.rooms                 a room, its host and its ONE music source
--   * public.room_members          who is in a room, and their role
--   * public.room_invites          the private invite code of each room
--   * public.room_queue_items      the shared queue (provider + item id only)
--   * public.room_playback_state   play / pause / position, for the sources that
--                                  can honestly share it (SONORA Music, YouTube)
--   * functions that create, join and list rooms without loosening any row rule
--   * triggers that send a small "something changed" message to the room's
--     private Realtime channel after each change
--   * the Row Level Security policy that lets only room members receive them
--
-- Safe to run more than once (idempotent). Nothing here deletes or rewrites
-- existing data, and it does not touch public.profiles or the avatars bucket.
--
-- Music rules this schema enforces (docs/MUSIC_SOURCES.md):
--   * a room has exactly one source, fixed when the room is created;
--   * every queue row must use the room's source (a composite foreign key);
--   * a Spotify queue row holds only the track id: Spotify's terms forbid
--     keeping copies of its content, and a Spotify room has no shared playback
--     state at all, because Spotify does not allow one stream to be shared
--     between listeners;
--   * a YouTube room must be private;
--   * no table here stores any audio, token or provider credential.
--
-- Same rules as migration 1: RLS on in the same migration that creates a table,
-- policies per operation and role, narrow explicit grants, and elevated
-- functions that set search_path = '' and use schema-qualified names.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  category text not null default 'Music',
  is_private boolean not null default false,
  -- Chosen once, never changed (see prevent_room_source_change below).
  music_source text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint rooms_name_valid
    check (char_length(name) between 3 and 40 and name !~ '[[:cntrl:]]'),
  constraint rooms_category_valid
    check (category in ('Music', 'Chill', 'Party', 'Focus', 'Gaming')),
  constraint rooms_music_source_valid
    check (music_source in ('sonora', 'spotify', 'youtube')),
  -- YouTube's terms bar publicly screening videos or streaming music, so a
  -- YouTube room can only be private (invite link).
  constraint rooms_youtube_private_only
    check (music_source <> 'youtube' or is_private),
  -- Lets other tables point at (room, source) together.
  constraint rooms_id_source_key unique (id, music_source)
);

comment on table public.rooms is
  'A listening room with one music source (sonora, spotify or youtube), fixed at creation.';

create table if not exists public.room_members (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id),
  constraint room_members_role_valid check (role in ('host', 'co_host', 'member'))
);

-- Exactly one host per room.
create unique index if not exists room_members_one_host
  on public.room_members (room_id) where role = 'host';
create index if not exists room_members_user_idx on public.room_members (user_id);

-- The invite code lives in its own table so only the host and co-hosts can read it.
create table if not exists public.room_invites (
  room_id uuid primary key references public.rooms (id) on delete cascade,
  -- 32 random hex characters (122 bits): cannot be guessed.
  code text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now(),
  constraint room_invites_code_format check (code ~ '^[0-9a-f]{32}$')
);

create table if not exists public.room_queue_items (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null,
  -- Must equal the room's music_source: enforced by the foreign key below.
  provider text not null,
  -- The provider's own id: a YouTube video id or a Spotify track id. Nothing else.
  provider_item_id text not null,
  -- A short title typed by the member who added it. YouTube only.
  label text,
  added_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),

  constraint room_queue_items_room_source_fkey
    foreign key (room_id, provider)
    references public.rooms (id, music_source) on delete cascade,
  constraint room_queue_items_id_format check (
    (provider = 'youtube' and provider_item_id ~ '^[A-Za-z0-9_-]{11}$')
    or (provider = 'spotify' and provider_item_id ~ '^[A-Za-z0-9]{22}$')
    or (provider = 'sonora' and provider_item_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  ),
  -- Spotify rows never hold text; YouTube rows may hold a short title.
  constraint room_queue_items_label_rules check (
    label is null
    or (provider = 'youtube' and char_length(label) between 1 and 80 and label !~ '[[:cntrl:]]')
  ),
  -- Lets the playback state point at (room, item, provider id) together.
  constraint room_queue_items_ref_key unique (room_id, id, provider_item_id)
);

create index if not exists room_queue_items_room_idx
  on public.room_queue_items (room_id, created_at, id);

-- One row per room that can share playback. There is deliberately no row for a
-- Spotify room.
create table if not exists public.room_playback_state (
  room_id uuid primary key,
  music_source text not null,
  -- Goes up by exactly one on every change. Listeners ignore older revisions.
  revision bigint not null default 0,
  queue_item_id uuid,
  provider_item_id text,
  status text not null default 'paused',
  -- Position in the item, in ms, as of anchor_server_time_ms.
  position_ms bigint not null default 0,
  anchor_server_time_ms bigint not null,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),

  constraint room_playback_state_source_valid check (music_source in ('sonora', 'youtube')),
  constraint room_playback_state_room_fkey
    foreign key (room_id, music_source)
    references public.rooms (id, music_source) on delete cascade,
  constraint room_playback_state_item_fkey
    foreign key (room_id, queue_item_id, provider_item_id)
    references public.room_queue_items (room_id, id, provider_item_id),
  constraint room_playback_state_item_pair
    check ((queue_item_id is null) = (provider_item_id is null)),
  constraint room_playback_state_status_valid check (status in ('playing', 'paused')),
  constraint room_playback_state_position_valid
    check (position_ms between 0 and 86400000),
  constraint room_playback_state_revision_valid check (revision >= 0)
);


-- -----------------------------------------------------------------------------
-- Membership helpers
-- -----------------------------------------------------------------------------
-- These read room_members with the function owner's rights, so a policy on
-- room_members can ask "is this person in the room?" without asking itself.
create or replace function public.room_role(p_room_id uuid, p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
  from public.room_members m
  where m.room_id = p_room_id and m.user_id = p_user_id;
$$;

create or replace function public.is_room_member(p_room_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.room_members m
    where m.room_id = p_room_id and m.user_id = p_user_id
  );
$$;

create or replace function public.is_room_manager(p_room_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.room_members m
    where m.room_id = p_room_id and m.user_id = p_user_id and m.role in ('host', 'co_host')
  );
$$;

revoke all on function public.room_role(uuid, uuid) from public, anon, authenticated;
revoke all on function public.is_room_member(uuid, uuid) from public, anon, authenticated;
revoke all on function public.is_room_manager(uuid, uuid) from public, anon, authenticated;
-- authenticated needs execute because policies run as the signed-in role.
grant execute on function public.room_role(uuid, uuid) to authenticated, service_role;
grant execute on function public.is_room_member(uuid, uuid) to authenticated, service_role;
grant execute on function public.is_room_manager(uuid, uuid) to authenticated, service_role;


-- -----------------------------------------------------------------------------
-- Triggers: guard rails
-- -----------------------------------------------------------------------------
drop trigger if exists rooms_set_updated_at on public.rooms;
create trigger rooms_set_updated_at
  before update on public.rooms
  for each row execute function public.set_updated_at();

-- The source is part of what the room IS. Changing it would leave queue rows
-- and playback state pointing at the wrong provider.
create or replace function public.prevent_room_source_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.music_source is distinct from old.music_source
     or new.host_id is distinct from old.host_id
     or new.is_private is distinct from old.is_private then
    raise exception 'room_source_fixed' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_room_source_change() from public, anon, authenticated;

drop trigger if exists rooms_prevent_source_change on public.rooms;
create trigger rooms_prevent_source_change
  before update on public.rooms
  for each row execute function public.prevent_room_source_change();

-- A person can host at most 10 rooms (stops a runaway script filling the table).
create or replace function public.limit_rooms_per_host()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.rooms r where r.host_id = new.host_id) >= 10 then
    raise exception 'too_many_rooms' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke all on function public.limit_rooms_per_host() from public, anon, authenticated;

drop trigger if exists rooms_limit_per_host on public.rooms;
create trigger rooms_limit_per_host
  before insert on public.rooms
  for each row execute function public.limit_rooms_per_host();

-- A queue holds at most 100 items.
create or replace function public.limit_queue_size()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.room_queue_items q where q.room_id = new.room_id) >= 100 then
    raise exception 'queue_full' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke all on function public.limit_queue_size() from public, anon, authenticated;

drop trigger if exists room_queue_items_limit_size on public.room_queue_items;
create trigger room_queue_items_limit_size
  before insert on public.room_queue_items
  for each row execute function public.limit_queue_size();

-- Playback state may only move forward by one revision, with a believable
-- clock value, and only the person who sends the change can be named in it.
create or replace function public.guard_playback_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  db_now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  actor uuid := (select auth.uid());
begin
  if new.room_id <> old.room_id or new.music_source <> old.music_source then
    raise exception 'playback_state_fixed' using errcode = '22023';
  end if;
  if new.revision <> old.revision + 1 then
    raise exception 'stale_revision' using errcode = '40001';
  end if;
  -- The app stamps the change with its own server clock; it must be close to the database's.
  if abs(new.anchor_server_time_ms - db_now_ms) > 10000 then
    raise exception 'bad_anchor_time' using errcode = '22023';
  end if;
  if actor is not null and new.updated_by is distinct from actor then
    raise exception 'bad_actor' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.guard_playback_update() from public, anon, authenticated;

drop trigger if exists room_playback_state_guard on public.room_playback_state;
create trigger room_playback_state_guard
  before update on public.room_playback_state
  for each row execute function public.guard_playback_update();

-- Removing the item that is loaded unloads it for everyone (and counts as a change).
create or replace function public.unload_removed_queue_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.room_playback_state s
     set queue_item_id = null,
         provider_item_id = null,
         status = 'paused',
         position_ms = 0,
         revision = s.revision + 1,
         anchor_server_time_ms = (extract(epoch from clock_timestamp()) * 1000)::bigint,
         updated_by = (select auth.uid()),
         updated_at = now()
   where s.queue_item_id = old.id;
  return old;
end;
$$;
revoke all on function public.unload_removed_queue_item() from public, anon, authenticated;

drop trigger if exists room_queue_items_unload on public.room_queue_items;
create trigger room_queue_items_unload
  before delete on public.room_queue_items
  for each row execute function public.unload_removed_queue_item();

-- When a room is created: the creator becomes its host, it gets an invite code,
-- and (for the sources that can share playback) an empty playback state.
create or replace function public.handle_new_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.room_members (room_id, user_id, role)
  values (new.id, new.host_id, 'host');

  insert into public.room_invites (room_id) values (new.id);

  if new.music_source in ('sonora', 'youtube') then
    insert into public.room_playback_state (room_id, music_source, anchor_server_time_ms)
    values (new.id, new.music_source, (extract(epoch from clock_timestamp()) * 1000)::bigint);
  end if;
  return new;
end;
$$;
revoke all on function public.handle_new_room() from public, anon, authenticated;

drop trigger if exists rooms_after_insert on public.rooms;
create trigger rooms_after_insert
  after insert on public.rooms
  for each row execute function public.handle_new_room();


-- -----------------------------------------------------------------------------
-- Join, list and member functions
-- -----------------------------------------------------------------------------
-- Joining cannot be a plain INSERT: a private room is invisible to people who
-- are not in it yet. These functions check the room or the invite code, then
-- add ONLY the caller as a plain member. Error messages are short codes the
-- app turns into sentences. A private room and a missing room look the same.
create or replace function public.join_room(p_room_id uuid)
returns uuid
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
  if not exists (select 1 from public.rooms r where r.id = p_room_id and not r.is_private) then
    raise exception 'room_not_found' using errcode = 'P0002';
  end if;
  if not public.is_room_member(p_room_id, caller)
     and (select count(*) from public.room_members m where m.room_id = p_room_id) >= 50 then
    raise exception 'room_full' using errcode = '54000';
  end if;
  insert into public.room_members (room_id, user_id, role)
  values (p_room_id, caller, 'member')
  on conflict (room_id, user_id) do nothing;
  return p_room_id;
end;
$$;

create or replace function public.join_room_by_code(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  target uuid;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select i.room_id into target
  from public.room_invites i
  where i.code = lower(btrim(coalesce(p_code, '')));
  if target is null then
    raise exception 'invite_not_found' using errcode = 'P0002';
  end if;
  if not public.is_room_member(target, caller)
     and (select count(*) from public.room_members m where m.room_id = target) >= 50 then
    raise exception 'room_full' using errcode = '54000';
  end if;
  insert into public.room_members (room_id, user_id, role)
  values (target, caller, 'member')
  on conflict (room_id, user_id) do nothing;
  return target;
end;
$$;

-- The people in a room: only what a room needs to show (no bio or interests).
-- Empty for anyone who is not in the room.
create or replace function public.list_room_members(p_room_id uuid)
returns table (
  user_id uuid,
  role text,
  joined_at timestamptz,
  username text,
  display_name text,
  avatar_path text
)
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id, m.role, m.joined_at, p.username, p.display_name, p.avatar_path
  from public.room_members m
  join public.profiles p on p.id = m.user_id
  where m.room_id = p_room_id
    and public.is_room_member(p_room_id, (select auth.uid()))
  order by (m.role = 'host') desc, m.joined_at, m.user_id;
$$;

-- Public (non-private) rooms, newest first, with how many people are in each.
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
    and (select auth.uid()) is not null
  order by r.created_at desc
  limit greatest(1, least(coalesce(p_limit, 12), 50));
$$;

revoke all on function public.join_room(uuid) from public, anon, authenticated;
revoke all on function public.join_room_by_code(text) from public, anon, authenticated;
revoke all on function public.list_room_members(uuid) from public, anon, authenticated;
revoke all on function public.list_open_rooms(integer) from public, anon, authenticated;
grant execute on function public.join_room(uuid) to authenticated;
grant execute on function public.join_room_by_code(text) to authenticated;
grant execute on function public.list_room_members(uuid) to authenticated;
grant execute on function public.list_open_rooms(integer) to authenticated;


-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.room_invites enable row level security;
alter table public.room_queue_items enable row level security;
alter table public.room_playback_state enable row level security;

-- Start from nothing, then grant only what each table needs.
revoke all on table public.rooms from anon, authenticated;
revoke all on table public.room_members from anon, authenticated;
revoke all on table public.room_invites from anon, authenticated;
revoke all on table public.room_queue_items from anon, authenticated;
revoke all on table public.room_playback_state from anon, authenticated;

-- rooms ---------------------------------------------------------------------
grant select on public.rooms to authenticated;
grant insert (host_id, name, category, is_private, music_source) on public.rooms to authenticated;
grant update (name) on public.rooms to authenticated;
grant delete on public.rooms to authenticated;

drop policy if exists rooms_select on public.rooms;
create policy rooms_select
  on public.rooms for select
  to authenticated
  using (
    host_id = (select auth.uid())
    or not is_private
    or public.is_room_member(id, (select auth.uid()))
  );

drop policy if exists rooms_insert_own on public.rooms;
create policy rooms_insert_own
  on public.rooms for insert
  to authenticated
  with check (host_id = (select auth.uid()));

drop policy if exists rooms_update_host on public.rooms;
create policy rooms_update_host
  on public.rooms for update
  to authenticated
  using (host_id = (select auth.uid()))
  with check (host_id = (select auth.uid()));

drop policy if exists rooms_delete_host on public.rooms;
create policy rooms_delete_host
  on public.rooms for delete
  to authenticated
  using (host_id = (select auth.uid()));

-- room_members --------------------------------------------------------------
-- No insert or update grant: people join through join_room / join_room_by_code,
-- and the host's own row is made by the new-room trigger.
grant select on public.room_members to authenticated;
grant delete on public.room_members to authenticated;

drop policy if exists room_members_select on public.room_members;
create policy room_members_select
  on public.room_members for select
  to authenticated
  using (public.is_room_member(room_id, (select auth.uid())));

-- Leave a room yourself (the host cannot), or the host removes someone else.
drop policy if exists room_members_delete on public.room_members;
create policy room_members_delete
  on public.room_members for delete
  to authenticated
  using (
    role <> 'host'
    and (
      user_id = (select auth.uid())
      or public.room_role(room_id, (select auth.uid())) = 'host'
    )
  );

-- room_invites --------------------------------------------------------------
grant select on public.room_invites to authenticated;

drop policy if exists room_invites_select_managers on public.room_invites;
create policy room_invites_select_managers
  on public.room_invites for select
  to authenticated
  using (public.is_room_manager(room_id, (select auth.uid())));

-- room_queue_items ----------------------------------------------------------
grant select on public.room_queue_items to authenticated;
grant insert (room_id, provider, provider_item_id, label, added_by) on public.room_queue_items to authenticated;
grant delete on public.room_queue_items to authenticated;

drop policy if exists room_queue_items_select on public.room_queue_items;
create policy room_queue_items_select
  on public.room_queue_items for select
  to authenticated
  using (public.is_room_member(room_id, (select auth.uid())));

drop policy if exists room_queue_items_insert on public.room_queue_items;
create policy room_queue_items_insert
  on public.room_queue_items for insert
  to authenticated
  with check (
    added_by = (select auth.uid())
    and public.is_room_member(room_id, (select auth.uid()))
  );

-- Remove your own item, or any item if you run the room.
drop policy if exists room_queue_items_delete on public.room_queue_items;
create policy room_queue_items_delete
  on public.room_queue_items for delete
  to authenticated
  using (
    added_by = (select auth.uid())
    or public.is_room_manager(room_id, (select auth.uid()))
  );

-- room_playback_state -------------------------------------------------------
-- Members can read it. Only the host and co-hosts can change it, and only
-- these columns (the room, the source and the clock stamp rules are guarded by
-- guard_playback_update above). There is no insert or delete grant.
grant select on public.room_playback_state to authenticated;
grant update (revision, queue_item_id, provider_item_id, status, position_ms, anchor_server_time_ms, updated_by)
  on public.room_playback_state to authenticated;

drop policy if exists room_playback_state_select on public.room_playback_state;
create policy room_playback_state_select
  on public.room_playback_state for select
  to authenticated
  using (public.is_room_member(room_id, (select auth.uid())));

drop policy if exists room_playback_state_update_managers on public.room_playback_state;
create policy room_playback_state_update_managers
  on public.room_playback_state for update
  to authenticated
  using (public.is_room_manager(room_id, (select auth.uid())))
  with check (public.is_room_manager(room_id, (select auth.uid())));


-- -----------------------------------------------------------------------------
-- Live updates (Supabase Realtime Broadcast, private channels)
-- -----------------------------------------------------------------------------
-- After a change, the database sends the changed row to the channel
-- "room:<room id>". Members receive it; nobody else can, and nobody can SEND
-- on the channel from a browser (there is no insert policy on realtime.messages).
--
-- A failure to broadcast must never undo the change itself, so errors are
-- swallowed. The app also re-reads the state, so a missed message only delays
-- an update. Nothing in these messages is audio or provider data.
create or replace function public.broadcast_room_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid;
begin
  if tg_op = 'DELETE' then
    target := old.room_id;
  else
    target := new.room_id;
  end if;

  begin
    perform realtime.broadcast_changes(
      'room:' || target::text,
      tg_op,
      tg_op,
      tg_table_name,
      tg_table_schema,
      new,
      old
    );
  exception when others then
    null;
  end;
  return null;
end;
$$;
revoke all on function public.broadcast_room_change() from public, anon, authenticated;

drop trigger if exists room_playback_state_broadcast on public.room_playback_state;
create trigger room_playback_state_broadcast
  after insert or update on public.room_playback_state
  for each row execute function public.broadcast_room_change();

drop trigger if exists room_queue_items_broadcast on public.room_queue_items;
create trigger room_queue_items_broadcast
  after insert or delete on public.room_queue_items
  for each row execute function public.broadcast_room_change();

drop trigger if exists room_members_broadcast on public.room_members;
create trigger room_members_broadcast
  after insert or delete on public.room_members
  for each row execute function public.broadcast_room_change();

-- "room:<uuid>" -> uuid, or null for any other topic.
create or replace function public.room_id_from_topic(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic ~ '^room:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substr(p_topic, 6)::uuid
    else null
  end;
$$;
revoke all on function public.room_id_from_topic(text) from public, anon;
grant execute on function public.room_id_from_topic(text) to authenticated, service_role;

-- Only members may receive messages on their room's channel. The policy is
-- skipped (with a notice) on a database that has no Realtime schema.
do $realtime$
begin
  if to_regclass('realtime.messages') is null then
    raise notice 'realtime.messages not found: Realtime policy skipped.';
  else
    execute 'drop policy if exists room_members_receive_broadcasts on realtime.messages';
    execute $policy$
      create policy room_members_receive_broadcasts
        on realtime.messages for select
        to authenticated
        using (
          realtime.messages.extension = 'broadcast'
          and public.is_room_member(
            public.room_id_from_topic((select realtime.topic())),
            (select auth.uid())
          )
        )
    $policy$;
  end if;
end
$realtime$;
