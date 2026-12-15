-- =============================================================================
-- SONORA migration 16: the social feed (Phase 10D)
-- =============================================================================
-- A feed of what the people you are connected to really did, written by the
-- database at the moment it happened, filtered by privacy and blocks every time
-- it is read, and never submitted by a browser.
--
-- Creates:
--   * public.activity_events     one row per thing that happened (opened or joined
--                                a PUBLIC room, listened in one, unlocked an
--                                achievement, followed someone). Written only by
--                                database triggers, with a unique "dedupe key" so
--                                the same thing is never recorded twice.
--   * public.activity_reactions  a person's reactions to feed items (the same eight
--                                emoji as chat). One row per person, item and emoji.
--   * user_privacy.activity_visibility   who sees your activity (the fifth privacy
--                                choice; "friends" until you change it)
--   * functions the app calls: get_feed, get_listening_now,
--     toggle_activity_reaction, hide_my_activity
--   * triggers that record an event when the real thing happens. A failure in a
--     trigger is swallowed: it can NEVER undo or block the real action.
--   * a private live channel per person, "feed:<user id>", used only to say
--     "something new may be waiting" (it carries no details).
--
-- Rules that hold everywhere:
--   * A PRIVATE room never creates an event, and is never named in anyone's feed
--     or "listening now". (A public room that is later closed or made private
--     disappears from the feed too: this is checked again on every read.)
--   * You see events only from yourself, your friends and the people you follow,
--     and only if THEIR privacy allows you (their profile AND their activity choice,
--     and for an achievement also the achievements choice), and neither of you has
--     blocked the other.
--   * At most 40 new events per person per hour (the rest are not recorded).
--
-- REPLACES earlier functions (same names; set_my_privacy gains one optional last
-- argument, so every old call still works):
--   * effective_privacy, get_my_privacy, set_my_privacy   (the fifth privacy choice)
--   * achievement_progress      (Community Star now also counts reactions on your feed items)
-- Also changes the wording of the Community Star achievement.
--
-- Run it after migrations 1 to 15. Safe to run twice.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. The fifth privacy choice: who sees your activity
-- -----------------------------------------------------------------------------
alter table public.user_privacy add column if not exists activity_visibility text not null default 'friends';

do $constraints$
begin
  if not exists (select 1 from pg_constraint where conname = 'user_privacy_activity_valid') then
    alter table public.user_privacy add constraint user_privacy_activity_valid
      check (activity_visibility in ('everyone', 'friends', 'nobody'));
  end if;
end
$constraints$;

drop function if exists public.effective_privacy(uuid);
create function public.effective_privacy(p_user uuid)
returns table (profile_visibility text, artists_visibility text, history_visibility text, achievements_visibility text, activity_visibility text)
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(up.profile_visibility, 'friends'),
         coalesce(up.artists_visibility, 'friends'),
         coalesce(up.history_visibility, 'nobody'),
         coalesce(up.achievements_visibility, 'friends'),
         coalesce(up.activity_visibility, 'friends')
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
    'achievements_visibility', priv.achievements_visibility,
    'activity_visibility', priv.activity_visibility
  );
end;
$$;

drop function if exists public.set_my_privacy(text, text, text, text);
create or replace function public.set_my_privacy(p_profile text, p_artists text, p_history text, p_achievements text default null, p_activity text default null)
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
     or (p_achievements is not null and p_achievements not in ('everyone', 'friends', 'nobody'))
     or (p_activity is not null and p_activity not in ('everyone', 'friends', 'nobody')) then
    raise exception 'invalid_privacy' using errcode = '22023';
  end if;
  perform public.chat_take('privacy', 30, 3600);

  insert into public.user_privacy as up (user_id, profile_visibility, artists_visibility, history_visibility, achievements_visibility, activity_visibility, updated_at)
  values (caller, p_profile, p_artists, p_history, coalesce(p_achievements, 'friends'), coalesce(p_activity, 'friends'), now())
  on conflict (user_id) do update
    set profile_visibility = excluded.profile_visibility,
        artists_visibility = excluded.artists_visibility,
        history_visibility = excluded.history_visibility,
        achievements_visibility = coalesce(p_achievements, up.achievements_visibility),
        activity_visibility = coalesce(p_activity, up.activity_visibility),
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
    'achievements_visibility', saved.achievements_visibility,
    'activity_visibility', saved.activity_visibility
  );
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. Tables (shut to browsers: only the functions below touch them)
-- -----------------------------------------------------------------------------
create table if not exists public.activity_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  -- The public room an event is about (room kinds only). Deleting the room removes its events.
  room_id uuid references public.rooms (id) on delete cascade,
  -- The person who was followed ("followed" only).
  target_id uuid references auth.users (id) on delete cascade,
  -- The achievement ("achievement" only).
  code text,
  -- The same thing is recorded once: a room opened, a room joined by a person, a
  -- listening session, an achievement, a follow.
  dedupe_key text not null,
  created_at timestamptz not null default now(),
  -- Set when the person removes it from their feed.
  hidden_at timestamptz,
  constraint activity_events_kind_valid
    check (kind in ('room_opened', 'room_joined', 'room_listened', 'achievement', 'followed')),
  constraint activity_events_shape_valid check (
    (kind in ('room_opened', 'room_joined', 'room_listened') and room_id is not null and target_id is null and code is null)
    or (kind = 'achievement' and code is not null and room_id is null and target_id is null)
    or (kind = 'followed' and target_id is not null and target_id <> actor_id and room_id is null and code is null)
  ),
  constraint activity_events_code_valid check (code is null or code ~ '^[a-z][a-z0-9_]{2,40}$'),
  constraint activity_events_dedupe_valid check (char_length(dedupe_key) between 8 and 120)
);

comment on table public.activity_events is
  'What people did, for the feed: written only by database triggers, once per real thing (dedupe_key). Private rooms never appear here.';

create unique index if not exists activity_events_dedupe_key on public.activity_events (dedupe_key);
create index if not exists activity_events_actor_idx on public.activity_events (actor_id, created_at desc) where hidden_at is null;
create index if not exists activity_events_room_idx on public.activity_events (room_id) where room_id is not null;
create index if not exists activity_events_target_idx on public.activity_events (target_id) where target_id is not null;

create table if not exists public.activity_reactions (
  event_id uuid not null references public.activity_events (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id, emoji),
  constraint activity_reactions_emoji_valid check (public.chat_reaction_allowed(emoji))
);

comment on table public.activity_reactions is
  'Reactions to feed items: one row per person, item and emoji. Written only by toggle_activity_reaction.';

create index if not exists activity_reactions_user_idx on public.activity_reactions (user_id);

do $lock$
declare
  t text;
begin
  foreach t in array array['activity_events', 'activity_reactions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end
$lock$;


-- -----------------------------------------------------------------------------
-- 3. Who may see what (one place; the feed, "listening now", reactions and the
--    live pings all ask it)
-- -----------------------------------------------------------------------------
-- May this viewer see this person's ACTIVITY at all? Yourself always. Otherwise
-- the person must exist, nobody has blocked anybody, and BOTH their profile choice
-- and their activity choice must let the viewer in (the activity choice is never
-- wider than the profile).
create or replace function public.activity_can_see_person(p_actor uuid, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_actor is null or p_viewer is null then false
    when p_viewer = p_actor then exists (select 1 from public.profiles p where p.id = p_actor)
    when not exists (select 1 from public.profiles p where p.id = p_actor) then false
    when public.is_blocked_between(p_actor, p_viewer) then false
    else exists (
      select 1
      from public.effective_privacy(p_actor) e
      where public.rule_allows(e.profile_visibility, p_actor, p_viewer)
        and public.rule_allows(e.activity_visibility, p_actor, p_viewer)
    )
  end;
$$;

-- May this viewer see this one event? The person-level rule above, plus what is
-- true of the event NOW: a room must still be public and open; an achievement
-- also needs the owner's achievements choice; a follow must still exist and the
-- viewer must be allowed to open the followed person's profile.
create or replace function public.activity_event_visible(p_kind text, p_actor uuid, p_room uuid, p_target uuid, p_code text, p_viewer uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.activity_can_see_person(p_actor, p_viewer)
    and case
      when p_kind in ('room_opened', 'room_joined', 'room_listened') then
        p_room is not null
        and exists (select 1 from public.rooms r where r.id = p_room and not r.is_private and r.status = 'open')
      when p_kind = 'achievement' then
        p_code is not null
        and exists (select 1 from public.achievement_definitions d where d.code = p_code and d.active)
        and exists (select 1 from public.effective_privacy(p_actor) e where public.rule_allows(e.achievements_visibility, p_actor, p_viewer))
      when p_kind = 'followed' then
        p_target is not null
        and exists (select 1 from public.user_follows f where f.follower_id = p_actor and f.followee_id = p_target)
        and (
          p_target = p_viewer
          or (
            not public.is_blocked_between(p_target, p_viewer)
            and exists (select 1 from public.effective_privacy(p_target) t where public.rule_allows(t.profile_visibility, p_target, p_viewer))
          )
        )
      else false
    end;
$$;

-- The reactions on one item as one viewer sees them: counts per emoji (people
-- the viewer has blocked, or who blocked them, are left out) and which emoji are theirs.
create or replace function public.activity_reactions_json(p_event uuid, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'reactions', coalesce((
      select jsonb_object_agg(x.emoji, x.n)
      from (
        select r.emoji, count(*) as n
        from public.activity_reactions r
        where r.event_id = p_event
          and (r.user_id = p_viewer or not public.is_blocked_between(p_viewer, r.user_id))
        group by r.emoji
      ) x), '{}'::jsonb),
    'mine', coalesce((
      select jsonb_agg(r.emoji order by r.emoji)
      from public.activity_reactions r
      where r.event_id = p_event and r.user_id = p_viewer), '[]'::jsonb)
  );
$$;


-- -----------------------------------------------------------------------------
-- 4. Recording what happens (only the triggers below call this)
-- -----------------------------------------------------------------------------
-- Records one event once (the dedupe key), and then pokes the people who may see
-- it ("feed:<id>" is each person's own private channel; the poke carries no
-- details, and at most 100 people are poked: everyone else catches up when the
-- page next looks). Nothing here can fail the caller: the triggers swallow errors.
create or replace function public.activity_record(p_actor uuid, p_kind text, p_room uuid, p_target uuid, p_code text, p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  r uuid;
begin
  if p_actor is null then
    return;
  end if;
  -- A person cannot flood the feed: 40 new events an hour, the rest are not recorded.
  if (select count(*) from public.activity_events e where e.actor_id = p_actor and e.created_at > now() - interval '1 hour') >= 40 then
    return;
  end if;

  insert into public.activity_events (actor_id, kind, room_id, target_id, code, dedupe_key)
  values (p_actor, p_kind, p_room, p_target, p_code, p_key)
  on conflict (dedupe_key) do nothing
  returning id into v_id;

  if v_id is null then
    return;
  end if;

  for r in
    select x.uid
    from (
      select fid as uid from public.friend_ids(p_actor) as fid
      union
      select f.follower_id from public.user_follows f where f.followee_id = p_actor
    ) x
    where public.activity_event_visible(p_kind, p_actor, p_room, p_target, p_code, x.uid)
    limit 100
  loop
    perform public.chat_announce('feed:' || r::text, 'feed', jsonb_build_object('kind', 'feed'));
  end loop;
end;
$$;

-- A public room was opened (or a room was made public).
create or replace function public.activity_after_room()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    if not new.is_private and new.status = 'open' then
      perform public.activity_record(new.host_id, 'room_opened', new.id, null, null, 'room_opened:' || new.id::text);
    end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;

-- Someone joined a PUBLIC room (the host's own entry is not a join: room_events does not log it).
create or replace function public.activity_after_room_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    if new.subject_id is not null
       and exists (select 1 from public.rooms r where r.id = new.room_id and not r.is_private and r.status = 'open') then
      perform public.activity_record(new.subject_id, 'room_joined', new.room_id, null, null,
                                     'room_joined:' || new.room_id::text || ':' || new.subject_id::text);
    end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;

-- A listening session in a PUBLIC room reached two minutes of credited time.
create or replace function public.activity_after_listening()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    if new.room_id is not null
       and exists (select 1 from public.rooms r where r.id = new.room_id and not r.is_private and r.status = 'open') then
      perform public.activity_record(new.user_id, 'room_listened', new.room_id, null, null, 'room_listened:' || new.id::text);
    end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;

create or replace function public.activity_after_achievement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.activity_record(new.user_id, 'achievement', null, null, new.code,
                                   'achievement:' || new.user_id::text || ':' || new.code);
  exception when others then
    null;
  end;
  return null;
end;
$$;

create or replace function public.activity_after_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.activity_record(new.follower_id, 'followed', null, new.followee_id, null,
                                   'followed:' || new.follower_id::text || ':' || new.followee_id::text);
  exception when others then
    null;
  end;
  return null;
end;
$$;

drop trigger if exists activity_on_room on public.rooms;
create trigger activity_on_room
  after insert on public.rooms
  for each row execute function public.activity_after_room();

drop trigger if exists activity_on_room_public on public.rooms;
create trigger activity_on_room_public
  after update of is_private on public.rooms
  for each row when (old.is_private and not new.is_private)
  execute function public.activity_after_room();

drop trigger if exists activity_on_room_event on public.room_events;
create trigger activity_on_room_event
  after insert on public.room_events
  for each row when (new.kind = 'joined')
  execute function public.activity_after_room_event();

drop trigger if exists activity_on_listening on public.listening_sessions;
create trigger activity_on_listening
  after update on public.listening_sessions
  for each row when (old.qualified_at is null and new.qualified_at is not null)
  execute function public.activity_after_listening();

drop trigger if exists activity_on_achievement on public.user_achievements;
create trigger activity_on_achievement
  after insert on public.user_achievements
  for each row execute function public.activity_after_achievement();

drop trigger if exists activity_on_follow on public.user_follows;
create trigger activity_on_follow
  after insert on public.user_follows
  for each row execute function public.activity_after_follow();


-- -----------------------------------------------------------------------------
-- 5. Reading the feed
-- -----------------------------------------------------------------------------
-- One page of the feed, newest and most relevant first.
--   * Whose events: yours, your friends' and the people you follow (30 days back).
--   * Filters: all, friends (only your friends), rooms, achievements.
--   * Ranking: the time of the event, plus a head start for closeness: 3 hours for
--     a friend, 1 hour for someone you follow, and 1 more hour when your favourite
--     genres or interests share a word with theirs. Nothing older than 30 days.
--   * Paging: pass back "next" (score and id) to get the following page. The
--     answer is { items: [...], next: {score, id} | null }.
-- Every event is checked against the privacy rules above as it is read.
create or replace function public.get_feed(p_filter text default 'all', p_limit integer default 20, p_cursor_score bigint default null, p_cursor_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  lim integer;
  my_tags text[];
  items jsonb := '[]'::jsonb;
  taken integer := 0;
  more boolean := false;
  last_score bigint;
  last_id uuid;
  ev record;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_filter is null or p_filter not in ('all', 'friends', 'rooms', 'achievements') then
    raise exception 'invalid_filter' using errcode = '22023';
  end if;
  if (p_cursor_score is null) <> (p_cursor_id is null) then
    raise exception 'invalid_cursor' using errcode = '22023';
  end if;
  lim := least(greatest(coalesce(p_limit, 20), 1), 30);
  perform public.chat_take('feed_read', 120, 60);

  select coalesce(array(select lower(t) from unnest(p.favorite_genres || p.listening_interests) as t), '{}'::text[])
    into my_tags
    from public.profiles p
   where p.id = caller;
  my_tags := coalesce(my_tags, '{}'::text[]);

  for ev in
    select e.id, e.kind, e.actor_id, e.room_id, e.target_id, e.code, e.created_at, pe.rank,
           (floor(extract(epoch from e.created_at))::bigint
            + case pe.rank when 1 then 10800 when 2 then 3600 else 0 end
            + case when pe.rank > 0 and exists (
                select 1
                from public.profiles a, unnest(a.favorite_genres || a.listening_interests) as t
                where a.id = e.actor_id and lower(t) = any (my_tags)
              ) then 3600 else 0 end) as score
    from (
      select s.uid, min(s.rank) as rank
      from (
        select caller as uid, 0 as rank
        union all
        select fid, 1 from public.friend_ids(caller) as fid
        union all
        select f.followee_id, 2 from public.user_follows f where f.follower_id = caller
      ) s
      group by s.uid
    ) pe
    join public.activity_events e on e.actor_id = pe.uid
    where e.hidden_at is null
      and e.created_at > now() - interval '30 days'
      and (p_filter = 'all'
           or (p_filter = 'friends' and pe.rank = 1)
           or (p_filter = 'rooms' and e.kind in ('room_opened', 'room_joined', 'room_listened'))
           or (p_filter = 'achievements' and e.kind = 'achievement'))
    order by score desc, e.id desc
  loop
    if p_cursor_score is not null and (ev.score, ev.id) >= (p_cursor_score, p_cursor_id) then
      continue;
    end if;
    if not public.activity_event_visible(ev.kind, ev.actor_id, ev.room_id, ev.target_id, ev.code, caller) then
      continue;
    end if;
    if taken = lim then
      more := true;
      exit;
    end if;
    taken := taken + 1;
    last_score := ev.score;
    last_id := ev.id;
    items := items || jsonb_build_array(
      jsonb_build_object(
        'id', ev.id,
        'kind', ev.kind,
        'created_at', ev.created_at,
        'relationship', case ev.rank when 0 then 'self' when 1 then 'friend' else 'following' end,
        'actor', (select jsonb_build_object('id', a.id, 'username', a.username, 'display_name', a.display_name, 'avatar_path', a.avatar_path)
                  from public.profiles a where a.id = ev.actor_id),
        'room', case when ev.room_id is null then null else (
                  select jsonb_build_object('id', r.id, 'name', r.name, 'category', r.category, 'music_source', r.music_source,
                                            'member_count', (select count(*) from public.room_members m where m.room_id = r.id))
                  from public.rooms r where r.id = ev.room_id) end,
        'target', case when ev.target_id is null then null else (
                  select jsonb_build_object('id', t.id, 'username', t.username, 'display_name', t.display_name, 'avatar_path', t.avatar_path)
                  from public.profiles t where t.id = ev.target_id) end,
        'achievement', case when ev.code is null then null else (
                  select jsonb_build_object('code', d.code, 'name', d.name, 'category', d.category, 'rarity', d.rarity)
                  from public.achievement_definitions d where d.code = ev.code) end
      ) || public.activity_reactions_json(ev.id, caller)
    );
  end loop;

  return jsonb_build_object(
    'items', items,
    'next', case when more then jsonb_build_object('score', last_score, 'id', last_id) else null end
  );
end;
$$;

-- Friends and people you follow who are listening RIGHT NOW in a public room:
-- a heartbeat in the last 75 seconds, the last one good (page visible, playing),
-- and their activity choice lets you in. Never a private room, never yourself,
-- never someone blocked. Shows the room, not the song.
create or replace function public.get_listening_now()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  result jsonb;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  perform public.chat_take('feed_now', 60, 60);

  select coalesce(jsonb_agg(x.obj order by x.last_beat_at desc), '[]'::jsonb)
    into result
  from (
    select s.last_beat_at,
           jsonb_build_object(
             'user', jsonb_build_object('id', a.id, 'username', a.username, 'display_name', a.display_name, 'avatar_path', a.avatar_path),
             'relationship', case when public.are_friends(caller, s.user_id) then 'friend' else 'following' end,
             'room', jsonb_build_object('id', r.id, 'name', r.name, 'category', r.category, 'music_source', r.music_source,
                                        'member_count', (select count(*) from public.room_members m where m.room_id = r.id)),
             'since', s.started_at
           ) as obj
    from public.listening_sessions s
    join public.rooms r on r.id = s.room_id and not r.is_private and r.status = 'open'
    join public.profiles a on a.id = s.user_id
    where s.last_ok
      and s.last_beat_at > now() - interval '75 seconds'
      and s.user_id <> caller
      and (public.are_friends(caller, s.user_id)
           or exists (select 1 from public.user_follows uf where uf.follower_id = caller and uf.followee_id = s.user_id))
      and public.activity_can_see_person(s.user_id, caller)
    order by s.last_beat_at desc
    limit 20
  ) x;

  return result;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Reacting to and removing feed items
-- -----------------------------------------------------------------------------
-- Adds your reaction, or takes it away if you already gave it. You can only react
-- to something you can see; anything else looks like "not found". Returns the
-- item's reactions as you now see them.
create or replace function public.toggle_activity_reaction(p_event uuid, p_emoji text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  ev record;
  removed integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_emoji is null or not public.chat_reaction_allowed(p_emoji) then
    raise exception 'invalid_emoji' using errcode = '22023';
  end if;
  perform public.chat_take('feed_react', 120, 60);

  select e.id, e.kind, e.actor_id, e.room_id, e.target_id, e.code into ev
    from public.activity_events e
   where e.id = p_event and e.hidden_at is null;
  if not found then
    raise exception 'event_not_found' using errcode = 'P0002';
  end if;
  -- Only items that could be in your feed: your own, your friends' and those of people you follow.
  if not (ev.actor_id = caller
          or public.are_friends(caller, ev.actor_id)
          or exists (select 1 from public.user_follows f where f.follower_id = caller and f.followee_id = ev.actor_id)) then
    raise exception 'event_not_found' using errcode = 'P0002';
  end if;
  if not public.activity_event_visible(ev.kind, ev.actor_id, ev.room_id, ev.target_id, ev.code, caller) then
    raise exception 'event_not_found' using errcode = 'P0002';
  end if;

  delete from public.activity_reactions r
   where r.event_id = p_event and r.user_id = caller and r.emoji = p_emoji;
  get diagnostics removed = row_count;
  if removed = 0 then
    insert into public.activity_reactions (event_id, user_id, emoji) values (p_event, caller, p_emoji)
    on conflict do nothing;
  end if;

  return jsonb_build_object('id', p_event) || public.activity_reactions_json(p_event, caller);
end;
$$;

-- Removes one of YOUR items from the feed (for everyone). It stays recorded, so
-- the same thing is not posted again.
create or replace function public.hide_my_activity(p_event uuid)
returns void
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
  perform public.chat_take('feed_hide', 60, 3600);
  update public.activity_events e
     set hidden_at = now()
   where e.id = p_event and e.actor_id = caller and e.hidden_at is null;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'event_not_found' using errcode = 'P0002';
  end if;
end;
$$;


-- -----------------------------------------------------------------------------
-- 7. Community Star now also counts reactions on your feed items
-- -----------------------------------------------------------------------------
-- Same rule as before, over both kinds of item together: 50 reactions from other
-- people, one per person and item, at most 10 from any one person in all, never
-- from someone blocked, never your own, never on a deleted message or a removed item.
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
        select u.user_id, count(distinct u.item) as n
        from (
          select r.user_id, r.message_id::text as item
          from public.message_reactions r
          join public.messages m on m.id = r.message_id
          where m.sender_id = p_user and r.user_id <> p_user and m.deleted_at is null
            and not public.is_blocked_between(p_user, r.user_id)
          union all
          select r.user_id, r.event_id::text as item
          from public.activity_reactions r
          join public.activity_events e on e.id = r.event_id
          where e.actor_id = p_user and r.user_id <> p_user and e.hidden_at is null
            and not public.is_blocked_between(p_user, r.user_id)
        ) u
        group by u.user_id
      ) c)
    else 0
  end)::integer;
$$;

update public.achievement_definitions
   set description = 'Receive 50 reactions on your messages and feed posts from other people (at most 10 from any one person).'
 where code = 'community_star';

create or replace function public.achv_after_activity_reaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  author uuid;
begin
  begin
    select e.actor_id into author from public.activity_events e where e.id = new.event_id;
    if author is not null and author <> new.user_id then
      perform public.evaluate_achievements(author, array['reactions_received']);
    end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;

drop trigger if exists achievements_on_activity_reaction on public.activity_reactions;
create trigger achievements_on_activity_reaction
  after insert on public.activity_reactions
  for each row execute function public.achv_after_activity_reaction();


-- -----------------------------------------------------------------------------
-- 8. Who may receive what on the live channel
-- -----------------------------------------------------------------------------
-- "feed:<user id>" is one person's own private channel. Only that person may
-- receive on it, browsers cannot send on it (there is no insert policy), and
-- the message carries no details: it only says "look again".
create or replace function public.feed_id_from_topic(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic ~ '^feed:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substr(p_topic, 6)::uuid
    else null
  end;
$$;

revoke all on function public.feed_id_from_topic(text) from public, anon;
grant execute on function public.feed_id_from_topic(text) to authenticated, service_role;

do $realtime$
begin
  if to_regclass('realtime.messages') is null then
    raise notice 'realtime.messages not found: feed policy skipped.';
  else
    execute 'drop policy if exists feed_owner_receives on realtime.messages';
    execute $policy$
      create policy feed_owner_receives
        on realtime.messages for select
        to authenticated
        using (
          realtime.messages.extension = 'broadcast'
          and public.feed_id_from_topic((select realtime.topic())) = (select auth.uid())
        )
    $policy$;
  end if;
end
$realtime$;


-- -----------------------------------------------------------------------------
-- 9. Who may call what
-- -----------------------------------------------------------------------------
revoke all on function public.effective_privacy(uuid) from public, anon, authenticated;
revoke all on function public.get_my_privacy() from public, anon, authenticated;
revoke all on function public.set_my_privacy(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.achievement_progress(uuid, text) from public, anon, authenticated;
revoke all on function public.activity_can_see_person(uuid, uuid) from public, anon, authenticated;
revoke all on function public.activity_event_visible(text, uuid, uuid, uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.activity_reactions_json(uuid, uuid) from public, anon, authenticated;
revoke all on function public.activity_record(uuid, text, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.activity_after_room() from public, anon, authenticated;
revoke all on function public.activity_after_room_event() from public, anon, authenticated;
revoke all on function public.activity_after_listening() from public, anon, authenticated;
revoke all on function public.activity_after_achievement() from public, anon, authenticated;
revoke all on function public.activity_after_follow() from public, anon, authenticated;
revoke all on function public.achv_after_activity_reaction() from public, anon, authenticated;
revoke all on function public.get_feed(text, integer, bigint, uuid) from public, anon, authenticated;
revoke all on function public.get_listening_now() from public, anon, authenticated;
revoke all on function public.toggle_activity_reaction(uuid, text) from public, anon, authenticated;
revoke all on function public.hide_my_activity(uuid) from public, anon, authenticated;

grant execute on function public.effective_privacy(uuid) to service_role;
grant execute on function public.get_my_privacy() to authenticated;
grant execute on function public.set_my_privacy(text, text, text, text, text) to authenticated;
grant execute on function public.get_feed(text, integer, bigint, uuid) to authenticated;
grant execute on function public.get_listening_now() to authenticated;
grant execute on function public.toggle_activity_reaction(uuid, text) to authenticated;
grant execute on function public.hide_my_activity(uuid) to authenticated;
