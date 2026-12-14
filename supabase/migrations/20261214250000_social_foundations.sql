-- =============================================================================
-- SONORA migration 13: social foundations (Phase 10A)
-- =============================================================================
-- Real privacy settings, blocking, following, a profile cover picture and a
-- privacy-aware way to read someone else's profile.
--
-- Creates:
--   * public.user_privacy       who may see a person's profile, favorite artists
--                               and recent plays (no row = the private defaults)
--   * public.user_blocks        who blocked whom
--   * public.user_follows       one-way follows (only people with a public profile)
--   * profiles.cover_path       a cover picture, in its own storage bucket
--   * storage bucket "profile-covers" (public by address like avatars, 2 MB,
--     JPEG / PNG / WebP, a person writes only inside their own folder)
--   * functions the app calls: get_profile, get_my_privacy, set_my_privacy,
--     follow_user, unfollow_user, list_my_follows, block_user, unblock_user,
--     list_blocks
--   * REPLACES one earlier function with the same name and arguments:
--     send_friend_request now refuses a pair where either person blocked the
--     other (with the same "no one has that username" answer as a username that
--     does not exist). Nothing else about it changes.
--
-- Safe to run more than once. It only adds, apart from the one replaced function.
-- Run it AFTER migrations 1 to 12. It needs the friends migration (friendships,
-- are_friends, friend_count) and the messaging migration (chat_take).
--
-- Privacy defaults are the private ones: profile visible to FRIENDS, favorite
-- artists to friends, recent plays to NOBODY, and nobody can be followed until
-- they set their profile to "Everyone".
--
-- Same rules as the earlier migrations: RLS on in the migration that creates a
-- table; browsers get no table rights at all (everything goes through functions
-- that read auth.uid() themselves); elevated functions set search_path = '' and
-- use schema-qualified names; rate limits live in the database.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------
create table if not exists public.user_privacy (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- Who may open the profile page: everyone, friends only, or only the owner.
  profile_visibility text not null default 'friends',
  -- Who sees the favorite-artists list (never wider than the profile itself).
  artists_visibility text not null default 'friends',
  -- Who sees the recently played list (never wider than the profile itself).
  history_visibility text not null default 'nobody',
  updated_at timestamptz not null default now(),
  constraint user_privacy_profile_valid check (profile_visibility in ('everyone', 'friends', 'private')),
  constraint user_privacy_artists_valid check (artists_visibility in ('everyone', 'friends', 'nobody')),
  constraint user_privacy_history_valid check (history_visibility in ('everyone', 'friends', 'nobody'))
);

comment on table public.user_privacy is
  'Who can see what on a profile. No row means the private defaults. Written only by set_my_privacy.';

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint user_blocks_not_self check (blocker_id <> blocked_id)
);

comment on table public.user_blocks is
  'A block, one row per direction. Only the blocker can see their own list; the blocked person is never told.';

-- "Is anyone blocking this person?" is asked from the blocked side too.
create index if not exists user_blocks_blocked_idx on public.user_blocks (blocked_id);

create table if not exists public.user_follows (
  follower_id uuid not null references auth.users (id) on delete cascade,
  followee_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  constraint user_follows_not_self check (follower_id <> followee_id)
);

comment on table public.user_follows is
  'One-way follows. Only people whose profile is set to Everyone can be followed.';

create index if not exists user_follows_followee_idx on public.user_follows (followee_id, created_at desc);

-- Nobody reads or writes these from a browser.
do $lock$
declare
  t text;
begin
  foreach t in array array['user_privacy', 'user_blocks', 'user_follows'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end
$lock$;


-- -----------------------------------------------------------------------------
-- 2. The profile cover picture
-- -----------------------------------------------------------------------------
alter table public.profiles add column if not exists cover_path text;

do $constraints$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_cover_path_in_own_folder') then
    -- A cover can only point at a file inside its own owner's folder.
    alter table public.profiles add constraint profiles_cover_path_in_own_folder
      check (cover_path is null
             or cover_path ~ ('^' || id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$'));
  end if;
end
$constraints$;

-- The owner may change it (the existing row policy already limits this to the
-- owner's own row).
grant update (cover_path) on public.profiles to authenticated;

-- Public on purpose, like profile pictures: a cover is meant to be shown, and
-- files are named with a random id so an address cannot be guessed. Nobody can
-- list the bucket. Storage itself enforces 2 MB and JPEG / PNG / WebP only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'profile-covers',
  'profile-covers',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists profile_covers_insert_own_folder on storage.objects;
create policy profile_covers_insert_own_folder
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'profile-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists profile_covers_select_own_folder on storage.objects;
create policy profile_covers_select_own_folder
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'profile-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists profile_covers_update_own_folder on storage.objects;
create policy profile_covers_update_own_folder
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'profile-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'profile-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists profile_covers_delete_own_folder on storage.objects;
create policy profile_covers_delete_own_folder
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'profile-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );


-- -----------------------------------------------------------------------------
-- 3. Helpers (internal: browsers cannot call them)
-- -----------------------------------------------------------------------------
-- True when either person has blocked the other.
create or replace function public.is_blocked_between(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_blocks b
    where (b.blocker_id = p_a and b.blocked_id = p_b)
       or (b.blocker_id = p_b and b.blocked_id = p_a)
  );
$$;

-- A person's settings, with the private defaults when they never chose any.
create or replace function public.effective_privacy(p_user uuid)
returns table (profile_visibility text, artists_visibility text, history_visibility text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(up.profile_visibility, 'friends'),
         coalesce(up.artists_visibility, 'friends'),
         coalesce(up.history_visibility, 'nobody')
  from (select 1) as one
  left join public.user_privacy up on up.user_id = p_user;
$$;

-- Everyone who is a friend of p_user.
create or replace function public.friend_ids(p_user uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when f.requester_id = p_user then f.addressee_id else f.requester_id end
  from public.friendships f
  where f.status = 'accepted' and (f.requester_id = p_user or f.addressee_id = p_user);
$$;

-- May this viewer see a part of the owner's profile that has this rule?
-- The owner always may; "everyone" and "friends" work as they say; "nobody" and
-- "private" mean only the owner.
create or replace function public.rule_allows(p_rule text, p_owner uuid, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_viewer = p_owner then true
    when p_rule = 'everyone' then true
    when p_rule = 'friends' then public.are_friends(p_owner, p_viewer)
    else false
  end;
$$;

revoke all on function public.is_blocked_between(uuid, uuid) from public, anon, authenticated;
revoke all on function public.effective_privacy(uuid) from public, anon, authenticated;
revoke all on function public.friend_ids(uuid) from public, anon, authenticated;
revoke all on function public.rule_allows(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.is_blocked_between(uuid, uuid) to service_role;
grant execute on function public.effective_privacy(uuid) to service_role;
grant execute on function public.friend_ids(uuid) to service_role;
grant execute on function public.rule_allows(text, uuid, uuid) to service_role;


-- -----------------------------------------------------------------------------
-- 4. Settings
-- -----------------------------------------------------------------------------
create or replace function public.get_my_privacy()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  priv record;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select * into priv from public.effective_privacy(caller);
  return jsonb_build_object(
    'profile_visibility', priv.profile_visibility,
    'artists_visibility', priv.artists_visibility,
    'history_visibility', priv.history_visibility
  );
end;
$$;

-- Saves all three settings at once. Moving the profile away from "everyone"
-- removes the people who follow you but are not your friends: they could not
-- see you any more, so they should not stay on your follower list.
create or replace function public.set_my_privacy(p_profile text, p_artists text, p_history text)
returns jsonb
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
  if p_profile is null or p_profile not in ('everyone', 'friends', 'private')
     or p_artists is null or p_artists not in ('everyone', 'friends', 'nobody')
     or p_history is null or p_history not in ('everyone', 'friends', 'nobody') then
    raise exception 'invalid_privacy' using errcode = '22023';
  end if;
  perform public.chat_take('privacy', 30, 3600);

  insert into public.user_privacy as up (user_id, profile_visibility, artists_visibility, history_visibility, updated_at)
  values (caller, p_profile, p_artists, p_history, now())
  on conflict (user_id) do update
    set profile_visibility = excluded.profile_visibility,
        artists_visibility = excluded.artists_visibility,
        history_visibility = excluded.history_visibility,
        updated_at = now();

  if p_profile <> 'everyone' then
    delete from public.user_follows f
     where f.followee_id = caller
       and not public.are_friends(f.follower_id, caller);
  end if;

  return jsonb_build_object(
    'profile_visibility', p_profile,
    'artists_visibility', p_artists,
    'history_visibility', p_history
  );
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Blocking
-- -----------------------------------------------------------------------------
-- Blocking removes the friendship (or pending request) and any follow in both
-- directions, and from then on neither person can find, follow or ask the other.
create or replace function public.block_user(p_user uuid)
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
  if p_user is null or p_user = caller then
    raise exception 'cannot_block_self' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles p where p.id = p_user) then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  perform public.chat_take('block', 30, 3600);

  if not exists (select 1 from public.user_blocks b where b.blocker_id = caller and b.blocked_id = p_user)
     and (select count(*) from public.user_blocks b where b.blocker_id = caller) >= 200 then
    raise exception 'too_many_blocks' using errcode = '54000';
  end if;

  insert into public.user_blocks (blocker_id, blocked_id) values (caller, p_user)
  on conflict do nothing;

  delete from public.friendships f
   where least(f.requester_id, f.addressee_id) = least(caller, p_user)
     and greatest(f.requester_id, f.addressee_id) = greatest(caller, p_user);
  delete from public.user_follows f
   where (f.follower_id = caller and f.followee_id = p_user)
      or (f.follower_id = p_user and f.followee_id = caller);
end;
$$;

create or replace function public.unblock_user(p_user uuid)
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
  perform public.chat_take('block', 30, 3600);
  delete from public.user_blocks b where b.blocker_id = caller and b.blocked_id = p_user;
end;
$$;

-- Only the people YOU blocked. Nobody can ask who blocked them.
create or replace function public.list_blocks()
returns table (user_id uuid, username text, display_name text, avatar_path text, blocked_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.username, p.display_name, p.avatar_path, b.created_at
  from public.user_blocks b
  join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = (select auth.uid())
  order by b.created_at desc, p.id
  limit 200;
$$;


-- -----------------------------------------------------------------------------
-- 6. Following
-- -----------------------------------------------------------------------------
create or replace function public.follow_user(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  rule text;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_user is null or p_user = caller then
    raise exception 'cannot_follow_self' using errcode = '22023';
  end if;
  -- A person who does not exist, or who is blocked either way, looks the same.
  if not exists (select 1 from public.profiles p where p.id = p_user)
     or public.is_blocked_between(caller, p_user) then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  perform public.chat_take('follow', 120, 3600);

  select e.profile_visibility into rule from public.effective_privacy(p_user) e;
  if rule <> 'everyone' then
    raise exception 'follow_not_allowed' using errcode = '42501';
  end if;

  if not exists (select 1 from public.user_follows f where f.follower_id = caller and f.followee_id = p_user)
     and (select count(*) from public.user_follows f where f.follower_id = caller) >= 500 then
    raise exception 'too_many_follows' using errcode = '54000';
  end if;

  insert into public.user_follows (follower_id, followee_id) values (caller, p_user)
  on conflict do nothing;
end;
$$;

create or replace function public.unfollow_user(p_user uuid)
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
  perform public.chat_take('follow', 120, 3600);
  delete from public.user_follows f where f.follower_id = caller and f.followee_id = p_user;
end;
$$;

-- Your own followers or the people you follow. Nobody else's list.
create or replace function public.list_my_follows(p_kind text)
returns table (user_id uuid, username text, display_name text, avatar_path text, followed_at timestamptz, is_friend boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_kind not in ('followers', 'following') then
    raise exception 'invalid_kind' using errcode = '22023';
  end if;
  return query
    select p.id, p.username, p.display_name, p.avatar_path, f.created_at,
           public.are_friends(caller, p.id)
    from public.user_follows f
    join public.profiles p
      on p.id = case when p_kind = 'followers' then f.follower_id else f.followee_id end
    where case when p_kind = 'followers' then f.followee_id else f.follower_id end = caller
    order by f.created_at desc, p.id
    limit 200;
end;
$$;


-- -----------------------------------------------------------------------------
-- 7. Reading someone's profile (the only way to read another person's)
-- -----------------------------------------------------------------------------
-- Returns null when there is no such person OR either of you blocked the other
-- (the two look the same). Returns a "limited" card (name and picture only)
-- when the owner's settings do not let you in. Otherwise the full profile, with
-- the favorite artists and recent plays only when their own settings allow it.
-- The owner always gets everything, plus their own settings.
create or replace function public.get_profile(p_username text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  target public.profiles%rowtype;
  priv record;
  fr public.friendships%rowtype;
  is_self boolean;
  friend boolean;
  relation text;
  can_view boolean;
  artists jsonb := null;
  recent jsonb := null;
  mutual jsonb;
  mutual_total integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  perform public.chat_take('profile_view', 120, 60);

  select p.* into target
  from public.profiles p
  where p.username = lower(btrim(coalesce(p_username, '')));
  if not found then
    return null;
  end if;

  is_self := target.id = caller;
  if not is_self and public.is_blocked_between(caller, target.id) then
    return null;
  end if;

  select * into priv from public.effective_privacy(target.id);
  friend := (not is_self) and public.are_friends(caller, target.id);

  relation := case when is_self then 'self' when friend then 'friend' else 'none' end;
  if not is_self and not friend then
    select f.* into fr
    from public.friendships f
    where least(f.requester_id, f.addressee_id) = least(caller, target.id)
      and greatest(f.requester_id, f.addressee_id) = greatest(caller, target.id);
    if found then
      relation := case when fr.requester_id = caller then 'pending_out' else 'pending_in' end;
    end if;
  elsif friend then
    select f.* into fr
    from public.friendships f
    where least(f.requester_id, f.addressee_id) = least(caller, target.id)
      and greatest(f.requester_id, f.addressee_id) = greatest(caller, target.id);
  end if;

  can_view := public.rule_allows(priv.profile_visibility, target.id, caller);
  if not can_view then
    return jsonb_build_object(
      'limited', true,
      'id', target.id,
      'username', target.username,
      'display_name', target.display_name,
      'avatar_path', target.avatar_path,
      'relationship', relation,
      'friendship_id', fr.id
    );
  end if;

  if public.rule_allows(priv.artists_visibility, target.id, caller) then
    artists := coalesce((
      select jsonb_agg(a.provider_artist_id order by a.created_at desc, a.id)
      from (
        select u.provider_artist_id, u.created_at, u.id
        from public.user_followed_artists u
        where u.user_id = target.id
        order by u.created_at desc, u.id
        limit 12
      ) a
    ), '[]'::jsonb);
  end if;

  if public.rule_allows(priv.history_visibility, target.id, caller) then
    recent := coalesce((
      select jsonb_agg(jsonb_build_object('provider', r.provider, 'id', r.provider_track_id, 'played_at', r.played_at)
                       order by r.played_at desc)
      from (
        select u.provider, u.provider_track_id, u.played_at
        from public.user_recently_played u
        where u.user_id = target.id
        order by u.played_at desc
        limit 10
      ) r
    ), '[]'::jsonb);
  end if;

  if is_self then
    mutual := '[]'::jsonb;
    mutual_total := 0;
  else
    select count(*) into mutual_total from (
      select public.friend_ids(caller) intersect select public.friend_ids(target.id)
    ) m;
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_path', p.avatar_path)
             order by lower(p.display_name), p.id), '[]'::jsonb)
      into mutual
    from (
      select p2.*
      from public.profiles p2
      where p2.id in (select public.friend_ids(caller) intersect select public.friend_ids(target.id))
      order by lower(p2.display_name), p2.id
      limit 6
    ) p;
  end if;

  return jsonb_build_object(
    'limited', false,
    'id', target.id,
    'username', target.username,
    'display_name', target.display_name,
    'avatar_path', target.avatar_path,
    'cover_path', target.cover_path,
    'bio', target.bio,
    'favorite_genres', to_jsonb(target.favorite_genres),
    'listening_interests', to_jsonb(target.listening_interests),
    'created_at', target.created_at,
    'relationship', relation,
    'friendship_id', fr.id,
    'following', (not is_self) and exists (select 1 from public.user_follows f where f.follower_id = caller and f.followee_id = target.id),
    'followed_by', (not is_self) and exists (select 1 from public.user_follows f where f.follower_id = target.id and f.followee_id = caller),
    'can_follow', (not is_self) and priv.profile_visibility = 'everyone',
    'counts', jsonb_build_object(
      'friends', public.friend_count(target.id),
      'followers', (select count(*) from public.user_follows f where f.followee_id = target.id),
      'following', (select count(*) from public.user_follows f where f.follower_id = target.id)
    ),
    'mutual', jsonb_build_object('count', mutual_total, 'people', mutual),
    'artists', artists,
    'recent', recent,
    'privacy', case when is_self then jsonb_build_object(
      'profile_visibility', priv.profile_visibility,
      'artists_visibility', priv.artists_visibility,
      'history_visibility', priv.history_visibility) else null end
  );
end;
$$;


-- -----------------------------------------------------------------------------
-- 8. Friend requests respect blocks
-- -----------------------------------------------------------------------------
-- The same function as before (same name, same arguments, same answers) with
-- one added check: a blocked pair gets the answer "no one has that username".
create or replace function public.send_friend_request(p_username text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  target uuid;
  existing public.friendships%rowtype;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  select p.id into target
  from public.profiles p
  where p.username = lower(btrim(coalesce(p_username, '')));
  if target is null then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  if target = caller then
    raise exception 'cannot_friend_self' using errcode = '22023';
  end if;
  if public.is_blocked_between(caller, target) then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;

  select f.* into existing
  from public.friendships f
  where least(f.requester_id, f.addressee_id) = least(caller, target)
    and greatest(f.requester_id, f.addressee_id) = greatest(caller, target);

  if found then
    if existing.status = 'accepted' then
      raise exception 'already_friends' using errcode = '23505';
    end if;
    if existing.requester_id = caller then
      raise exception 'already_requested' using errcode = '23505';
    end if;
    -- They asked first: asking back is the same as saying yes.
    if public.friend_count(caller) >= 200 or public.friend_count(target) >= 200 then
      raise exception 'too_many_friends' using errcode = '54000';
    end if;
    update public.friendships
       set status = 'accepted', responded_at = now()
     where id = existing.id;
    return 'accepted';
  end if;

  if (select count(*) from public.friendships f
       where f.requester_id = caller and f.status = 'pending') >= 50 then
    raise exception 'too_many_requests' using errcode = '54000';
  end if;
  if public.friend_count(caller) >= 200 then
    raise exception 'too_many_friends' using errcode = '54000';
  end if;

  insert into public.friendships (requester_id, addressee_id) values (caller, target);
  return 'requested';
end;
$$;


-- -----------------------------------------------------------------------------
-- 9. Who may call what
-- -----------------------------------------------------------------------------
revoke all on function public.get_my_privacy() from public, anon, authenticated;
revoke all on function public.set_my_privacy(text, text, text) from public, anon, authenticated;
revoke all on function public.block_user(uuid) from public, anon, authenticated;
revoke all on function public.unblock_user(uuid) from public, anon, authenticated;
revoke all on function public.list_blocks() from public, anon, authenticated;
revoke all on function public.follow_user(uuid) from public, anon, authenticated;
revoke all on function public.unfollow_user(uuid) from public, anon, authenticated;
revoke all on function public.list_my_follows(text) from public, anon, authenticated;
revoke all on function public.get_profile(text) from public, anon, authenticated;
revoke all on function public.send_friend_request(text) from public, anon, authenticated;

grant execute on function public.get_my_privacy() to authenticated;
grant execute on function public.set_my_privacy(text, text, text) to authenticated;
grant execute on function public.block_user(uuid) to authenticated;
grant execute on function public.unblock_user(uuid) to authenticated;
grant execute on function public.list_blocks() to authenticated;
grant execute on function public.follow_user(uuid) to authenticated;
grant execute on function public.unfollow_user(uuid) to authenticated;
grant execute on function public.list_my_follows(text) to authenticated;
grant execute on function public.get_profile(text) to authenticated;
grant execute on function public.send_friend_request(text) to authenticated;
