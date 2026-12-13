-- =============================================================================
-- SONORA migration 3: liked songs and recently played
-- =============================================================================
-- Creates:
--   * public.user_liked_tracks     a member's liked songs (provider + track id)
--   * public.user_recently_played  the last 50 tracks a member played in SONORA
--   * a limit of 5000 liked songs per member
--   * public.record_recent_play()  the one way a play is recorded
--
-- Safe to run more than once (idempotent). Nothing here deletes or rewrites
-- existing data, and it does not touch profiles, rooms or the avatars bucket.
--
-- Music rules this schema enforces (docs/MUSIC_SOURCES.md, docs/MUSIC_DISCOVERY.md):
--   * ONLY the provider's own id is stored: no title, artist, album, cover or
--     length. Spotify's terms forbid keeping copies of its content and
--     YouTube's require API data to be refreshed or deleted within 30 days, so
--     SONORA keeps the id and reads the details live when it needs to show
--     them (the same rule as the shared room queue);
--   * a track id must have the right shape for its provider, so a row can
--     never carry free text;
--   * a member can read, add and remove ONLY their own rows. There is no policy
--     that lets anyone else read them: a library is private. (Sharing a
--     collection arrives with playlists, with its own explicit policy.)
--   * no audio, token or provider credential is stored here.
--
-- Same rules as migrations 1 and 2: RLS on in the same migration that creates a
-- table, policies per operation and role, narrow explicit grants, and elevated
-- functions that set search_path = '' and use schema-qualified names.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- Liked songs
-- -----------------------------------------------------------------------------
create table if not exists public.user_liked_tracks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  -- The provider's own id: a Spotify track id or a YouTube video id. Nothing else.
  provider_track_id text not null,
  created_at timestamptz not null default now(),

  constraint user_liked_tracks_provider_valid
    check (provider in ('sonora', 'spotify', 'youtube')),
  constraint user_liked_tracks_id_format check (
    (provider = 'youtube' and provider_track_id ~ '^[A-Za-z0-9_-]{11}$')
    or (provider = 'spotify' and provider_track_id ~ '^[A-Za-z0-9]{22}$')
    or (provider = 'sonora' and provider_track_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  ),
  -- Liking the same song twice is one like.
  constraint user_liked_tracks_unique unique (user_id, provider, provider_track_id)
);

comment on table public.user_liked_tracks is
  'A member''s liked songs: provider and provider track id only. Details are read live from the provider.';

-- "Newest first" and "oldest first" for one member, and counting them.
create index if not exists user_liked_tracks_list_idx
  on public.user_liked_tracks (user_id, created_at desc, id desc);


-- -----------------------------------------------------------------------------
-- Recently played
-- -----------------------------------------------------------------------------
create table if not exists public.user_recently_played (
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  provider_track_id text not null,
  -- Updated each time the same track is played again.
  played_at timestamptz not null default now(),

  primary key (user_id, provider, provider_track_id),
  constraint user_recently_played_provider_valid
    check (provider in ('sonora', 'spotify', 'youtube')),
  constraint user_recently_played_id_format check (
    (provider = 'youtube' and provider_track_id ~ '^[A-Za-z0-9_-]{11}$')
    or (provider = 'spotify' and provider_track_id ~ '^[A-Za-z0-9]{22}$')
    or (provider = 'sonora' and provider_track_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
  )
);

comment on table public.user_recently_played is
  'The last 50 tracks a member played in SONORA: provider and provider track id only.';

create index if not exists user_recently_played_list_idx
  on public.user_recently_played (user_id, played_at desc);


-- -----------------------------------------------------------------------------
-- Limits and the one write path for plays
-- -----------------------------------------------------------------------------
-- At most 5000 liked songs per member, so one account cannot grow the table
-- without bound. Nothing is dropped: the new like is refused with a clear code.
create or replace function public.limit_liked_tracks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.user_liked_tracks where user_id = new.user_id) >= 5000 then
    raise exception 'too_many_liked_tracks' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.limit_liked_tracks() from public, anon, authenticated;

drop trigger if exists limit_liked_tracks on public.user_liked_tracks;
create trigger limit_liked_tracks
  before insert on public.user_liked_tracks
  for each row execute function public.limit_liked_tracks();

-- Records that the signed-in member played a track. Members cannot write the
-- table directly: this function checks the track id (the table's own check does
-- too), updates the time if the track is already listed, ignores a repeat within
-- 10 seconds, and keeps only the newest 50 rows.
create or replace function public.record_recent_play(p_provider text, p_track_id text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  insert into public.user_recently_played as r (user_id, provider, provider_track_id, played_at)
  values (v_user, p_provider, p_track_id, now())
  on conflict (user_id, provider, provider_track_id)
  do update set played_at = now()
  where r.played_at < now() - interval '10 seconds';

  delete from public.user_recently_played stale
  where stale.user_id = v_user
    and (stale.provider, stale.provider_track_id) not in (
      select keep.provider, keep.provider_track_id
      from public.user_recently_played keep
      where keep.user_id = v_user
      order by keep.played_at desc
      limit 50
    );
end;
$$;

revoke all on function public.record_recent_play(text, text) from public, anon, authenticated;
grant execute on function public.record_recent_play(text, text) to authenticated;


-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.user_liked_tracks enable row level security;
alter table public.user_recently_played enable row level security;

-- Start from nothing, then grant only what each table needs.
revoke all on table public.user_liked_tracks from anon, authenticated;
revoke all on table public.user_recently_played from anon, authenticated;

-- user_liked_tracks: read, add and remove your own. There is no update grant:
-- a like is either there or not.
grant select on public.user_liked_tracks to authenticated;
grant insert (user_id, provider, provider_track_id) on public.user_liked_tracks to authenticated;
grant delete on public.user_liked_tracks to authenticated;

drop policy if exists user_liked_tracks_select_own on public.user_liked_tracks;
create policy user_liked_tracks_select_own
  on public.user_liked_tracks for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists user_liked_tracks_insert_own on public.user_liked_tracks;
create policy user_liked_tracks_insert_own
  on public.user_liked_tracks for insert
  to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists user_liked_tracks_delete_own on public.user_liked_tracks;
create policy user_liked_tracks_delete_own
  on public.user_liked_tracks for delete
  to authenticated
  using (user_id = (select auth.uid()));

-- user_recently_played: read and clear your own. Plays are added only through
-- record_recent_play(), so there is no insert or update grant.
grant select on public.user_recently_played to authenticated;
grant delete on public.user_recently_played to authenticated;

drop policy if exists user_recently_played_select_own on public.user_recently_played;
create policy user_recently_played_select_own
  on public.user_recently_played for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists user_recently_played_delete_own on public.user_recently_played;
create policy user_recently_played_delete_own
  on public.user_recently_played for delete
  to authenticated
  using (user_id = (select auth.uid()));
