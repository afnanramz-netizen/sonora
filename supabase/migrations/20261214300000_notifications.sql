-- =============================================================================
-- SONORA migration 18: notifications for the social features (Phase 10F)
-- =============================================================================
-- Puts the new social events into the same real, rolled-up notifications the chat
-- already uses (the bell), with a switch for each, and adds an optional, capped
-- "a room you might like" suggestion.
--
-- New kinds of notification:
--   follow           someone started following you
--   achievement      you unlocked an achievement
--   feed_reaction    someone reacted to something in your feed
--   room_report      someone reported a room you run (WITHOUT saying who)
--   room_join        someone joined your public room
--   recommendation   a public room you might like (opt-in; at most one a day)
--
-- Rules that hold everywhere:
--   * Written only by database triggers (and one function the page presence ping
--     calls); a person can never create, change or forge a notification.
--   * Rolled up: many follows, reactions, joins or reports become ONE unread line
--     with a count (the same "group key" the chat uses), so nobody is spammed.
--   * Each kind has its own switch. Everything is on by default EXCEPT
--     recommendations, which are off until you turn them on.
--   * Nothing is created about yourself, or between two people where either has
--     blocked the other; blocking someone removes their earlier notifications of
--     these new kinds.
--   * A trigger that fails is swallowed: it can NEVER undo or block the follow,
--     unlock, reaction, report or join it follows.
--   * Recommendations: only a PUBLIC, open room with space that you are not in, whose
--     host has no block with you, with a real reason (a friend of yours is in it and
--     lets you see that, or its tags match your favourite genres or interests); never
--     more than one in 24 hours; the same room not again for 30 days; looked for at
--     most once an hour.
--
-- REPLACES earlier functions (same names): list_notifications (more fields),
-- get_notification_preferences and set_notification_preferences (four more optional
-- switches; a call with the old four still works), touch_presence (same, plus the
-- hourly recommendation check).
-- Run it after migrations 1 to 17. Safe to run twice.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Room for the new kinds
-- -----------------------------------------------------------------------------
alter table public.notifications add column if not exists event_id uuid references public.activity_events (id) on delete cascade;
alter table public.notifications add column if not exists subject_room_id uuid references public.rooms (id) on delete cascade;
alter table public.notifications add column if not exists code text;

alter table public.notifications drop constraint if exists notifications_kind;
alter table public.notifications add constraint notifications_kind check (
  kind in ('direct_message', 'room_message', 'mention', 'reaction',
           'follow', 'achievement', 'feed_reaction', 'room_report', 'room_join', 'recommendation')
);

do $constraints$
begin
  if not exists (select 1 from pg_constraint where conname = 'notifications_code_valid') then
    alter table public.notifications add constraint notifications_code_valid
      check (code is null or code ~ '^[a-z][a-z0-9_]{1,40}$');
  end if;
end
$constraints$;

create index if not exists notifications_event_idx on public.notifications (event_id) where event_id is not null;
create index if not exists notifications_subject_room_idx on public.notifications (subject_room_id) where subject_room_id is not null;

alter table public.notification_preferences add column if not exists follows boolean not null default true;
alter table public.notification_preferences add column if not exists achievements boolean not null default true;
alter table public.notification_preferences add column if not exists community boolean not null default true;
-- Room suggestions are opt-in.
alter table public.notification_preferences add column if not exists recommendations boolean not null default false;
-- The last time a suggestion was looked for (at most once an hour).
alter table public.notification_preferences add column if not exists recommend_checked_at timestamptz;


-- -----------------------------------------------------------------------------
-- 2. The switches
-- -----------------------------------------------------------------------------
create or replace function public.get_notification_preferences()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  return coalesce((
    select jsonb_build_object(
      'directMessages', np.direct_messages,
      'roomMessages', np.room_messages,
      'mentions', np.mentions,
      'reactions', np.reactions,
      'follows', np.follows,
      'achievements', np.achievements,
      'community', np.community,
      'recommendations', np.recommendations
    )
    from public.notification_preferences np
    where np.user_id = caller
  ), jsonb_build_object('directMessages', true, 'roomMessages', true, 'mentions', true, 'reactions', true,
                        'follows', true, 'achievements', true, 'community', true, 'recommendations', false));
end;
$$;

-- Change what you want to hear about. A null leaves that one as it is.
drop function if exists public.set_notification_preferences(boolean, boolean, boolean, boolean);
create or replace function public.set_notification_preferences(
  p_direct_messages boolean default null,
  p_room_messages boolean default null,
  p_mentions boolean default null,
  p_reactions boolean default null,
  p_follows boolean default null,
  p_achievements boolean default null,
  p_community boolean default null,
  p_recommendations boolean default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  perform public.chat_take('settings', 60, 60);
  insert into public.notification_preferences as np (user_id, direct_messages, room_messages, mentions, reactions, follows, achievements, community, recommendations)
  values (caller, coalesce(p_direct_messages, true), coalesce(p_room_messages, true), coalesce(p_mentions, true), coalesce(p_reactions, true),
          coalesce(p_follows, true), coalesce(p_achievements, true), coalesce(p_community, true), coalesce(p_recommendations, false))
  on conflict (user_id) do update
    set direct_messages = coalesce(p_direct_messages, np.direct_messages),
        room_messages = coalesce(p_room_messages, np.room_messages),
        mentions = coalesce(p_mentions, np.mentions),
        reactions = coalesce(p_reactions, np.reactions),
        follows = coalesce(p_follows, np.follows),
        achievements = coalesce(p_achievements, np.achievements),
        community = coalesce(p_community, np.community),
        recommendations = coalesce(p_recommendations, np.recommendations),
        updated_at = now();
  return public.get_notification_preferences();
end;
$$;

-- Does this person want this kind? (The chat kinds are decided where they are made.)
create or replace function public.notification_allowed(p_user uuid, p_kind text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_kind
    when 'follow' then coalesce(np.follows, true)
    when 'achievement' then coalesce(np.achievements, true)
    when 'feed_reaction' then coalesce(np.reactions, true)
    when 'room_report' then coalesce(np.community, true)
    when 'room_join' then coalesce(np.community, true)
    when 'recommendation' then coalesce(np.recommendations, false)
    else true
  end
  from (select 1) as one
  left join public.notification_preferences np on np.user_id = p_user;
$$;


-- -----------------------------------------------------------------------------
-- 3. Making one (the only way a new-kind notification is ever written)
-- -----------------------------------------------------------------------------
-- Rolls into the person's unread line for the same group (one line per group until
-- it is read); the count goes up (to at most 999), the latest person and wording are
-- kept, and the line moves to the top. Nothing is made about yourself, between two
-- people who have blocked each other, or for someone who switched the kind off.
create or replace function public.notify_user(
  p_user uuid, p_kind text, p_group_key text, p_actor uuid, p_room uuid, p_event uuid, p_subject_room uuid, p_code text, p_preview text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user is null then
    return;
  end if;
  if p_actor is not null and (p_actor = p_user or public.is_blocked_between(p_actor, p_user)) then
    return;
  end if;
  if not public.notification_allowed(p_user, p_kind) then
    return;
  end if;
  insert into public.notifications as n (user_id, kind, group_key, actor_id, room_id, event_id, subject_room_id, code, preview)
  values (p_user, p_kind, p_group_key, p_actor, p_room, p_event, p_subject_room, p_code, left(coalesce(p_preview, ''), 200))
  on conflict (user_id, group_key) where read_at is null do update
    set count = least(n.count + 1, 999),
        actor_id = excluded.actor_id,
        preview = excluded.preview,
        created_at = now();
  perform public.chat_announce('inbox:' || p_user::text, 'notification', jsonb_build_object('kind', 'notification'));
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. What makes them (triggers; each swallows its own errors)
-- -----------------------------------------------------------------------------
-- Someone followed you. The same person following again within an hour (follow,
-- unfollow, follow...) does not raise another one.
create or replace function public.notify_after_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    if not exists (
      select 1 from public.notifications n
      where n.user_id = new.followee_id and n.kind = 'follow' and n.actor_id = new.follower_id
        and n.created_at > now() - interval '1 hour'
    ) then
      perform public.notify_user(new.followee_id, 'follow', 'follow:' || new.followee_id::text, new.follower_id, null, null, null, null, '');
    end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;

-- You unlocked an achievement (the line carries its name).
create or replace function public.notify_after_achievement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  label text;
begin
  begin
    select d.name into label from public.achievement_definitions d where d.code = new.code;
    perform public.notify_user(new.user_id, 'achievement', 'achievement:' || new.code, null, null, null, null, new.code, coalesce(label, ''));
  exception when others then
    null;
  end;
  return null;
end;
$$;

-- Someone reacted to something in YOUR feed (the line carries the emoji).
create or replace function public.notify_after_feed_reaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  author uuid;
begin
  begin
    select e.actor_id into author from public.activity_events e where e.id = new.event_id and e.hidden_at is null;
    if author is not null then
      perform public.notify_user(author, 'feed_reaction', 'feedreact:' || new.event_id::text, new.user_id, null, new.event_id, null, null, new.emoji);
    end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;

-- Someone reported a room: its host and moderators are told, never by whom. (The
-- line has no person on it at all.)
create or replace function public.notify_after_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r uuid;
begin
  begin
    for r in select m.user_id from public.room_members m where m.room_id = new.room_id and m.role in ('host', 'co_host') loop
      perform public.notify_user(r, 'room_report', 'report:' || new.room_id::text, null, new.room_id, null, null, new.reason, '');
    end loop;
  exception when others then
    null;
  end;
  return null;
end;
$$;

-- Someone joined a PUBLIC room: its host is told (rolled into one line). Joining a
-- room also removes any "you might like this room" line about it.
create or replace function public.notify_after_join()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  room record;
begin
  begin
    if new.subject_id is not null then
      delete from public.notifications n
       where n.user_id = new.subject_id and n.kind = 'recommendation' and n.subject_room_id = new.room_id;
      select r.host_id, r.is_private, r.status into room from public.rooms r where r.id = new.room_id;
      if found and not room.is_private and room.status = 'open' and room.host_id <> new.subject_id then
        perform public.notify_user(room.host_id, 'room_join', 'join:' || new.room_id::text, new.subject_id, new.room_id, null, null, null, '');
      end if;
    end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;

drop trigger if exists notify_on_follow on public.user_follows;
create trigger notify_on_follow
  after insert on public.user_follows
  for each row execute function public.notify_after_follow();

drop trigger if exists notify_on_achievement on public.user_achievements;
create trigger notify_on_achievement
  after insert on public.user_achievements
  for each row execute function public.notify_after_achievement();

drop trigger if exists notify_on_feed_reaction on public.activity_reactions;
create trigger notify_on_feed_reaction
  after insert on public.activity_reactions
  for each row execute function public.notify_after_feed_reaction();

drop trigger if exists notify_on_report on public.room_reports;
create trigger notify_on_report
  after insert on public.room_reports
  for each row execute function public.notify_after_report();

drop trigger if exists notify_on_join on public.room_events;
create trigger notify_on_join
  after insert on public.room_events
  for each row when (new.kind = 'joined')
  execute function public.notify_after_join();


-- -----------------------------------------------------------------------------
-- 5. Keeping them honest (removing lines that stopped being true)
-- -----------------------------------------------------------------------------
-- You removed an item from your feed: the reactions to it are no longer news.
create or replace function public.notify_after_event_hidden()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    delete from public.notifications n where n.event_id = new.id;
  exception when others then
    null;
  end;
  return null;
end;
$$;

-- A room was closed or made private: a suggestion to join it is withdrawn.
create or replace function public.notify_after_room_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    delete from public.notifications n where n.subject_room_id = new.id and n.kind = 'recommendation';
  exception when others then
    null;
  end;
  return null;
end;
$$;

-- One of you blocked the other: the new kinds of notification between you are removed.
create or replace function public.notify_after_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    delete from public.notifications n
     where n.kind in ('follow', 'feed_reaction', 'room_join')
       and ((n.user_id = new.blocker_id and n.actor_id = new.blocked_id)
         or (n.user_id = new.blocked_id and n.actor_id = new.blocker_id));
  exception when others then
    null;
  end;
  return null;
end;
$$;

drop trigger if exists notify_on_event_hidden on public.activity_events;
create trigger notify_on_event_hidden
  after update of hidden_at on public.activity_events
  for each row when (old.hidden_at is null and new.hidden_at is not null)
  execute function public.notify_after_event_hidden();

drop trigger if exists notify_on_room_change on public.rooms;
create trigger notify_on_room_change
  after update of status, is_private on public.rooms
  for each row when (new.status <> 'open' or new.is_private)
  execute function public.notify_after_room_change();

drop trigger if exists notify_on_block on public.user_blocks;
create trigger notify_on_block
  after insert on public.user_blocks
  for each row execute function public.notify_after_block();


-- -----------------------------------------------------------------------------
-- 6. "A room you might like" (opt-in, capped)
-- -----------------------------------------------------------------------------
-- Called by the page's presence ping, so it needs no timer. Does nothing unless the
-- person switched suggestions on; looks at most once an hour; makes at most one a
-- day; never the same room within 30 days. A room qualifies only when it is public,
-- open, has space, the person is not in it, its host has no block with them, AND
-- there is a real reason: a friend of theirs is in it (and lets them see that), or
-- its tags match their favourite genres or interests. Best reason first.
create or replace function public.recommend_room_if_due(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  pref record;
  my_tags text[];
  cand record;
begin
  select np.recommendations, np.recommend_checked_at into pref
    from public.notification_preferences np where np.user_id = p_user;
  if not found or not pref.recommendations then
    return;
  end if;
  if pref.recommend_checked_at is not null and pref.recommend_checked_at > now() - interval '1 hour' then
    return;
  end if;
  update public.notification_preferences np set recommend_checked_at = now() where np.user_id = p_user;

  if exists (
    select 1 from public.notifications n
    where n.user_id = p_user and n.kind = 'recommendation' and n.created_at > now() - interval '24 hours'
  ) then
    return;
  end if;

  select coalesce(array(select lower(t) from unnest(p.favorite_genres || p.listening_interests) as t), '{}'::text[])
    into my_tags
    from public.profiles p where p.id = p_user;
  my_tags := coalesce(my_tags, '{}'::text[]);

  select r.id, fr.n as friends, sh.arr as shared,
         (3 * least(fr.n, 5) + 2 * cardinality(sh.arr)) as score
    into cand
  from public.rooms r
  cross join lateral (
    select count(*)::integer as n
    from public.room_members m
    where m.room_id = r.id
      and public.are_friends(p_user, m.user_id)
      and public.activity_can_see_person(m.user_id, p_user)
  ) fr
  cross join lateral (
    select coalesce(array(select t from unnest(r.tags) as t where t = any (my_tags) order by t limit 3), '{}'::text[]) as arr
  ) sh
  where not r.is_private
    and r.status = 'open'
    and not public.is_room_member(r.id, p_user)
    and (select count(*) from public.room_members m where m.room_id = r.id) < r.max_members
    and not public.is_blocked_between(r.host_id, p_user)
    and not exists (
      select 1 from public.notifications n
      where n.user_id = p_user and n.kind = 'recommendation' and n.subject_room_id = r.id
        and n.created_at > now() - interval '30 days'
    )
    and (fr.n > 0 or cardinality(sh.arr) > 0)
  order by (3 * least(fr.n, 5) + 2 * cardinality(sh.arr)) desc, r.created_at desc, r.id
  limit 1;
  if not found then
    return;
  end if;

  perform public.notify_user(
    p_user, 'recommendation', 'recommend:' || cand.id::text || ':' || to_char(now(), 'YYYYMMDD'), null, null, null, cand.id,
    case when cand.friends > 0 then 'friends' else 'tags' end,
    case
      when cand.friends > 0 then cand.friends::text || case when cand.friends = 1 then ' friend is' else ' friends are' end || ' in this room'
      else array_to_string(cand.shared, ', ')
    end
  );
end;
$$;

-- The page's "I am here" ping: the same as before, and (inside its own safety net)
-- the hourly look for a room suggestion.
create or replace function public.touch_presence()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  insert into public.user_presence as up (user_id, last_seen_at)
  values (caller, now())
  on conflict (user_id) do update set last_seen_at = now()
  where up.last_seen_at < now() - interval '20 seconds';
  begin
    perform public.recommend_room_if_due(caller);
  exception when others then
    null;
  end;
end;
$$;


-- -----------------------------------------------------------------------------
-- 7. The list (more fields)
-- -----------------------------------------------------------------------------
create or replace function public.list_notifications(p_limit integer default 30, p_before timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_result jsonb;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  with page as (
    select n.*
      from public.notifications n
     where n.user_id = caller
       and (p_before is null or n.created_at < p_before)
       and (n.room_id is null or public.is_room_member(n.room_id, caller))
       and (n.conversation_id is null or public.is_conversation_participant(n.conversation_id, caller))
     order by n.created_at desc, n.id
     limit v_limit + 1
  ), kept as (
    select * from page order by created_at desc, id limit v_limit
  )
  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', k.id,
        'kind', k.kind,
        'count', k.count,
        'preview', k.preview,
        'createdAt', k.created_at,
        'readAt', k.read_at,
        'actor', case when ap.id is null then null else jsonb_build_object(
          'id', ap.id, 'username', ap.username, 'displayName', ap.display_name, 'avatarPath', ap.avatar_path) end,
        'roomId', k.room_id,
        'roomName', r.name,
        'conversationId', k.conversation_id,
        'messageId', k.message_id,
        'messageSeq', (select m.seq from public.messages m where m.id = k.message_id),
        'code', k.code,
        'eventId', k.event_id,
        'subjectRoomId', k.subject_room_id,
        'subjectRoomName', sr.name
      ) order by k.created_at desc, k.id)
      from kept k
      left join public.profiles ap on ap.id = k.actor_id
      left join public.rooms r on r.id = k.room_id
      left join public.rooms sr on sr.id = k.subject_room_id and not sr.is_private and sr.status = 'open'
    ), '[]'::jsonb),
    'hasMore', (select count(*) from page) > v_limit
  ) into v_result;
  return v_result;
end;
$$;


-- -----------------------------------------------------------------------------
-- 8. Who may call what
-- -----------------------------------------------------------------------------
revoke all on function public.notification_allowed(uuid, text) from public, anon, authenticated;
revoke all on function public.notify_user(uuid, text, text, uuid, uuid, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function public.notify_after_follow() from public, anon, authenticated;
revoke all on function public.notify_after_achievement() from public, anon, authenticated;
revoke all on function public.notify_after_feed_reaction() from public, anon, authenticated;
revoke all on function public.notify_after_report() from public, anon, authenticated;
revoke all on function public.notify_after_join() from public, anon, authenticated;
revoke all on function public.notify_after_event_hidden() from public, anon, authenticated;
revoke all on function public.notify_after_room_change() from public, anon, authenticated;
revoke all on function public.notify_after_block() from public, anon, authenticated;
revoke all on function public.recommend_room_if_due(uuid) from public, anon, authenticated;
revoke all on function public.set_notification_preferences(boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean) from public, anon;
revoke all on function public.get_notification_preferences() from public, anon;
revoke all on function public.list_notifications(integer, timestamptz) from public, anon;
revoke all on function public.touch_presence() from public, anon;

grant execute on function public.set_notification_preferences(boolean, boolean, boolean, boolean, boolean, boolean, boolean, boolean) to authenticated;
grant execute on function public.get_notification_preferences() to authenticated;
grant execute on function public.list_notifications(integer, timestamptz) to authenticated;
grant execute on function public.touch_presence() to authenticated;
