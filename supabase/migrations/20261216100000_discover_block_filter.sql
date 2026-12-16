-- =============================================================================
-- SONORA migration 22: public rooms hosted by a blocked person are not listed
-- =============================================================================
-- Run this file ONCE, by hand, in the Supabase SQL Editor (never automatically).
-- It changes one function and no data. Undo: supabase/rollbacks/20261216100000_discover_block_filter.down.sql
--
-- WHY: `discover_rooms` (the public room list on the Rooms page, and now the 3D universe) already hid
-- blocked co-hosts, but still listed a room whose HOST you had blocked, or who had blocked you, with their
-- name and picture. After this, such a room is simply not in your list, and not in your total.
--
-- WHAT IS UNCHANGED: every column, every argument, the order, the search, private and closed rooms (never
-- listed), and who may call the function. Nobody else's list changes.
--
-- The app works with or without this migration; without it the gap described above remains.
-- =============================================================================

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
      -- Hidden in both directions: a room hosted by someone you blocked, or by someone who blocked you.
      and not exists (
        select 1 from public.user_blocks b
        where (b.blocker_id = (select auth.uid()) and b.blocked_id = r.host_id)
           or (b.blocker_id = r.host_id and b.blocked_id = (select auth.uid()))
      )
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
