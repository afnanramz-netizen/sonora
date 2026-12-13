-- =============================================================================
-- SONORA migration 4: personal playlists
-- =============================================================================
-- Creates:
--   * public.playlists          a member's playlists (name, description, visibility)
--   * public.playlist_tracks    the songs in a playlist, in order (provider + track id)
--   * limits: 100 playlists per member, 1000 songs per playlist
--   * the only ways to change a playlist's songs: add_playlist_tracks(),
--     move_playlist_track(), remove_playlist_track(), add_liked_to_playlist(),
--     create_playlist_from_liked(), duplicate_playlist()
--   * the only ways to read a playlist that is not yours: get_playlist() and
--     list_playlist_tracks()
--
-- Safe to run more than once (idempotent). Nothing here deletes or rewrites
-- existing data, and it does not touch profiles, rooms, liked songs or the
-- avatars bucket. It needs migrations 1 and 3 to have been run first
-- (migration 3 for the liked-songs functions).
--
-- Music rules this schema enforces (docs/MUSIC_DISCOVERY.md):
--   * ONLY the provider's own id is stored for a song: no title, artist, album,
--     cover or length (Spotify forbids keeping copies of its content, YouTube
--     requires API data to be refreshed or deleted within 30 days). The details
--     are read live whenever a playlist is shown;
--   * a song's id must have the right shape for its provider;
--   * a playlist remembers each song's provider and id, and the order of songs.
--
-- Who can see a playlist:
--   * private   only its owner;
--   * unlisted  anyone SIGNED IN who has the link (the playlist's id, a random
--               128-bit value). It is never listed anywhere and cannot be found
--               by browsing the table: it is readable only through
--               get_playlist() / list_playlist_tracks() with the exact id.
--               Making it private again stops the link working;
--   * public    any signed-in member (policy below), and listed.
--   Only the owner can ever change or delete a playlist or its songs. Nobody who
--   is not signed in can read anything.
--
-- Same rules as migrations 1 to 3: RLS on in the same migration that creates a
-- table, policies per operation and role, narrow explicit grants, and elevated
-- functions that set search_path = '' and use schema-qualified names.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- Playlists
-- -----------------------------------------------------------------------------
create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  -- One short paragraph, or none.
  description text,
  visibility text not null default 'private',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint playlists_name_valid
    check (name = btrim(name) and char_length(name) between 1 and 60 and name !~ '[[:cntrl:]]'),
  constraint playlists_description_valid
    check (description is null or (description = btrim(description) and char_length(description) between 1 and 280 and description !~ '[[:cntrl:]]')),
  constraint playlists_visibility_valid
    check (visibility in ('private', 'unlisted', 'public'))
);

comment on table public.playlists is
  'A member''s playlists. Songs are in playlist_tracks, as provider and provider track id only.';

create index if not exists playlists_owner_idx
  on public.playlists (owner_id, updated_at desc, id);

-- Public playlists, newest activity first (for a future public listing).
create index if not exists playlists_public_idx
  on public.playlists (updated_at desc)
  where visibility = 'public';

drop trigger if exists playlists_set_updated_at on public.playlists;
create trigger playlists_set_updated_at
  before update on public.playlists
  for each row execute function public.set_updated_at();

-- At most 100 playlists per member. The lock makes two quick requests count
-- one after the other.
create or replace function public.limit_playlists()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('playlists:' || new.owner_id::text, 0));
  if (select count(*) from public.playlists where owner_id = new.owner_id) >= 100 then
    raise exception 'too_many_playlists' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.limit_playlists() from public, anon, authenticated;

drop trigger if exists limit_playlists on public.playlists;
create trigger limit_playlists
  before insert on public.playlists
  for each row execute function public.limit_playlists();


-- -----------------------------------------------------------------------------
-- Playlist songs
-- -----------------------------------------------------------------------------
create table if not exists public.playlist_tracks (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists (id) on delete cascade,
  provider text not null,
  -- The provider's own id: a Spotify track id or a YouTube video id. Nothing else.
  provider_track_id text not null,
  -- 1, 2, 3... in play order. Removing a song leaves a gap, which is harmless:
  -- only the order matters.
  position integer not null,
  added_at timestamptz not null default now(),

  constraint playlist_tracks_provider_valid
    check (provider in ('spotify', 'youtube')),
  constraint playlist_tracks_id_format check (
    (provider = 'youtube' and provider_track_id ~ '^[A-Za-z0-9_-]{11}$')
    or (provider = 'spotify' and provider_track_id ~ '^[A-Za-z0-9]{22}$')
  ),
  constraint playlist_tracks_position_valid check (position >= 1),
  -- A song is in a playlist once.
  constraint playlist_tracks_unique_track unique (playlist_id, provider, provider_track_id),
  -- Two songs never share a place. Deferred, so moving a song can shift its
  -- neighbours in one statement.
  constraint playlist_tracks_unique_position unique (playlist_id, position) deferrable initially deferred
);

comment on table public.playlist_tracks is
  'The songs of a playlist in order: provider and provider track id only. Details are read live from the provider.';

create index if not exists playlist_tracks_order_idx
  on public.playlist_tracks (playlist_id, position, id);


-- -----------------------------------------------------------------------------
-- Who may read a playlist (used by the functions below)
-- -----------------------------------------------------------------------------
create or replace function public.playlist_readable(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.playlists p
    where p.id = p_id
      and (select auth.uid()) is not null
      and (p.owner_id = (select auth.uid()) or p.visibility in ('unlisted', 'public'))
  );
$$;

revoke all on function public.playlist_readable(uuid) from public, anon, authenticated;


-- -----------------------------------------------------------------------------
-- Reading a playlist that may not be yours (private / unlisted / public rules)
-- -----------------------------------------------------------------------------
-- One row, or none when the playlist does not exist or is not readable by the
-- caller (the two look the same on purpose). The owner's display name is shown
-- only because the owner made the playlist shareable.
create or replace function public.get_playlist(p_id uuid)
returns table (
  id uuid,
  owner_id uuid,
  owner_name text,
  name text,
  description text,
  visibility text,
  track_count integer,
  created_at timestamptz,
  updated_at timestamptz,
  is_owner boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.owner_id,
    case when p.visibility = 'private' then null else pr.display_name end,
    p.name,
    p.description,
    p.visibility,
    (select count(*)::integer from public.playlist_tracks t where t.playlist_id = p.id),
    p.created_at,
    p.updated_at,
    p.owner_id = (select auth.uid())
  from public.playlists p
  left join public.profiles pr on pr.id = p.owner_id
  where p.id = p_id
    and public.playlist_readable(p.id);
$$;

revoke all on function public.get_playlist(uuid) from public, anon, authenticated;
grant execute on function public.get_playlist(uuid) to authenticated;

-- A page of a readable playlist's songs, in order. `total` is the whole count.
create or replace function public.list_playlist_tracks(p_id uuid, p_offset integer default 0, p_limit integer default 20)
returns table (
  track_id uuid,
  provider text,
  provider_track_id text,
  "position" integer,
  added_at timestamptz,
  total bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.provider, t.provider_track_id, t.position, t.added_at, count(*) over ()
  from public.playlist_tracks t
  where t.playlist_id = p_id
    and public.playlist_readable(p_id)
  order by t.position, t.id
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

revoke all on function public.list_playlist_tracks(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.list_playlist_tracks(uuid, integer, integer) to authenticated;


-- -----------------------------------------------------------------------------
-- Changing a playlist's songs (owner only; all in one transaction each)
-- -----------------------------------------------------------------------------
-- Adds songs to the END of the playlist. `p_providers[i]` goes with `p_ids[i]`.
-- Songs already in the playlist are skipped. Returns how many were added.
create or replace function public.add_playlist_tracks(p_playlist uuid, p_providers text[], p_ids text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_owner uuid;
  v_base integer;
  v_added integer;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  -- The lock makes two quick additions line up one after the other.
  select p.owner_id into v_owner from public.playlists p where p.id = p_playlist for update;
  if v_owner is null or v_owner <> v_user then
    raise exception 'playlist_not_found' using errcode = 'P0002';
  end if;

  if p_providers is null or p_ids is null
     or cardinality(p_providers) <> cardinality(p_ids)
     or cardinality(p_ids) not between 1 and 50 then
    raise exception 'invalid_tracks' using errcode = '22023';
  end if;

  select coalesce(max(t.position), 0) into v_base from public.playlist_tracks t where t.playlist_id = p_playlist;

  with wanted as (
    select distinct on (w.provider, w.id) w.provider, w.id, w.n
    from unnest(p_providers, p_ids) with ordinality as w(provider, id, n)
    order by w.provider, w.id, w.n
  ),
  fresh as (
    select w.provider, w.id, w.n
    from wanted w
    where not exists (
      select 1 from public.playlist_tracks x
      where x.playlist_id = p_playlist and x.provider = w.provider and x.provider_track_id = w.id
    )
  ),
  ins as (
    insert into public.playlist_tracks (playlist_id, provider, provider_track_id, position)
    select p_playlist, f.provider, f.id, v_base + row_number() over (order by f.n)
    from fresh f
    returning 1
  )
  select count(*) into v_added from ins;

  -- Too many: refuse the whole addition (the insert above is undone).
  if (select count(*) from public.playlist_tracks t where t.playlist_id = p_playlist) > 1000 then
    raise exception 'too_many_playlist_tracks' using errcode = 'P0001';
  end if;

  if v_added > 0 then
    update public.playlists set updated_at = now() where id = p_playlist;
  end if;
  return v_added;
end;
$$;

revoke all on function public.add_playlist_tracks(uuid, text[], text[]) from public, anon, authenticated;
grant execute on function public.add_playlist_tracks(uuid, text[], text[]) to authenticated;

-- Moves one song to the place another song holds, shifting the ones between.
-- Works from any page of the list, because it names two songs, not a whole order.
create or replace function public.move_playlist_track(p_playlist uuid, p_track uuid, p_target uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_owner uuid;
  v_from integer;
  v_to integer;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  select p.owner_id into v_owner from public.playlists p where p.id = p_playlist for update;
  if v_owner is null or v_owner <> v_user then
    raise exception 'playlist_not_found' using errcode = 'P0002';
  end if;

  select t.position into v_from from public.playlist_tracks t where t.id = p_track and t.playlist_id = p_playlist;
  select t.position into v_to from public.playlist_tracks t where t.id = p_target and t.playlist_id = p_playlist;
  if v_from is null or v_to is null then
    raise exception 'playlist_track_not_found' using errcode = 'P0002';
  end if;
  if v_from = v_to then
    return;
  end if;

  update public.playlist_tracks t
  set position = case
    when t.id = p_track then v_to
    when v_from < v_to then t.position - 1
    else t.position + 1
  end
  where t.playlist_id = p_playlist
    and (t.id = p_track or t.position between least(v_from, v_to) and greatest(v_from, v_to));

  update public.playlists set updated_at = now() where id = p_playlist;
end;
$$;

revoke all on function public.move_playlist_track(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.move_playlist_track(uuid, uuid, uuid) to authenticated;

-- Removes one song. Returns whether anything was removed.
create or replace function public.remove_playlist_track(p_playlist uuid, p_track uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_owner uuid;
  v_removed integer;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  select p.owner_id into v_owner from public.playlists p where p.id = p_playlist for update;
  if v_owner is null or v_owner <> v_user then
    raise exception 'playlist_not_found' using errcode = 'P0002';
  end if;

  delete from public.playlist_tracks t where t.id = p_track and t.playlist_id = p_playlist;
  get diagnostics v_removed = row_count;
  if v_removed > 0 then
    update public.playlists set updated_at = now() where id = p_playlist;
  end if;
  return v_removed > 0;
end;
$$;

revoke all on function public.remove_playlist_track(uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_playlist_track(uuid, uuid) to authenticated;


-- -----------------------------------------------------------------------------
-- Liked songs into playlists (needs migration 3)
-- -----------------------------------------------------------------------------
-- Copies the caller's liked songs (newest first) onto the end of one of THEIR
-- playlists, up to the 1000-song limit, skipping songs already there.
-- Returns {"added": n, "truncated": true|false}: truncated means some liked songs
-- did not fit.
create or replace function public.add_liked_to_playlist(p_playlist uuid, p_provider text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_owner uuid;
  v_count integer;
  v_base integer;
  v_added integer;
  v_left integer;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_provider is not null and p_provider not in ('spotify', 'youtube') then
    raise exception 'invalid_tracks' using errcode = '22023';
  end if;

  select p.owner_id into v_owner from public.playlists p where p.id = p_playlist for update;
  if v_owner is null or v_owner <> v_user then
    raise exception 'playlist_not_found' using errcode = 'P0002';
  end if;

  select count(*), coalesce(max(t.position), 0) into v_count, v_base
  from public.playlist_tracks t where t.playlist_id = p_playlist;

  with fresh as (
    select l.id, l.provider, l.provider_track_id, l.created_at
    from public.user_liked_tracks l
    where l.user_id = v_user
      and (p_provider is null or l.provider = p_provider)
      and not exists (
        select 1 from public.playlist_tracks x
        where x.playlist_id = p_playlist and x.provider = l.provider and x.provider_track_id = l.provider_track_id
      )
  ),
  chosen as (
    select f.* from fresh f order by f.created_at desc, f.id desc limit greatest(1000 - v_count, 0)
  ),
  ins as (
    insert into public.playlist_tracks (playlist_id, provider, provider_track_id, position)
    select p_playlist, c.provider, c.provider_track_id, v_base + row_number() over (order by c.created_at desc, c.id desc)
    from chosen c
    returning 1
  )
  select count(*) into v_added from ins;

  select count(*) into v_left
  from public.user_liked_tracks l
  where l.user_id = v_user
    and (p_provider is null or l.provider = p_provider)
    and not exists (
      select 1 from public.playlist_tracks x
      where x.playlist_id = p_playlist and x.provider = l.provider and x.provider_track_id = l.provider_track_id
    );

  if v_added > 0 then
    update public.playlists set updated_at = now() where id = p_playlist;
  end if;
  return jsonb_build_object('added', v_added, 'truncated', v_left > 0);
end;
$$;

revoke all on function public.add_liked_to_playlist(uuid, text) from public, anon, authenticated;
grant execute on function public.add_liked_to_playlist(uuid, text) to authenticated;

-- Makes a NEW playlist from the caller's liked songs (a copy as of now, not a
-- live view), with the chosen visibility. This is how Liked Songs are shared.
-- Refuses, and creates nothing, when there are no liked songs to copy.
-- Returns {"id": uuid, "added": n, "truncated": bool}.
create or replace function public.create_playlist_from_liked(p_name text, p_visibility text, p_provider text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_id uuid := gen_random_uuid();
  v_result jsonb;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  insert into public.playlists (id, owner_id, name, description, visibility)
  values (v_id, v_user, p_name, null, p_visibility);

  v_result := public.add_liked_to_playlist(v_id, p_provider);
  if (v_result ->> 'added')::integer = 0 then
    raise exception 'no_liked_tracks' using errcode = 'P0002';
  end if;
  return v_result || jsonb_build_object('id', v_id);
end;
$$;

revoke all on function public.create_playlist_from_liked(text, text, text) from public, anon, authenticated;
grant execute on function public.create_playlist_from_liked(text, text, text) to authenticated;

-- Copies any playlist the caller can read (their own, unlisted or public) into a
-- new PRIVATE playlist of theirs, songs in the same order. Returns the new id.
create or replace function public.duplicate_playlist(p_source uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  v_id uuid := gen_random_uuid();
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not public.playlist_readable(p_source) then
    raise exception 'playlist_not_found' using errcode = 'P0002';
  end if;

  insert into public.playlists (id, owner_id, name, description, visibility)
  select v_id, v_user, p_name, s.description, 'private'
  from public.playlists s where s.id = p_source;

  insert into public.playlist_tracks (playlist_id, provider, provider_track_id, position)
  select v_id, t.provider, t.provider_track_id, row_number() over (order by t.position, t.id)
  from public.playlist_tracks t
  where t.playlist_id = p_source;

  return v_id;
end;
$$;

revoke all on function public.duplicate_playlist(uuid, text) from public, anon, authenticated;
grant execute on function public.duplicate_playlist(uuid, text) to authenticated;


-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.playlists enable row level security;
alter table public.playlist_tracks enable row level security;

-- Start from nothing, then grant only what each table needs.
revoke all on table public.playlists from anon, authenticated;
revoke all on table public.playlist_tracks from anon, authenticated;

-- playlists: read your own and public ones; create, rename and delete your own.
-- The owner and the id can never be changed.
grant select on public.playlists to authenticated;
grant insert (owner_id, name, description, visibility) on public.playlists to authenticated;
grant update (name, description, visibility) on public.playlists to authenticated;
grant delete on public.playlists to authenticated;

drop policy if exists playlists_select_own_or_public on public.playlists;
create policy playlists_select_own_or_public
  on public.playlists for select
  to authenticated
  using (owner_id = (select auth.uid()) or visibility = 'public');

drop policy if exists playlists_insert_own on public.playlists;
create policy playlists_insert_own
  on public.playlists for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

drop policy if exists playlists_update_own on public.playlists;
create policy playlists_update_own
  on public.playlists for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists playlists_delete_own on public.playlists;
create policy playlists_delete_own
  on public.playlists for delete
  to authenticated
  using (owner_id = (select auth.uid()));

-- playlist_tracks: read the songs of a playlist you can read. Songs are added,
-- moved and removed only through the functions above, so there is no insert,
-- update or delete grant.
grant select on public.playlist_tracks to authenticated;

drop policy if exists playlist_tracks_select_readable on public.playlist_tracks;
create policy playlist_tracks_select_readable
  on public.playlist_tracks for select
  to authenticated
  using (
    exists (
      select 1 from public.playlists p
      where p.id = playlist_tracks.playlist_id
        and (p.owner_id = (select auth.uid()) or p.visibility = 'public')
    )
  );
