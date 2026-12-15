-- =============================================================================
-- SONORA migration 20: query performance (Phase 11B)
-- =============================================================================
-- Found by measuring every hot function on generated data (3,000 and 10,000 people,
-- up to a million messages; see docs/PHASE11B_DATABASE_PERFORMANCE.md) and reading
-- the query plans. Each change below fixes a cost that grew with the WHOLE database
-- instead of with the person's own data, and gives the same answers as before:
--
--   * search_messages: walked every message ever sent, newest first, and asked "may
--     this person see it?" for each. Now it starts from the rooms and conversations
--     the person is in and searches only those.
--   * get_chat_summary (the unread counts shown on every page): fetched every message
--     of every room and ran a function on each one. Now it counts only the unread
--     messages, and counts at most 100 per room or conversation (the screens already
--     show "99+").
--   * discover_rooms: worked out members, listening now and recent joins for EVERY
--     public room before choosing the 24 to show. Now it works out only what the
--     chosen sort needs, and the rest for the 24 rooms shown.
--   * discover_people: ran six or seven per-person lookups, several of them through
--     functions, for EVERY profile. Now it builds the shared friends, rooms and artists
--     in one pass each and joins them.
--   * Three indexes that were missing for "delete this account": deleting someone
--     scanned the whole messages, notifications and feed tables to check a link.
--
-- It changes no table, no row, no rule about who may see what, and no function
-- signature or grant (create or replace keeps them). Run it after migrations 1 to 19.
-- Safe to run twice.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Indexes (each one justified by a measured plan)
-- -----------------------------------------------------------------------------
-- Deleting an account checks every table that points at it. Without these, three of
-- those checks read the whole table: pinned messages (75 ms at 420,000 messages),
-- notification actors (38 ms at 90,000) and feed items (20 ms at 60,000).
create index if not exists messages_pinned_by_idx on public.messages (pinned_by) where pinned_by is not null;
create index if not exists notifications_actor_idx on public.notifications (actor_id) where actor_id is not null;
-- One index for both the feed (a person's own items, newest first) and the delete check
-- (which must also see hidden items, so the old "not hidden" partial index could not serve it).
create index if not exists activity_events_actor_all_idx on public.activity_events (actor_id, created_at desc);
drop index if exists public.activity_events_actor_idx;


-- -----------------------------------------------------------------------------
-- 2. Unread counts (shown on every page)
-- -----------------------------------------------------------------------------
-- The room read position is worked out ONCE per room (offset 0 stops the planner folding
-- the function into the per-message filter, where it ran for every message). Counts stop
-- at 100 per room and per conversation.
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
      select coalesce(sum(u.unread), 0)
        from public.conversation_participants cp
        cross join lateral (
          select count(*) as unread
            from (select 1 from public.messages m
                   where m.conversation_id = cp.conversation_id and m.seq > cp.last_read_seq
                     and m.sender_id <> caller and m.deleted_at is null
                   limit 100) c
        ) u
       where cp.user_id = caller
    ),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object('roomId', x.room_id, 'unread', x.unread) order by x.room_id)
      from (
        select rm.room_id, u.unread
          from public.room_members rm
          join public.rooms r on r.id = rm.room_id and r.status = 'open'
          cross join lateral (select public.chat_room_read_seq(rm.room_id, caller) as ptr offset 0) p
          cross join lateral (
            select count(*) as unread
              from (select 1 from public.messages m
                     where m.room_id = rm.room_id and m.seq > p.ptr
                       and m.sender_id <> caller and m.deleted_at is null
                     limit 100) c
          ) u
         where rm.user_id = caller and u.unread > 0
      ) x
    ), '[]'::jsonb)
  );
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. Searching messages
-- -----------------------------------------------------------------------------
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

  -- Look only inside the rooms and conversations this person is in, newest first, and stop
  -- each one after enough matches. (Before, every message in the system was checked.)
  with room_scopes as (
    select rm.room_id
      from public.room_members rm
     where rm.user_id = caller and p_conversation_id is null and (p_room_id is null or rm.room_id = p_room_id)
  ), conversation_scopes as (
    select cp.conversation_id
      from public.conversation_participants cp
     where cp.user_id = caller and p_room_id is null and (p_conversation_id is null or cp.conversation_id = p_conversation_id)
  ), hits as (
    (select h.id, h.seq
       from room_scopes s
       cross join lateral (
         select m.id, m.seq
           from public.messages m
          where m.room_id = s.room_id
            and m.deleted_at is null
            and (p_before_seq is null or m.seq < p_before_seq)
            and (m.body ilike v_pattern escape '\'
                 or exists (select 1 from public.message_attachments a where a.message_id = m.id and a.file_name ilike v_pattern escape '\'))
          order by m.seq desc
          limit v_limit + 1
       ) h)
    union all
    (select h.id, h.seq
       from conversation_scopes s
       cross join lateral (
         select m.id, m.seq
           from public.messages m
          where m.conversation_id = s.conversation_id
            and m.deleted_at is null
            and (p_before_seq is null or m.seq < p_before_seq)
            and (m.body ilike v_pattern escape '\'
                 or exists (select 1 from public.message_attachments a where a.message_id = m.id and a.file_name ilike v_pattern escape '\'))
          order by m.seq desc
          limit v_limit + 1
       ) h)
    order by seq desc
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


-- -----------------------------------------------------------------------------
-- 4. Public room discovery
-- -----------------------------------------------------------------------------
-- Same columns, same order, same answers. Only what the chosen sort ranks by is worked
-- out for every public room; the exact counts shown on a card are worked out for the
-- rooms on the page. ("newest", the default, ranks by date alone.) Who joined in the
-- last day is counted for all rooms in one pass over the recent joins.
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
  recent_joins as (
    select e.room_id, count(distinct e.subject_id) as n
      from public.room_events e
     where p_sort = 'trending' and e.kind = 'joined' and e.created_at > now() - interval '24 hours'
     group by e.room_id
  ),
  counted as (
    select r.id, r.name, r.description, r.category, r.music_source, r.cover_path, r.host_id, r.tags,
           r.max_members, r.created_at,
           case when p_sort in ('active', 'trending', 'listening')
                then (select count(*) from public.room_members m where m.room_id = r.id) end as members_rank,
           case when p_sort = 'trending' then coalesce(rj.n, 0) end as joined_rank,
           case when p_sort in ('trending', 'listening') then public.room_listening_now(r.id) end as listening_rank
    from public.rooms r
    cross join q
    left join recent_joins rj on rj.room_id = r.id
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
               case when p_sort = 'active' then c.members_rank end desc nulls last,
               case when p_sort = 'trending' then c.joined_rank end desc nulls last,
               case when p_sort = 'trending' then c.listening_rank end desc nulls last,
               case when p_sort = 'listening' then c.listening_rank end desc nulls last,
               case when p_sort in ('trending', 'listening') then c.members_rank end desc nulls last,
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
  ),
  shown as (
    select g.*,
           (select count(*) from public.room_members m where m.room_id = g.id) as members,
           public.room_listening_now(g.id) as listening,
           public.room_joined_24h(g.id) as joined
    from page g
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
  from shown g
  join public.profiles p on p.id = g.host_id
  order by g.rn;
$$;


-- -----------------------------------------------------------------------------
-- 5. People suggestions and search
-- -----------------------------------------------------------------------------
-- Same people, same reasons, same scores, same order. The shared friends, shared rooms,
-- shared artists, follows, requests and blocks are each found ONCE for the person asking
-- and joined to the profiles, instead of being looked up (through functions) for every
-- profile in the database.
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
  my_friends uuid[];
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
  my_friends := coalesce(array(select public.friend_ids(caller)), '{}'::uuid[]);

  with fr as (
    select unnest(my_friends) as id
  ),
  blocked as (
    select b.blocked_id as id from public.user_blocks b where b.blocker_id = caller
    union
    select b.blocker_id from public.user_blocks b where b.blocked_id = caller
  ),
  my_follows as (
    select f.followee_id as id from public.user_follows f where f.follower_id = caller
  ),
  followers as (
    select f.follower_id as id from public.user_follows f where f.followee_id = caller
  ),
  pending_out as (
    select f.addressee_id as id from public.friendships f where f.status = 'pending' and f.requester_id = caller
  ),
  pending_in as (
    select f.requester_id as id from public.friendships f where f.status = 'pending' and f.addressee_id = caller
  ),
  -- For each person: how many of MY friends are also their friends.
  mutual as (
    select x.id, count(*)::bigint as n
      from (
        select case when f.requester_id = mf.id then f.addressee_id else f.requester_id end as id
          from fr mf
          join public.friendships f on f.status = 'accepted' and (f.requester_id = mf.id or f.addressee_id = mf.id)
      ) x
     group by x.id
  ),
  -- For each person: the (up to two) newest open rooms we are both in.
  shared_rooms as (
    select y.id, array_agg(y.name order by y.created_at desc, y.rid) as names
      from (
        select m2.user_id as id, r.name, r.created_at, r.id as rid,
               row_number() over (partition by m2.user_id order by r.created_at desc, r.id) as rk
          from public.room_members m1
          join public.rooms r on r.id = m1.room_id and r.status = 'open'
          join public.room_members m2 on m2.room_id = m1.room_id and m2.user_id <> caller
         where m1.user_id = caller
      ) y
     where y.rk <= 2
     group by y.id
  ),
  -- For each person: how many artists they follow that I follow too.
  shared_artists as (
    select a.user_id as id, count(*)::bigint as n
      from public.user_followed_artists a
     where cardinality(my_artists) > 0 and a.provider_artist_id = any (my_artists)
     group by a.user_id
  ),
  base as materialized (
    select p.id, p.username, p.display_name, p.avatar_path, p.bio, p.favorite_genres, p.listening_interests,
           coalesce(up.profile_visibility, 'friends') as profile_visibility,
           coalesce(up.artists_visibility, 'friends') as artists_visibility,
           (fr1.id is not null) as is_friend
      from public.profiles p
      left join public.user_privacy up on up.user_id = p.id
      left join fr fr1 on fr1.id = p.id
     where p.id <> caller
       and not exists (select 1 from blocked bl where bl.id = p.id)
       and (coalesce(up.profile_visibility, 'friends') = 'everyone' or fr1.id is not null)
       and (pat is null or p.username ilike pat or p.display_name ilike pat)
       and (g is null or g = any (array(select lower(t) from unnest(p.favorite_genres || p.listening_interests) as t)))
       and (searching or (
             coalesce(up.profile_visibility, 'friends') = 'everyone'
             and fr1.id is null
             and not exists (select 1 from my_follows mf where mf.id = p.id)))
  ),
  cand as (
    select b.id, b.username, b.display_name, b.avatar_path, b.bio,
           (b.profile_visibility = 'everyone') as open_profile,
           b.is_friend,
           (mf.id is not null) as following,
           (fo.id is not null) as follows_you,
           (po.id is not null) as pending_out,
           (pi.id is not null) as pending_in,
           coalesce(array(
             select min(t) from unnest(b.favorite_genres || b.listening_interests) as t
             where lower(t) = any (my_tags)
             group by lower(t) order by lower(t) limit 3), '{}'::text[]) as shared_tags,
           (select count(distinct lower(t)) from unnest(b.favorite_genres || b.listening_interests) as t where lower(t) = any (my_tags)) as shared_tag_count,
           coalesce(mu.n, 0) as mutual_count,
           coalesce(sr.names, '{}'::text[]) as shared_rooms,
           case when b.artists_visibility = 'everyone' or (b.artists_visibility = 'friends' and b.is_friend)
                then coalesce(sa.n, 0) else 0 end as shared_artists
      from base b
      left join my_follows mf on mf.id = b.id
      left join followers fo on fo.id = b.id
      left join pending_out po on po.id = b.id
      left join pending_in pi on pi.id = b.id
      left join mutual mu on mu.id = b.id
      left join shared_rooms sr on sr.id = b.id
      left join shared_artists sa on sa.id = b.id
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
