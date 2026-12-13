-- =============================================================================
-- SONORA migration 5: saved albums and followed artists
-- =============================================================================
-- Creates:
--   * public.user_saved_albums      a member's saved albums (provider + album id)
--   * public.user_followed_artists  a member's followed artists (provider + artist id)
--   * a limit of 2000 saved albums and 2000 followed artists per member
--
-- Safe to run more than once (idempotent). Nothing here deletes or rewrites
-- existing data, and it does not touch profiles, rooms, liked songs or playlists.
-- It does NOT need migrations 3 or 4: it only needs the accounts from migration 1.
--
-- Music rules this schema enforces (docs/MUSIC_SOURCES.md, docs/MUSIC_DISCOVERY.md):
--   * ONLY the provider's own id is stored: no name, artist, cover, release date
--     or track list. Spotify's terms forbid keeping copies of its content, so
--     SONORA keeps the id and reads the details live when it needs to show them
--     (the same rule as liked songs and playlists);
--   * an id must have the right shape for its provider, so a row can never carry
--     free text. Only Spotify has albums and artists today (YouTube has none and
--     SONORA Music is not open yet); a later migration widens the provider check
--     when another source gets them;
--   * a member can read, add and remove ONLY their own rows. There is no policy
--     that lets anyone else read them: what you follow and save is private;
--   * saving here does NOT change the member's Spotify account. These are
--     SONORA's own lists.
--   * no audio, token or provider credential is stored here.
--
-- Same rules as migrations 1 to 4: RLS on in the same migration that creates a
-- table, policies per operation and role, narrow explicit grants, and elevated
-- functions that set search_path = '' and use schema-qualified names.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- Saved albums
-- -----------------------------------------------------------------------------
create table if not exists public.user_saved_albums (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  -- The provider's own album id. Nothing else.
  provider_album_id text not null,
  created_at timestamptz not null default now(),

  constraint user_saved_albums_provider_valid check (provider in ('spotify')),
  constraint user_saved_albums_id_format check (
    provider = 'spotify' and provider_album_id ~ '^[A-Za-z0-9]{22}$'
  ),
  -- Saving the same album twice is one saved album.
  constraint user_saved_albums_unique unique (user_id, provider, provider_album_id)
);

comment on table public.user_saved_albums is
  'A member''s saved albums: provider and provider album id only. Details are read live from the provider.';

-- "Newest first" for one member, and counting them.
create index if not exists user_saved_albums_list_idx
  on public.user_saved_albums (user_id, created_at desc, id desc);


-- -----------------------------------------------------------------------------
-- Followed artists
-- -----------------------------------------------------------------------------
create table if not exists public.user_followed_artists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  -- The provider's own artist id. Nothing else.
  provider_artist_id text not null,
  created_at timestamptz not null default now(),

  constraint user_followed_artists_provider_valid check (provider in ('spotify')),
  constraint user_followed_artists_id_format check (
    provider = 'spotify' and provider_artist_id ~ '^[A-Za-z0-9]{22}$'
  ),
  constraint user_followed_artists_unique unique (user_id, provider, provider_artist_id)
);

comment on table public.user_followed_artists is
  'A member''s followed artists: provider and provider artist id only. Details are read live from the provider.';

create index if not exists user_followed_artists_list_idx
  on public.user_followed_artists (user_id, created_at desc, id desc);


-- -----------------------------------------------------------------------------
-- Limits
-- -----------------------------------------------------------------------------
-- At most 2000 of each per member, so one account cannot grow the tables without
-- bound. Nothing is dropped: the new one is refused with a clear code.
create or replace function public.limit_saved_albums()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.user_saved_albums where user_id = new.user_id) >= 2000 then
    raise exception 'too_many_saved_albums' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.limit_saved_albums() from public, anon, authenticated;

drop trigger if exists limit_saved_albums on public.user_saved_albums;
create trigger limit_saved_albums
  before insert on public.user_saved_albums
  for each row execute function public.limit_saved_albums();

create or replace function public.limit_followed_artists()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.user_followed_artists where user_id = new.user_id) >= 2000 then
    raise exception 'too_many_followed_artists' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.limit_followed_artists() from public, anon, authenticated;

drop trigger if exists limit_followed_artists on public.user_followed_artists;
create trigger limit_followed_artists
  before insert on public.user_followed_artists
  for each row execute function public.limit_followed_artists();


-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.user_saved_albums enable row level security;
alter table public.user_followed_artists enable row level security;

-- Start from nothing, then grant only what each table needs.
revoke all on table public.user_saved_albums from anon, authenticated;
revoke all on table public.user_followed_artists from anon, authenticated;

-- Read, add and remove your own. There is no update grant: an album is saved or
-- it is not; an artist is followed or not.
grant select on public.user_saved_albums to authenticated;
grant insert (user_id, provider, provider_album_id) on public.user_saved_albums to authenticated;
grant delete on public.user_saved_albums to authenticated;

drop policy if exists user_saved_albums_select_own on public.user_saved_albums;
create policy user_saved_albums_select_own
  on public.user_saved_albums for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists user_saved_albums_insert_own on public.user_saved_albums;
create policy user_saved_albums_insert_own
  on public.user_saved_albums for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists user_saved_albums_delete_own on public.user_saved_albums;
create policy user_saved_albums_delete_own
  on public.user_saved_albums for delete
  to authenticated
  using (user_id = (select auth.uid()));

grant select on public.user_followed_artists to authenticated;
grant insert (user_id, provider, provider_artist_id) on public.user_followed_artists to authenticated;
grant delete on public.user_followed_artists to authenticated;

drop policy if exists user_followed_artists_select_own on public.user_followed_artists;
create policy user_followed_artists_select_own
  on public.user_followed_artists for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists user_followed_artists_insert_own on public.user_followed_artists;
create policy user_followed_artists_insert_own
  on public.user_followed_artists for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists user_followed_artists_delete_own on public.user_followed_artists;
create policy user_followed_artists_delete_own
  on public.user_followed_artists for delete
  to authenticated
  using (user_id = (select auth.uid()));
