-- =============================================================================
-- SONORA migration 17: discovery and communities (Phase 10E)
-- =============================================================================
-- Richer public-room discovery, room tags, room reporting and "people you may
-- like", all built on the rooms, friends, follows and privacy that already exist.
-- Nothing here makes a second room engine: a "community" is a public room.
--
-- Creates / changes:
--   * rooms.tags                 up to 5 short lower-case labels the host chooses
--   * public.room_reports        a report about a public room (who reported is never
--                                shown to anyone but whoever reads the table in the
--                                dashboard); locked from browsers
--   * discover_rooms (REPLACED)  the same search, plus a category and a tag filter,
--                                the sorts "trending" and "listening now", and for
--                                each room its tags, moderators, how many are
--                                listening now, how many joined in the last day, and
--                                which of YOUR friends are in it
--   * list_room_tags             the most used tags among public, open rooms
--   * get_room_community         the same community details for one room (the page a
--                                person sees before joining)
--   * report_room, list_room_reports   report a public room; the host and moderators
--                                read what was reported (not by whom)
--   * discover_people            people you may like, each with the REASON (mutual
--                                friends, shared genres, a room you are both in,
--                                shared favourite artists, they follow you), and a
--                                search by name or genre
--
-- Rules that hold everywhere:
--   * Private and closed rooms are never listed or described to anyone who is not
--     in them (the database leaves them out, whatever is asked).
--   * Only people whose profile is set to Everyone are suggested to strangers
--     (that choice is what makes someone discoverable); anyone blocked, in either
--     direction, never appears. A friend's membership of a public room is shown
--     only if that friend's activity choice lets you see it.
--   * Nothing is invented: a person is suggested only when there is at least one
--     real reason, and the reason is shown.
--
-- REPLACES an earlier function: discover_rooms (the five-value call still works).
-- Run it after migrations 1 to 16. Safe to run twice.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Room tags
-- -----------------------------------------------------------------------------
-- Up to five tags of 2 to 24 characters, already lower-case and trimmed, with no
-- control characters, no markup characters, no double spaces and no repeats. (A
-- CHECK constraint cannot hold a sub-query, so the per-item rule lives here.)
create or replace function public.is_valid_room_tags(p_tags text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_tags is not null
     and cardinality(p_tags) <= 5
     and not exists (
       select 1
       from unnest(p_tags) as t
       where t is null
          or t <> lower(btrim(t))
          or char_length(t) not between 2 and 24
          or t ~ '[[:cntrl:]]'
          or t ~ '[<>"]'
          or strpos(t, '/') > 0
          or strpos(t, chr(92)) > 0
          or strpos(t, '  ') > 0
     )
     and (select count(distinct t) from unnest(p_tags) as t) = cardinality(p_tags);
$$;

revoke all on function public.is_valid_room_tags(text[]) from public, anon, authenticated;
grant execute on function public.is_valid_room_tags(text[]) to authenticated, service_role;
-- (authenticated needs execute because CHECK constraints run as the writing role.)

alter table public.rooms add column if not exists tags text[] not null default '{}';

do $constraints$
begin
  if not exists (select 1 from pg_constraint where conname = 'rooms_tags_valid') then
    alter table public.rooms add constraint rooms_tags_valid check (public.is_valid_room_tags(tags));
  end if;
end
$constraints$;

-- The host sets tags when making the room and later (never anyone else: the
-- row rules for rooms already limit updates to the host).
grant insert (tags) on public.rooms to authenticated;
grant update (tags) on public.rooms to authenticated;

create index if not exists rooms_tags_idx on public.rooms using gin (tags) where not is_private and status = 'open';
create index if not exists room_events_recent_joins_idx on public.room_events (created_at desc) where kind = 'joined';
create index if not exists listening_sessions_room_beat_idx on public.listening_sessions (room_id, last_beat_at desc) where last_ok and room_id is not null;


-- -----------------------------------------------------------------------------
-- 2. What a community looks like (small helpers; browsers cannot call them)
-- -----------------------------------------------------------------------------
-- The host and up to three moderators of a room. Anyone blocked with the viewer is left out.
create or replace function public.room_moderators_json(p_room uuid, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(
           jsonb_build_object('id', x.id, 'username', x.username, 'display_name', x.display_name, 'avatar_path', x.avatar_path, 'role', x.role)
           order by x.rank, x.joined_at, x.id), '[]'::jsonb)
  from (
    select p.id, p.username, p.display_name, p.avatar_path, m.role, m.joined_at,
           case when m.role = 'host' then 0 else 1 end as rank
    from public.room_members m
    join public.profiles p on p.id = m.user_id
    where m.room_id = p_room
      and m.role in ('host', 'co_host')
      and not public.is_blocked_between(p.id, p_viewer)
    order by case when m.role = 'host' then 0 else 1 end, m.joined_at, p.id
    limit 4
  ) x;
$$;

-- How many people are listening in the room right now: a heartbeat in the last 75
-- seconds whose last beat was good (page visible, playing). A count only, never names.
create or replace function public.room_listening_now(p_room uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(distinct s.user_id)
  from public.listening_sessions s
  where s.room_id = p_room and s.last_ok and s.last_beat_at > now() - interval '75 seconds';
$$;

-- How many different people joined in the last 24 hours.
create or replace function public.room_joined_24h(p_room uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(distinct e.subject_id)
  from public.room_events e
  where e.room_id = p_room and e.kind = 'joined' and e.created_at > now() - interval '24 hours';
$$;

-- Which of the VIEWER's friends are in the room: a count and up to three of them.
-- A friend whose activity choice does not let the viewer see their activity is not
-- counted or named (being in a room is part of their activity).
create or replace function public.room_friends_here_json(p_room uuid, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with fr as (
    select p.id, p.username, p.display_name, p.avatar_path, m.joined_at
    from public.room_members m
    join public.profiles p on p.id = m.user_id
    where m.room_id = p_room
      and m.user_id <> p_viewer
      and public.are_friends(p_viewer, m.user_id)
      and public.activity_can_see_person(m.user_id, p_viewer)
  )
  select jsonb_build_object(
    'count', (select count(*) from fr),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'username', x.username, 'display_name', x.display_name, 'avatar_path', x.avatar_path) order by x.joined_at, x.id)
      from (select * from fr order by joined_at, id limit 3) x), '[]'::jsonb)
  );
$$;


-- -----------------------------------------------------------------------------
-- 3. Public room discovery (replaces the earlier version; same first five values)
-- -----------------------------------------------------------------------------
-- Sorts: newest (the default and what an unknown word means), active (the most
-- people, kept under its old name), trending (most people who joined in the last
-- 24 hours, then most listening now, then most people) and listening (most
-- listening now). Filters: music source, category, one tag, and words that match
-- the name, the description or a tag.
drop function if exists public.discover_rooms(text, text, text, integer, integer);
create or replace function public.discover_rooms(
  p_query text default null,
  p_source text default null,
  p_sort text default 'newest',
  p_limit integer default 12,
  p_offset integer default 0,
  p_category text default null,
  p_tag text default null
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
  total_count bigint,
  tags text[],
  moderators jsonb,
  listening_now bigint,
  joined_24h bigint,
  friends_here jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  with q as (
    select case
             when p_query is null or btrim(p_query) = '' then null
             else '%' || replace(replace(replace(btrim(p_query), '\', '\\'), '%', '\%'), '_', '\_') || '%'
           end as pat,
           nullif(lower(btrim(coalesce(p_tag, ''))), '') as tag
  ),
  counted as (
    select r.id, r.name, r.description, r.category, r.music_source, r.cover_path, r.host_id, r.tags,
           r.max_members, r.created_at,
           (select count(*) from public.room_members m where m.room_id = r.id) as members,
           public.room_listening_now(r.id) as listening,
           public.room_joined_24h(r.id) as joined
    from public.rooms r, q
    where not r.is_private
      and r.status = 'open'
      and (select auth.uid()) is not null
      and (p_source is null or p_source = '' or r.music_source = p_source)
      and (p_category is null or p_category = '' or r.category = p_category)
      and (q.tag is null or q.tag = any (r.tags))
      and (
        q.pat is null
        or r.name ilike q.pat
        or coalesce(r.description, '') ilike q.pat
        or exists (select 1 from unnest(r.tags) as t where t ilike q.pat)
      )
  ),
  ranked as (
    select c.*,
           count(*) over () as total,
           row_number() over (
             order by
               case when p_sort = 'active' then c.members end desc nulls last,
               case when p_sort = 'trending' then c.joined end desc nulls last,
               case when p_sort = 'trending' then c.listening end desc nulls last,
               case when p_sort = 'listening' then c.listening end desc nulls last,
               case when p_sort in ('trending', 'listening') then c.members end desc nulls last,
               c.created_at desc,
               c.id
           ) as rn
    from counted c
  ),
  page as (
    select * from ranked
    order by rn
    limit greatest(1, least(coalesce(p_limit, 12), 24))
    offset greatest(0, least(coalesce(p_offset, 0), 10000))
  )
  select g.id, g.name, g.description, g.category, g.music_source, g.cover_path,
         p.id, p.username, p.display_name, p.avatar_path,
         g.members, g.max_members, g.members < g.max_members,
         public.is_room_member(g.id, (select auth.uid())),
         g.created_at,
         g.total,
         g.tags,
         public.room_moderators_json(g.id, (select auth.uid())),
         g.listening,
         g.joined,
         public.room_friends_here_json(g.id, (select auth.uid()))
  from page g
  join public.profiles p on p.id = g.host_id
  order by g.rn;
$$;

-- The most used tags among public, open rooms.
create or replace function public.list_room_tags(p_limit integer default 20)
returns table (tag text, room_count bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select t.tag, count(*) as room_count
  from public.rooms r, unnest(r.tags) as t(tag)
  where (select auth.uid()) is not null
    and not r.is_private
    and r.status = 'open'
  group by t.tag
  order by count(*) desc, t.tag
  limit greatest(1, least(coalesce(p_limit, 20), 40));
$$;

-- The community details of ONE room, for the page a person sees before joining
-- (and for a member). null when the person may not see the room: it is private and
-- they are not in it, it is closed and they are not in it, or it does not exist.
create or replace function public.get_room_community(p_room uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  room record;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select r.id, r.tags, r.is_private, r.status into room from public.rooms r where r.id = p_room;
  if not found then
    return null;
  end if;
  if not public.is_room_member(room.id, caller) and (room.is_private or room.status <> 'open') then
    return null;
  end if;
  return jsonb_build_object(
    'tags', to_jsonb(room.tags),
    'moderators', public.room_moderators_json(room.id, caller),
    'listening_now', public.room_listening_now(room.id),
    'joined_24h', public.room_joined_24h(room.id),
    'friends_here', public.room_friends_here_json(room.id, caller)
  );
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Reporting a room
-- -----------------------------------------------------------------------------
create table if not exists public.room_reports (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms (id) on delete cascade,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  reason text not null,
  details text,
  -- open until the owner reviews it in the dashboard; only the owner changes this.
  status text not null default 'open',
  created_at timestamptz not null default now(),
  constraint room_reports_reason_valid
    check (reason in ('spam', 'inappropriate', 'harassment', 'hate', 'illegal', 'other')),
  constraint room_reports_status_valid check (status in ('open', 'reviewed', 'dismissed')),
  constraint room_reports_details_valid
    check (details is null or (char_length(details) between 1 and 500 and translate(details, E'\n', '') !~ '[[:cntrl:]]'))
);

comment on table public.room_reports is
  'Reports about public rooms. Written only by report_room; read by the owner in the dashboard and, without the reporter, by the room''s host and moderators.';

-- One open report per person and room; a second one says "already reported".
create unique index if not exists room_reports_one_open_per_person on public.room_reports (room_id, reporter_id) where status = 'open';
create index if not exists room_reports_room_idx on public.room_reports (room_id, created_at desc);

do $lock$
begin
  alter table public.room_reports enable row level security;
  revoke all on table public.room_reports from anon, authenticated;
end
$lock$;

-- Reports a public, open room (or one you are in). Not your own room; once at a
-- time per room; 10 reports an hour. The reason is one of a fixed list.
create or replace function public.report_room(p_room uuid, p_reason text, p_details text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  room record;
  clean text;
  n integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_reason is null or p_reason not in ('spam', 'inappropriate', 'harassment', 'hate', 'illegal', 'other') then
    raise exception 'invalid_reason' using errcode = '22023';
  end if;
  clean := nullif(btrim(coalesce(p_details, '')), '');
  if clean is not null and (char_length(clean) > 500 or translate(clean, E'\n', '') ~ '[[:cntrl:]]') then
    raise exception 'invalid_details' using errcode = '22023';
  end if;

  select r.id, r.host_id, r.is_private, r.status into room from public.rooms r where r.id = p_room;
  if not found then
    raise exception 'room_not_found' using errcode = 'P0002';
  end if;
  if not public.is_room_member(room.id, caller) and (room.is_private or room.status <> 'open') then
    raise exception 'room_not_found' using errcode = 'P0002';
  end if;
  if room.host_id = caller then
    raise exception 'cannot_report_own_room' using errcode = '22023';
  end if;
  perform public.chat_take('report_room', 10, 3600);

  insert into public.room_reports (room_id, reporter_id, reason, details)
  values (room.id, caller, p_reason, clean)
  on conflict (room_id, reporter_id) where status = 'open' do nothing;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
end;
$$;

-- What was reported about a room, for its host and moderators: the reason, the
-- words, the time and whether it is still open. Never WHO reported.
create or replace function public.list_room_reports(p_room uuid)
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
  if public.room_role(p_room, caller) is null or public.room_role(p_room, caller) not in ('host', 'co_host') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform public.chat_take('report_list', 60, 60);
  return jsonb_build_object(
    'open_count', (select count(*) from public.room_reports rr where rr.room_id = p_room and rr.status = 'open'),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'reason', x.reason, 'details', x.details, 'status', x.status, 'created_at', x.created_at) order by x.created_at desc, x.id)
      from (
        select rr.id, rr.reason, rr.details, rr.status, rr.created_at
        from public.room_reports rr
        where rr.room_id = p_room
        order by rr.created_at desc, rr.id
        limit 50
      ) x), '[]'::jsonb)
  );
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. People you may like
-- -----------------------------------------------------------------------------
-- Without words or a genre: suggestions. Only people whose profile is set to
-- Everyone, not you, not blocked either way, not already your friend or followed,
-- and only when there is at least ONE real reason. With words (a name or username)
-- or a genre: a search among the same people plus your own friends, with the same
-- reasons shown when there are any. Answers { items, total }.
--
-- Reasons (each is real data, never invented):
--   mutual     friends you have in common (a count and up to three of them)
--   tags       favourite genres or interests you share (up to three, case ignored)
--   rooms      names of up to two open rooms you are both in
--   artists    how many followed artists you share (only when THEIR choice lets you see their artists)
--   follows_you   they follow you
-- Score (to order suggestions): 3 per mutual friend (at most 5), 2 per shared tag
-- (at most 4, though only three are shown), 2 for a shared room, 1 per shared artist (at most 3), 1 if they follow you.
create or replace function public.discover_people(p_query text default null, p_genre text default null, p_limit integer default 12, p_offset integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  q text;
  pat text;
  g text;
  lim integer;
  off integer;
  my_tags text[];
  my_artists text[];
  searching boolean;
  result jsonb;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  perform public.chat_take('people', 60, 60);

  q := nullif(btrim(left(regexp_replace(coalesce(p_query, ''), '[[:cntrl:]]', ' ', 'g'), 60)), '');
  g := nullif(lower(btrim(left(regexp_replace(coalesce(p_genre, ''), '[[:cntrl:]]', ' ', 'g'), 30))), '');
  pat := case when q is null then null else '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%' end;
  lim := least(greatest(coalesce(p_limit, 12), 1), 24);
  off := least(greatest(coalesce(p_offset, 0), 0), 1000);
  searching := q is not null or g is not null;

  select coalesce(array(select lower(t) from unnest(p.favorite_genres || p.listening_interests) as t), '{}'::text[])
    into my_tags
    from public.profiles p where p.id = caller;
  my_tags := coalesce(my_tags, '{}'::text[]);
  my_artists := coalesce(array(select a.provider_artist_id from public.user_followed_artists a where a.user_id = caller), '{}'::text[]);

  with cand as (
    select p.id, p.username, p.display_name, p.avatar_path, p.bio,
           (e.profile_visibility = 'everyone') as open_profile,
           public.are_friends(caller, p.id) as is_friend,
           exists (select 1 from public.user_follows f where f.follower_id = caller and f.followee_id = p.id) as following,
           exists (select 1 from public.user_follows f where f.follower_id = p.id and f.followee_id = caller) as follows_you,
           exists (select 1 from public.friendships f where f.status = 'pending' and f.requester_id = caller and f.addressee_id = p.id) as pending_out,
           exists (select 1 from public.friendships f where f.status = 'pending' and f.requester_id = p.id and f.addressee_id = caller) as pending_in,
           coalesce(array(
             select min(t) from unnest(p.favorite_genres || p.listening_interests) as t
             where lower(t) = any (my_tags)
             group by lower(t) order by lower(t) limit 3), '{}'::text[]) as shared_tags,
           (select count(distinct lower(t)) from unnest(p.favorite_genres || p.listening_interests) as t where lower(t) = any (my_tags)) as shared_tag_count,
           (select count(*) from public.friend_ids(caller) as mf where mf in (select public.friend_ids(p.id))) as mutual_count,
           coalesce(array(
             select r.name from public.room_members m1
             join public.room_members m2 on m2.room_id = m1.room_id and m2.user_id = p.id
             join public.rooms r on r.id = m1.room_id
             where m1.user_id = caller and r.status = 'open'
             order by r.created_at desc, r.id limit 2), '{}'::text[]) as shared_rooms,
           case when public.rule_allows(e.artists_visibility, p.id, caller)
                then (select count(*) from public.user_followed_artists a where a.user_id = p.id and a.provider_artist_id = any (my_artists))
                else 0 end as shared_artists
    from public.profiles p
    cross join lateral public.effective_privacy(p.id) as e
    where p.id <> caller
      and not public.is_blocked_between(caller, p.id)
      and (e.profile_visibility = 'everyone' or public.are_friends(caller, p.id))
      and (pat is null or p.username ilike pat or p.display_name ilike pat)
      and (g is null or g = any (array(select lower(t) from unnest(p.favorite_genres || p.listening_interests) as t)))
      and (searching or (
            e.profile_visibility = 'everyone'
            and not public.are_friends(caller, p.id)
            and not exists (select 1 from public.user_follows f where f.follower_id = caller and f.followee_id = p.id)))
  ),
  scored as (
    select c.*,
           (3 * least(c.mutual_count, 5)
            + 2 * least(c.shared_tag_count, 4)
            + case when cardinality(c.shared_rooms) > 0 then 2 else 0 end
            + least(c.shared_artists, 3)
            + case when c.follows_you then 1 else 0 end)::integer as score
    from cand c
  ),
  kept as (
    select s.*, count(*) over () as total,
           row_number() over (order by s.score desc, s.username, s.id) as rn
    from scored s
    where searching or s.score > 0
  ),
  page as (
    select * from kept order by rn limit lim offset off
  )
  select jsonb_build_object(
           'total', coalesce((select max(k.total) from kept k), 0),
           'items', coalesce(jsonb_agg(
             jsonb_build_object(
               'id', pg.id,
               'username', pg.username,
               'display_name', pg.display_name,
               'avatar_path', pg.avatar_path,
               'bio', left(pg.bio, 120),
               'relationship', case when pg.is_friend then 'friend' when pg.pending_out then 'pending_out' when pg.pending_in then 'pending_in' else 'none' end,
               'following', pg.following,
               'can_follow', pg.open_profile,
               'score', pg.score,
               'reasons', jsonb_build_object(
                 'mutual', jsonb_build_object(
                   'count', pg.mutual_count,
                   'people', coalesce((
                     select jsonb_agg(jsonb_build_object('id', mp.id, 'username', mp.username, 'display_name', mp.display_name, 'avatar_path', mp.avatar_path) order by mp.username)
                     from (select fp.id, fp.username, fp.display_name, fp.avatar_path
                           from public.profiles fp
                           where fp.id in (select public.friend_ids(caller)) and fp.id in (select public.friend_ids(pg.id))
                           order by fp.username limit 3) mp), '[]'::jsonb)),
                 'tags', to_jsonb(pg.shared_tags),
                 'rooms', to_jsonb(pg.shared_rooms),
                 'artists', pg.shared_artists,
                 'follows_you', pg.follows_you)
             ) order by pg.rn), '[]'::jsonb))
    into result
    from page pg;

  return result;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Who may call what
-- -----------------------------------------------------------------------------
revoke all on function public.room_moderators_json(uuid, uuid) from public, anon, authenticated;
revoke all on function public.room_listening_now(uuid) from public, anon, authenticated;
revoke all on function public.room_joined_24h(uuid) from public, anon, authenticated;
revoke all on function public.room_friends_here_json(uuid, uuid) from public, anon, authenticated;
revoke all on function public.discover_rooms(text, text, text, integer, integer, text, text) from public, anon, authenticated;
revoke all on function public.list_room_tags(integer) from public, anon, authenticated;
revoke all on function public.get_room_community(uuid) from public, anon, authenticated;
revoke all on function public.report_room(uuid, text, text) from public, anon, authenticated;
revoke all on function public.list_room_reports(uuid) from public, anon, authenticated;
revoke all on function public.discover_people(text, text, integer, integer) from public, anon, authenticated;

grant execute on function public.discover_rooms(text, text, text, integer, integer, text, text) to authenticated;
grant execute on function public.list_room_tags(integer) to authenticated;
grant execute on function public.get_room_community(uuid) to authenticated;
grant execute on function public.report_room(uuid, text, text) to authenticated;
grant execute on function public.list_room_reports(uuid) to authenticated;
grant execute on function public.discover_people(text, text, integer, integer) to authenticated;
