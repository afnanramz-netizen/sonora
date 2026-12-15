-- =============================================================================
-- ROLLBACK of SONORA migration 20 (query performance, Phase 11B)
-- =============================================================================
-- NOT a migration: it lives outside supabase/migrations on purpose, so nothing ever runs it
-- by itself. You run it by hand in the Supabase SQL Editor, only if migration 20 has to be undone.
--
-- What it does: puts the four functions back to the versions they had before migration 20 (the
-- text below is copied from migrations 11 and 17, where they were last defined), drops the three
-- indexes migration 20 added, and puts the old partial feed index back.
--
-- What it does NOT touch: any table, row or other function. Nothing is deleted from your data.
-- After it, the app works exactly as it did before migration 20 (slower on a large database; unread
-- counts count every unread message again instead of stopping at 100).
--
-- Safe to run twice. Rehearsed in the test database (tests/db/rollback-rehearsal.test.ts): after
-- it, the four functions are character-for-character the earlier ones and the indexes match.
-- =============================================================================


-- get_chat_summary: the version from 20261214230000_messaging.sql
create or replace function public.get_chat_summary()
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
  return jsonb_build_object(
    'notifications', (
      select count(*) from public.notifications n
       where n.user_id = caller and n.read_at is null
         and (n.room_id is null or public.is_room_member(n.room_id, caller))
         and (n.conversation_id is null or public.is_conversation_participant(n.conversation_id, caller))
    ),
    'directUnread', (
      select count(*) from public.messages m
        join public.conversation_participants cp on cp.conversation_id = m.conversation_id and cp.user_id = caller
       where m.seq > cp.last_read_seq and m.sender_id <> caller and m.deleted_at is null
    ),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object('roomId', x.room_id, 'unread', x.unread) order by x.room_id)
      from (
        select rm.room_id, count(*) as unread
          from public.room_members rm
          join public.rooms r on r.id = rm.room_id and r.status = 'open'
          cross join lateral (select public.chat_room_read_seq(rm.room_id, caller) as ptr) p
          join public.messages m on m.room_id = rm.room_id and m.seq > p.ptr
                                and m.sender_id <> caller and m.deleted_at is null
         where rm.user_id = caller
         group by rm.room_id
      ) x
    ), '[]'::jsonb)
  );
end;
$$;


-- search_messages: the version from 20261214230000_messaging.sql
create or replace function public.search_messages(
  p_query text,
  p_room_id uuid default null,
  p_conversation_id uuid default null,
  p_before_seq bigint default null,
  p_limit integer default 20
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_query text := btrim(coalesce(p_query, ''));
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_pattern text;
  v_result jsonb;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if char_length(v_query) < 2 or char_length(v_query) > 100 then
    raise exception 'invalid_query' using errcode = '22023';
  end if;
  if p_room_id is not null and p_conversation_id is not null then
    raise exception 'invalid_scope' using errcode = '22023';
  end if;
  if p_room_id is not null and not public.is_room_member(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_conversation_id is not null and not public.is_conversation_participant(p_conversation_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform public.chat_take('search', 30, 60);
  v_pattern := '%' || public.chat_like_escape(v_query) || '%';

  with hits as (
    select m.id, m.seq
      from public.messages m
     where m.deleted_at is null
       and (p_before_seq is null or m.seq < p_before_seq)
       and (
         (m.room_id is not null
          and p_conversation_id is null
          and (p_room_id is null or m.room_id = p_room_id)
          and exists (select 1 from public.room_members rm where rm.room_id = m.room_id and rm.user_id = caller))
         or
         (m.conversation_id is not null
          and p_room_id is null
          and (p_conversation_id is null or m.conversation_id = p_conversation_id)
          and exists (select 1 from public.conversation_participants cp where cp.conversation_id = m.conversation_id and cp.user_id = caller))
       )
       and (
         m.body ilike v_pattern escape '\'
         or exists (select 1 from public.message_attachments a where a.message_id = m.id and a.file_name ilike v_pattern escape '\')
       )
     order by m.seq desc
     limit v_limit + 1
  ), kept as (
    select * from hits order by seq desc limit v_limit
  )
  select jsonb_build_object(
    'results', coalesce((
      select jsonb_agg(jsonb_build_object(
        'message', public.chat_message_view(k.id),
        'context', (
          select jsonb_build_object(
            'kind', case when m.room_id is not null then 'room' else 'direct' end,
            'roomId', m.room_id,
            'roomName', r.name,
            'conversationId', m.conversation_id,
            'otherName', op.display_name
          )
          from public.messages m
          left join public.rooms r on r.id = m.room_id
          left join public.conversations c on c.id = m.conversation_id
          left join public.profiles op on op.id = case when c.user_a = caller then c.user_b when c.user_b = caller then c.user_a end
          where m.id = k.id
        )
      ) order by k.seq desc)
      from kept k
    ), '[]'::jsonb),
    'hasMore', (select count(*) from hits) > v_limit
  ) into v_result;
  return v_result;
end;
$$;


-- discover_rooms: the version from 20261214290000_discovery.sql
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


-- discover_people: the version from 20261214290000_discovery.sql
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


-- The old partial feed index first (so the feed is never without one), then the three new ones go.
create index if not exists activity_events_actor_idx on public.activity_events (actor_id, created_at desc) where hidden_at is null;
drop index if exists public.activity_events_actor_all_idx;
drop index if exists public.messages_pinned_by_idx;
drop index if exists public.notifications_actor_idx;
