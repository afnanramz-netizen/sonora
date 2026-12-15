-- =============================================================================
-- SONORA migration 15: achievements (Phase 10C)
-- =============================================================================
-- A persistent achievement system whose every unlock is decided by the database,
-- from real records, and can never be submitted by anyone.
--
-- Creates:
--   * public.achievement_definitions   what can be earned: name, category, rarity,
--                                      the RULE that measures it, the target. Adding
--                                      an achievement that uses an existing rule is
--                                      one new row.
--   * public.user_achievements         who earned what, when, and whether they have
--                                      seen the reveal. One row per person and
--                                      achievement, so nothing unlocks twice.
--   * public.voice_credit              real time spent in voice with someone else
--                                      (for Voice Pioneer)
--   * user_privacy.achievements_visibility   who sees your badges on your profile
--   * functions the app calls: get_my_achievements, get_unseen_achievements,
--     mark_achievements_seen
--   * triggers that check the right achievements at the moment something real
--     happens (a friendship is accepted, a room is joined or made, a reaction
--     arrives, a listening session qualifies, a voice session qualifies). A failure
--     in a trigger is swallowed: it can NEVER undo or block the real action.
--
-- REPLACES earlier functions (same names; set_my_privacy gains one optional last
-- argument, so every old call still works):
--   * effective_privacy, get_my_privacy, set_my_privacy  (the fourth privacy choice)
--   * get_profile                (shows the badges when the owner allows it)
--   * voice_heartbeat            (same answer as before; also counts voice time)
--
-- Safe to run more than once. Run it AFTER migrations 1 to 14. The eight starting
-- achievements are seeded below.
--
-- THE RULES (the database measures all of them; progress is never stored from a
-- browser):
--   first_listen        1 qualifying listening session (2 minutes of credited listening)
--   social_butterfly    5 friends
--   room_explorer       10 different rooms joined (rooms you host do not count)
--   night_owl           3 sessions with at least 20 minutes between 00:00 and 05:00
--   music_companion     10 sessions with at least 2 minutes shared with someone else
--   room_creator        1 room created
--   voice_pioneer       1 voice session with 2 minutes shared with someone else
--   community_star      50 reactions from other people on your messages (one per
--                       person per message, at most 10 from any one person)
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Definitions and who earned what
-- -----------------------------------------------------------------------------
create table if not exists public.achievement_definitions (
  code text primary key,
  name text not null,
  description text not null,
  category text not null,
  rarity text not null,
  -- Which measurement decides it (see achievement_progress).
  rule text not null,
  target integer not null,
  -- What is being counted, for "3 of 5 friends".
  unit text not null,
  sort_order integer not null default 100,
  active boolean not null default true,
  constraint achievement_definitions_code_valid check (code ~ '^[a-z][a-z0-9_]{2,40}$'),
  constraint achievement_definitions_text_valid check (char_length(name) between 1 and 40 and char_length(description) between 1 and 200 and char_length(unit) between 1 and 30),
  constraint achievement_definitions_category_valid check (category in ('listening', 'social', 'rooms', 'voice', 'community')),
  constraint achievement_definitions_rarity_valid check (rarity in ('common', 'uncommon', 'rare', 'epic')),
  constraint achievement_definitions_target_valid check (target between 1 and 100000)
);

comment on table public.achievement_definitions is
  'What can be earned. The rule names the measurement in achievement_progress; a new achievement with an existing rule is one new row.';

create table if not exists public.user_achievements (
  user_id uuid not null references auth.users (id) on delete cascade,
  code text not null references public.achievement_definitions (code) on delete cascade,
  unlocked_at timestamptz not null default now(),
  -- Null until the person has seen the "unlocked" reveal.
  seen_at timestamptz,
  primary key (user_id, code)
);

comment on table public.user_achievements is
  'Who earned what. Written only by evaluate_achievements, once per person and achievement.';

create index if not exists user_achievements_unseen_idx on public.user_achievements (user_id, unlocked_at) where seen_at is null;
create index if not exists user_achievements_recent_idx on public.user_achievements (user_id, unlocked_at desc);

-- Real time in voice with someone else: one row per voice session.
create table if not exists public.voice_credit (
  user_id uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null,
  room_id uuid references public.rooms (id) on delete set null,
  started_at timestamptz not null default now(),
  last_beat_at timestamptz not null default now(),
  -- Was someone else in voice at the last heartbeat? Time is credited only between two such moments.
  last_with_others boolean not null default false,
  shared_seconds integer not null default 0,
  qualified_at timestamptz,
  primary key (user_id, session_id),
  constraint voice_credit_seconds_valid check (shared_seconds >= 0)
);

create index if not exists voice_credit_user_idx on public.voice_credit (user_id, qualified_at);

-- Nobody reads or writes these from a browser.
do $lock$
declare
  t text;
begin
  foreach t in array array['achievement_definitions', 'user_achievements', 'voice_credit'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end
$lock$;

-- The starting eight. Re-running this file refreshes their wording and targets.
insert into public.achievement_definitions (code, name, description, category, rarity, rule, target, unit, sort_order) values
  ('first_listen', 'First Listen', 'Finish your first real listening session: two minutes of music in a room.', 'listening', 'common', 'qualifying_sessions', 1, 'listening session', 10),
  ('social_butterfly', 'Social Butterfly', 'Make five friends.', 'social', 'common', 'friends', 5, 'friends', 20),
  ('room_creator', 'Room Creator', 'Create your first listening room.', 'rooms', 'common', 'rooms_created', 1, 'room created', 30),
  ('room_explorer', 'Room Explorer', 'Join ten different listening rooms.', 'rooms', 'uncommon', 'rooms_joined', 10, 'rooms', 40),
  ('night_owl', 'Night Owl', 'Listen for at least 20 minutes between midnight and 5 am, on three separate occasions.', 'listening', 'uncommon', 'night_sessions', 3, 'late-night sessions', 50),
  ('voice_pioneer', 'Voice Pioneer', 'Talk in a voice chat with someone else for two minutes.', 'voice', 'uncommon', 'voice_sessions', 1, 'voice session', 60),
  ('music_companion', 'Music Companion', 'Listen together with someone else, two minutes at a time, in ten different sessions.', 'listening', 'rare', 'group_sessions', 10, 'group sessions', 70),
  ('community_star', 'Community Star', 'Receive 50 reactions on your messages from other people (at most 10 from any one person).', 'community', 'epic', 'reactions_received', 50, 'reactions', 80)
on conflict (code) do update
  set name = excluded.name,
      description = excluded.description,
      category = excluded.category,
      rarity = excluded.rarity,
      rule = excluded.rule,
      target = excluded.target,
      unit = excluded.unit,
      sort_order = excluded.sort_order;


-- -----------------------------------------------------------------------------
-- 2. The fourth privacy choice, and the badges on a profile
-- -----------------------------------------------------------------------------
alter table public.user_privacy add column if not exists achievements_visibility text not null default 'friends';

do $constraints$
begin
  if not exists (select 1 from pg_constraint where conname = 'user_privacy_achievements_valid') then
    alter table public.user_privacy add constraint user_privacy_achievements_valid
      check (achievements_visibility in ('everyone', 'friends', 'nobody'));
  end if;
end
$constraints$;

-- A person's settings, with the private defaults when they never chose any.
drop function if exists public.effective_privacy(uuid);
create function public.effective_privacy(p_user uuid)
returns table (profile_visibility text, artists_visibility text, history_visibility text, achievements_visibility text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(up.profile_visibility, 'friends'),
         coalesce(up.artists_visibility, 'friends'),
         coalesce(up.history_visibility, 'nobody'),
         coalesce(up.achievements_visibility, 'friends')
  from (select 1) as one
  left join public.user_privacy up on up.user_id = p_user;
$$;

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
    'history_visibility', priv.history_visibility,
    'achievements_visibility', priv.achievements_visibility
  );
end;
$$;

-- Saves the choices. The fourth is optional: leave it out (or null) and it stays
-- as it is, so a call with three values still works exactly as before.
drop function if exists public.set_my_privacy(text, text, text);
create or replace function public.set_my_privacy(p_profile text, p_artists text, p_history text, p_achievements text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  saved record;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_profile is null or p_profile not in ('everyone', 'friends', 'private')
     or p_artists is null or p_artists not in ('everyone', 'friends', 'nobody')
     or p_history is null or p_history not in ('everyone', 'friends', 'nobody')
     or (p_achievements is not null and p_achievements not in ('everyone', 'friends', 'nobody')) then
    raise exception 'invalid_privacy' using errcode = '22023';
  end if;
  perform public.chat_take('privacy', 30, 3600);

  insert into public.user_privacy as up (user_id, profile_visibility, artists_visibility, history_visibility, achievements_visibility, updated_at)
  values (caller, p_profile, p_artists, p_history, coalesce(p_achievements, 'friends'), now())
  on conflict (user_id) do update
    set profile_visibility = excluded.profile_visibility,
        artists_visibility = excluded.artists_visibility,
        history_visibility = excluded.history_visibility,
        achievements_visibility = coalesce(p_achievements, up.achievements_visibility),
        updated_at = now();

  if p_profile <> 'everyone' then
    delete from public.user_follows f
     where f.followee_id = caller
       and not public.are_friends(f.follower_id, caller);
  end if;

  select * into saved from public.effective_privacy(caller);
  return jsonb_build_object(
    'profile_visibility', saved.profile_visibility,
    'artists_visibility', saved.artists_visibility,
    'history_visibility', saved.history_visibility,
    'achievements_visibility', saved.achievements_visibility
  );
end;
$$;

-- Reading someone's profile: as in migration 13, plus the badges when allowed.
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
  ach jsonb := null;
  ach_total integer := 0;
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

  -- The badges: the newest twelve, with their names, only when the owner shares them.
  if public.rule_allows(priv.achievements_visibility, target.id, caller) then
    select count(*) into ach_total
      from public.user_achievements ua
      join public.achievement_definitions d on d.code = ua.code and d.active
     where ua.user_id = target.id;
    ach := coalesce((
      select jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name, 'category', x.category, 'rarity', x.rarity, 'unlocked_at', x.unlocked_at)
                       order by x.unlocked_at desc, x.code)
      from (
        select ua.code, d.name, d.category, d.rarity, ua.unlocked_at
        from public.user_achievements ua
        join public.achievement_definitions d on d.code = ua.code and d.active
        where ua.user_id = target.id
        order by ua.unlocked_at desc, ua.code
        limit 12
      ) x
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
    'achievements', ach,
    'achievement_count', case when ach is null then null else ach_total end,
    'privacy', case when is_self then jsonb_build_object(
      'profile_visibility', priv.profile_visibility,
      'artists_visibility', priv.artists_visibility,
      'history_visibility', priv.history_visibility,
      'achievements_visibility', priv.achievements_visibility) else null end
  );
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. Measuring and unlocking (internal: browsers cannot call these)
-- -----------------------------------------------------------------------------
-- How far a person is on one rule, measured from the real records.
create or replace function public.achievement_progress(p_user uuid, p_rule text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select (case p_rule
    when 'qualifying_sessions' then (
      select count(*) from public.listening_sessions s where s.user_id = p_user and s.qualified_at is not null)
    when 'friends' then public.friend_count(p_user)
    when 'rooms_created' then (
      select count(*) from public.rooms r where r.host_id = p_user)
    when 'rooms_joined' then (
      select count(distinct e.room_id)
      from public.room_events e
      join public.rooms r on r.id = e.room_id
      where e.kind = 'joined' and e.subject_id = p_user and r.host_id <> p_user)
    when 'night_sessions' then (
      select count(*) from public.listening_sessions s where s.user_id = p_user and s.night_seconds >= 1200)
    when 'group_sessions' then (
      select count(*) from public.listening_sessions s where s.user_id = p_user and s.shared_seconds >= 120)
    when 'voice_sessions' then (
      select count(*) from public.voice_credit v where v.user_id = p_user and v.qualified_at is not null)
    when 'reactions_received' then (
      select coalesce(sum(least(c.n, 10)), 0)
      from (
        select r.user_id, count(distinct r.message_id) as n
        from public.message_reactions r
        join public.messages m on m.id = r.message_id
        where m.sender_id = p_user and r.user_id <> p_user and m.deleted_at is null
          and not public.is_blocked_between(p_user, r.user_id)
        group by r.user_id
      ) c)
    else 0
  end)::integer;
$$;

-- Unlocks everything a person has reached (or only the named rules). Returns how
-- many were newly unlocked. An achievement already earned is never touched.
create or replace function public.evaluate_achievements(p_user uuid, p_rules text[] default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  d record;
  made integer := 0;
  n integer;
begin
  for d in
    select ad.code, ad.rule, ad.target
    from public.achievement_definitions ad
    where ad.active
      and (p_rules is null or ad.rule = any (p_rules))
      and not exists (select 1 from public.user_achievements ua where ua.user_id = p_user and ua.code = ad.code)
    order by ad.sort_order, ad.code
  loop
    if public.achievement_progress(p_user, d.rule) >= d.target then
      insert into public.user_achievements (user_id, code) values (p_user, d.code) on conflict do nothing;
      get diagnostics n = row_count;
      made := made + n;
    end if;
  end loop;
  return made;
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Checking at the moment something real happens
-- -----------------------------------------------------------------------------
-- Every trigger function swallows its own errors: the friendship, room, reaction
-- or listening session it follows is never undone or blocked by an achievement.
create or replace function public.achv_after_friendship()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.evaluate_achievements(new.requester_id, array['friends']);
    perform public.evaluate_achievements(new.addressee_id, array['friends']);
  exception when others then
    null;
  end;
  return null;
end;
$$;

create or replace function public.achv_after_room_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    if new.subject_id is not null then
      perform public.evaluate_achievements(new.subject_id, array['rooms_joined']);
    end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;

create or replace function public.achv_after_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.evaluate_achievements(new.host_id, array['rooms_created']);
  exception when others then
    null;
  end;
  return null;
end;
$$;

create or replace function public.achv_after_reaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  author uuid;
begin
  begin
    select m.sender_id into author from public.messages m where m.id = new.message_id;
    if author is not null and author <> new.user_id then
      perform public.evaluate_achievements(author, array['reactions_received']);
    end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;

create or replace function public.achv_after_listening()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.evaluate_achievements(new.user_id, array['qualifying_sessions', 'night_sessions', 'group_sessions']);
  exception when others then
    null;
  end;
  return null;
end;
$$;

create or replace function public.achv_after_voice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.evaluate_achievements(new.user_id, array['voice_sessions']);
  exception when others then
    null;
  end;
  return null;
end;
$$;

drop trigger if exists achievements_on_friendship on public.friendships;
create trigger achievements_on_friendship
  after insert or update of status on public.friendships
  for each row when (new.status = 'accepted')
  execute function public.achv_after_friendship();

drop trigger if exists achievements_on_room_event on public.room_events;
create trigger achievements_on_room_event
  after insert on public.room_events
  for each row when (new.kind = 'joined')
  execute function public.achv_after_room_event();

drop trigger if exists achievements_on_room on public.rooms;
create trigger achievements_on_room
  after insert on public.rooms
  for each row execute function public.achv_after_room();

drop trigger if exists achievements_on_reaction on public.message_reactions;
create trigger achievements_on_reaction
  after insert on public.message_reactions
  for each row execute function public.achv_after_reaction();

drop trigger if exists achievements_on_listening on public.listening_sessions;
create trigger achievements_on_listening
  after update on public.listening_sessions
  for each row
  when (
    (old.qualified_at is null and new.qualified_at is not null)
    or (old.shared_seconds < 120 and new.shared_seconds >= 120)
    or (old.night_seconds < 1200 and new.night_seconds >= 1200)
  )
  execute function public.achv_after_listening();

drop trigger if exists achievements_on_voice on public.voice_credit;
create trigger achievements_on_voice
  after update on public.voice_credit
  for each row when (old.qualified_at is null and new.qualified_at is not null)
  execute function public.achv_after_voice();


-- -----------------------------------------------------------------------------
-- 5. Voice time (for Voice Pioneer)
-- -----------------------------------------------------------------------------
-- Called by voice_heartbeat. Credits only the real time since the previous
-- heartbeat of the same voice session (at most 45 seconds), only when someone
-- else (not blocked) was in voice at BOTH heartbeats. A silence of more than 90
-- seconds credits nothing. The session qualifies at 2 minutes of shared time.
create or replace function public.credit_voice(p_room_id uuid, p_user uuid, p_session uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  vc public.voice_credit%rowtype;
  with_others boolean;
  elapsed integer;
  delta integer := 0;
begin
  with_others := exists (
    select 1 from public.voice_sessions v
    where v.room_id = p_room_id and v.user_id <> p_user
      and v.last_seen_at > now() - interval '45 seconds'
      and not public.is_blocked_between(p_user, v.user_id)
  );

  select c.* into vc from public.voice_credit c where c.user_id = p_user and c.session_id = p_session for update;
  if not found then
    insert into public.voice_credit (user_id, session_id, room_id, last_beat_at, last_with_others)
    values (p_user, p_session, p_room_id, now(), with_others)
    on conflict do nothing;
    return;
  end if;

  elapsed := floor(extract(epoch from (now() - vc.last_beat_at)))::integer;
  if elapsed > 0 and elapsed <= 90 and vc.last_with_others and with_others then
    delta := least(elapsed, 45);
  end if;

  update public.voice_credit
     set last_beat_at = now(),
         last_with_others = with_others,
         shared_seconds = shared_seconds + delta,
         qualified_at = case when qualified_at is null and shared_seconds + delta >= 120 then now() else qualified_at end
   where user_id = p_user and session_id = p_session;
end;
$$;

-- The same function as before (same answer), plus the voice time.
create or replace function public.voice_heartbeat(p_room_id uuid, p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  alive integer;
  pruned boolean;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  update public.voice_sessions
     set last_seen_at = now()
   where room_id = p_room_id and user_id = caller and session_id = p_session_id;
  get diagnostics alive = row_count;
  -- Counting voice time must never get in the way of voice: any failure is ignored.
  if alive > 0 then
    begin
      perform public.credit_voice(p_room_id, caller, p_session_id);
    exception when others then
      null;
    end;
  end if;
  pruned := public.voice_prune(p_room_id);
  if pruned then
    perform public.notify_voice_changed(p_room_id);
  end if;
  return alive > 0;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. What the app calls
-- -----------------------------------------------------------------------------
-- Everything, with your own progress. Also catches up anything already reached
-- (for example friends you made before this existed), then returns it.
create or replace function public.get_my_achievements()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  items jsonb;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  perform public.chat_take('achievements_read', 30, 60);
  perform public.evaluate_achievements(caller);

  select coalesce(jsonb_agg(jsonb_build_object(
           'code', d.code,
           'name', d.name,
           'description', d.description,
           'category', d.category,
           'rarity', d.rarity,
           'target', d.target,
           'unit', d.unit,
           'progress', least(public.achievement_progress(caller, d.rule), d.target),
           'unlocked_at', ua.unlocked_at,
           'seen', ua.seen_at is not null
         ) order by d.sort_order, d.code), '[]'::jsonb)
    into items
  from public.achievement_definitions d
  left join public.user_achievements ua on ua.user_id = caller and ua.code = d.code
  where d.active;

  return jsonb_build_object('items', items);
end;
$$;

-- Unlocks the person has not seen yet (oldest first, at most five at a time).
create or replace function public.get_unseen_achievements()
returns jsonb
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
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'code', x.code, 'name', x.name, 'description', x.description,
             'category', x.category, 'rarity', x.rarity, 'unlocked_at', x.unlocked_at)
             order by x.unlocked_at, x.code)
    from (
      select ua.code, d.name, d.description, d.category, d.rarity, ua.unlocked_at
      from public.user_achievements ua
      join public.achievement_definitions d on d.code = ua.code and d.active
      where ua.user_id = caller and ua.seen_at is null
      order by ua.unlocked_at, ua.code
      limit 5
    ) x
  ), '[]'::jsonb);
end;
$$;

-- "I have seen these": only your own, only once.
create or replace function public.mark_achievements_seen(p_codes text[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  n integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_codes is null or coalesce(array_length(p_codes, 1), 0) > 20 then
    raise exception 'invalid_codes' using errcode = '22023';
  end if;
  perform public.chat_take('achievements_seen', 60, 60);
  update public.user_achievements ua
     set seen_at = now()
   where ua.user_id = caller and ua.code = any (p_codes) and ua.seen_at is null;
  get diagnostics n = row_count;
  return n;
end;
$$;


-- -----------------------------------------------------------------------------
-- 7. Who may call what
-- -----------------------------------------------------------------------------
revoke all on function public.effective_privacy(uuid) from public, anon, authenticated;
revoke all on function public.get_my_privacy() from public, anon, authenticated;
revoke all on function public.set_my_privacy(text, text, text, text) from public, anon, authenticated;
revoke all on function public.get_profile(text) from public, anon, authenticated;
revoke all on function public.voice_heartbeat(uuid, uuid) from public, anon, authenticated;
revoke all on function public.achievement_progress(uuid, text) from public, anon, authenticated;
revoke all on function public.evaluate_achievements(uuid, text[]) from public, anon, authenticated;
revoke all on function public.credit_voice(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.achv_after_friendship() from public, anon, authenticated;
revoke all on function public.achv_after_room_event() from public, anon, authenticated;
revoke all on function public.achv_after_room() from public, anon, authenticated;
revoke all on function public.achv_after_reaction() from public, anon, authenticated;
revoke all on function public.achv_after_listening() from public, anon, authenticated;
revoke all on function public.achv_after_voice() from public, anon, authenticated;
revoke all on function public.get_my_achievements() from public, anon, authenticated;
revoke all on function public.get_unseen_achievements() from public, anon, authenticated;
revoke all on function public.mark_achievements_seen(text[]) from public, anon, authenticated;

grant execute on function public.effective_privacy(uuid) to service_role;
grant execute on function public.get_my_privacy() to authenticated;
grant execute on function public.set_my_privacy(text, text, text, text) to authenticated;
grant execute on function public.get_profile(text) to authenticated;
grant execute on function public.voice_heartbeat(uuid, uuid) to authenticated;
grant execute on function public.get_my_achievements() to authenticated;
grant execute on function public.get_unseen_achievements() to authenticated;
grant execute on function public.mark_achievements_seen(text[]) to authenticated;
