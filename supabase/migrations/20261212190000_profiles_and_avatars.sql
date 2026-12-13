-- =============================================================================
-- SONORA migration 1 (Phase 3): profiles and profile pictures
-- =============================================================================
-- Creates:
--   * public.profiles           one row per account (the public face of a user)
--   * triggers                  create the profile when an account is created,
--                               and keep updated_at current
--   * the "avatars" storage bucket and its policies
--
-- Safe to run more than once (idempotent) and safe on a project that already
-- has users: users that exist without a profile get one (see "Backfill").
-- Nothing here deletes or rewrites existing data.
--
-- Email addresses are NOT copied into public tables. They stay in auth.users.
--
-- Rules every table in this project follows (docs/DATABASE_SCHEMA.md):
--   1. Row Level Security is switched on in the same migration that creates the table.
--   2. Policies are written per operation and per role; there is no "allow all".
--   3. Privileges are granted explicitly and as narrowly as possible (new
--      Supabase projects no longer expose new tables to the Data API by default).
--   4. Functions that run with elevated rights set search_path = '' and use
--      schema-qualified names, so they cannot be tricked into using look-alike objects.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- Helper: a list of short text tags (favourite genres, listening interests)
-- -----------------------------------------------------------------------------
-- A CHECK constraint cannot contain a sub-query, so the per-item rule lives in
-- an immutable function. Each tag is 1 to 30 characters with no control characters.
create or replace function public.is_valid_tag_list(tags text[], max_items integer)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select tags is not null
     and cardinality(tags) <= max_items
     and not exists (
       select 1
       from unnest(tags) as tag
       where tag is null
          or char_length(tag) not between 1 and 30
          or tag ~ '[[:cntrl:]]'
     );
$$;

-- Plain helper, not something the API should offer to callers.
revoke all on function public.is_valid_tag_list(text[], integer) from public, anon, authenticated;
grant execute on function public.is_valid_tag_list(text[], integer) to authenticated, service_role;
-- (authenticated needs execute because CHECK constraints run as the writing role.)


-- -----------------------------------------------------------------------------
-- Table: public.profiles
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  -- Same value as the auth user id. Deleting the account deletes the profile.
  id uuid primary key references auth.users (id) on delete cascade,
  -- Lower-case handle. Stored lower-case, so a plain unique index is enough.
  username text not null,
  display_name text not null,
  -- Path inside the "avatars" bucket: <user id>/<random uuid>.<jpg|png|webp>.
  -- Null means "use the generated default avatar".
  avatar_path text,
  bio text,
  favorite_genres text[] not null default '{}',
  listening_interests text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint profiles_username_format
    check (username ~ '^[a-z0-9_]{3,24}$'),
  constraint profiles_display_name_valid
    check (char_length(display_name) between 1 and 40 and display_name !~ '[[:cntrl:]]'),
  constraint profiles_bio_length
    check (bio is null or char_length(bio) <= 160),
  constraint profiles_favorite_genres_valid
    check (public.is_valid_tag_list(favorite_genres, 8)),
  constraint profiles_listening_interests_valid
    check (public.is_valid_tag_list(listening_interests, 8)),
  -- A profile can only point at a file inside its own folder. Without this a
  -- user could set avatar_path to somebody else's picture.
  constraint profiles_avatar_path_in_own_folder
    check (avatar_path is null
           or avatar_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$'))
);

comment on table public.profiles is
  'One row per SONORA account. Created by the on_auth_user_created trigger. No email addresses here.';

-- One account per username.
create unique index if not exists profiles_username_key on public.profiles (username);


-- -----------------------------------------------------------------------------
-- updated_at is maintained by the database, not by the app
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();


-- -----------------------------------------------------------------------------
-- Profile creation when an account is created
-- -----------------------------------------------------------------------------
-- The trigger runs INSIDE the same transaction as the insert into auth.users.
-- Either both rows exist or neither does: if this function raises an error, the
-- sign-up is rolled back and no half-created account is left behind.
--
-- Because a failing trigger blocks sign-ups, the function is written not to
-- fail: bad or missing names fall back to "Listener", and a taken username is
-- retried with a short random suffix, ending in a name derived from the user id
-- (which cannot collide with another user's).
--
-- The display name comes from the sign-up form ("full_name" in the account's
-- metadata). It is user-supplied, so it is cleaned here as well as in the app.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  raw_name text;
  clean_name text;
  base_username text;
  candidate text;
  attempt integer := 0;
begin
  raw_name := coalesce(
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    ''
  );

  -- Remove control characters, collapse runs of spaces, trim, cap at 40.
  clean_name := regexp_replace(raw_name, '[[:cntrl:]]', '', 'g');
  clean_name := regexp_replace(clean_name, '\s+', ' ', 'g');
  clean_name := btrim(left(btrim(clean_name), 40));
  if clean_name = '' then
    clean_name := 'Listener';
  end if;

  -- Username: the name in lower case with anything but a-z, 0-9 and _ squeezed
  -- into single underscores. Too short? Use "listener".
  base_username := lower(regexp_replace(clean_name, '[^a-zA-Z0-9]+', '_', 'g'));
  base_username := btrim(base_username, '_');
  base_username := left(base_username, 17);
  if char_length(base_username) < 3 then
    base_username := 'listener';
  end if;

  candidate := base_username;

  loop
    attempt := attempt + 1;
    begin
      insert into public.profiles (id, username, display_name)
      values (new.id, candidate, clean_name)
      on conflict (id) do nothing; -- never creates a second profile for one account
      exit;
    exception when unique_violation then
      -- The username is taken. Try base_username + a short random suffix;
      -- after a few misses use a name built from the (unique) user id.
      if attempt >= 8 then
        raise;
      elsif attempt >= 5 then
        candidate := 'user_' || left(replace(new.id::text, '-', ''), 12);
      else
        candidate := base_username || '_'
          || substr(md5(random()::text || clock_timestamp()::text || new.id::text), 1, 6);
      end if;
    end;
  end loop;

  return new;
end;
$$;

-- Only the trigger should run this, never an API caller.
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- -----------------------------------------------------------------------------
-- Backfill: give a profile to any account that already exists without one
-- -----------------------------------------------------------------------------
-- Does nothing on a new project. Uses the user-id-based username, which is unique.
insert into public.profiles (id, username, display_name)
select
  u.id,
  'user_' || left(replace(u.id::text, '-', ''), 12),
  coalesce(
    nullif(
      btrim(left(btrim(regexp_replace(coalesce(u.raw_user_meta_data ->> 'full_name', ''), '[[:cntrl:]]', '', 'g')), 40)),
      ''
    ),
    'Listener'
  )
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict do nothing;


-- -----------------------------------------------------------------------------
-- Row Level Security for public.profiles
-- -----------------------------------------------------------------------------
-- With RLS on and no matching policy, a role cannot see or change anything.
alter table public.profiles enable row level security;

-- Phase 3 reads: your own row only. The wider rules (friends, people in the same
-- room) are added with the features that need them, in later migrations. Starting
-- strict means nothing is exposed that has not been designed yet.
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

-- A signed-in user may create a profile only for themselves. The trigger above
-- normally does this; the policy lets the app repair an account that has none.
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

-- Update your own row, and the result must still be your own row.
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- There is deliberately NO delete policy: a profile disappears only when its
-- account is deleted (on delete cascade), never through the API.


-- -----------------------------------------------------------------------------
-- Privileges for public.profiles (least privilege)
-- -----------------------------------------------------------------------------
revoke all on table public.profiles from anon, authenticated;

-- Signed-out visitors get nothing. Signed-in users get exactly these:
grant select on public.profiles to authenticated;
grant insert (id, username, display_name, avatar_path, bio, favorite_genres, listening_interests)
  on public.profiles to authenticated;
-- id, created_at and updated_at can never be changed by a client.
grant update (username, display_name, avatar_path, bio, favorite_genres, listening_interests)
  on public.profiles to authenticated;

-- Server-side jobs using the secret key (none exist yet).
grant select, insert, update, delete on table public.profiles to service_role;


-- -----------------------------------------------------------------------------
-- Storage: the "avatars" bucket
-- -----------------------------------------------------------------------------
-- Public on purpose (docs/TECHNICAL_ARCHITECTURE.md, section 10): a profile
-- picture is meant to be shown to other people, and files are named with a
-- random id, so the address cannot be guessed. Anyone with an exact address can
-- view that one picture; nobody can list the bucket (see the select policy).
-- Limits are enforced by Storage itself, whatever the client claims:
-- 2 MB, and only JPEG, PNG or WebP. SVG and GIF are refused on purpose.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avatars',
  'avatars',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Every rule below says the same thing: the first folder in the file's path must
-- be the signed-in user's own id. The id comes from the verified login (the JWT),
-- never from anything the browser sends.

-- Upload into your own folder only.
drop policy if exists avatars_insert_own_folder on storage.objects;
create policy avatars_insert_own_folder
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- See (list, download, check) only your own files. Other people's files are
-- still viewable through their exact public address, but cannot be listed.
drop policy if exists avatars_select_own_folder on storage.objects;
create policy avatars_select_own_folder
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Replace your own files (needed when a file is overwritten in place).
drop policy if exists avatars_update_own_folder on storage.objects;
create policy avatars_update_own_folder
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Delete your own files (the old picture is removed when you pick a new one).
drop policy if exists avatars_delete_own_folder on storage.objects;
create policy avatars_delete_own_folder
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
