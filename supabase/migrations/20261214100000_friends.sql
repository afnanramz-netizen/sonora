-- =============================================================================
-- SONORA migration 6: friends (basic: request, accept, decline, cancel, remove)
-- =============================================================================
-- Creates:
--   * public.friendships            one row per pair of people: pending or accepted
--   * functions that send, answer, cancel and list friend requests
--   * a small "something changed" message to each person's own private
--     Realtime channel ("user:<id>"), and the policy that lets only that
--     person receive it
--
-- Deliberately NOT here (later phase): blocking and who-can-find-me privacy.
--
-- Safe to run more than once (idempotent). Nothing here deletes or rewrites
-- existing data, and it does not touch profiles, rooms or storage.
--
-- Same rules as migrations 1 and 2: RLS on in the same migration that creates a
-- table, narrow explicit grants, and elevated functions that set
-- search_path = '' and use schema-qualified names. People cannot write the
-- table directly at all: every change goes through a function that checks WHO
-- is asking and what state the pair is in.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- Table
-- -----------------------------------------------------------------------------
create table if not exists public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references auth.users (id) on delete cascade,
  addressee_id uuid not null references auth.users (id) on delete cascade,
  -- A declined request is simply deleted, so either person may ask again later.
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  responded_at timestamptz,

  constraint friendships_status_valid check (status in ('pending', 'accepted')),
  constraint friendships_not_self check (requester_id <> addressee_id)
);

comment on table public.friendships is
  'A friend request (pending) or a friendship (accepted) between two accounts. Written only by functions.';

-- One row per PAIR, whichever way round the request went. This is what stops a
-- duplicate or a reverse request creating a second row.
create unique index if not exists friendships_pair_key
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists friendships_requester_idx on public.friendships (requester_id, status);
create index if not exists friendships_addressee_idx on public.friendships (addressee_id, status);


-- -----------------------------------------------------------------------------
-- Row Level Security: you can read the rows you are part of, and nothing else
-- -----------------------------------------------------------------------------
alter table public.friendships enable row level security;

revoke all on table public.friendships from anon, authenticated;
grant select on public.friendships to authenticated;
grant select, insert, update, delete on public.friendships to service_role;

drop policy if exists friendships_select_own on public.friendships;
create policy friendships_select_own
  on public.friendships for select
  to authenticated
  using (
    requester_id = (select auth.uid())
    or addressee_id = (select auth.uid())
  );


-- -----------------------------------------------------------------------------
-- Helpers (used by other functions; not callable from the browser)
-- -----------------------------------------------------------------------------
create or replace function public.are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and least(f.requester_id, f.addressee_id) = least(p_a, p_b)
      and greatest(f.requester_id, f.addressee_id) = greatest(p_a, p_b)
  );
$$;

create or replace function public.friend_count(p_user uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) from public.friendships f
  where f.status = 'accepted' and (f.requester_id = p_user or f.addressee_id = p_user);
$$;

revoke all on function public.are_friends(uuid, uuid) from public, anon, authenticated;
revoke all on function public.friend_count(uuid) from public, anon, authenticated;
grant execute on function public.are_friends(uuid, uuid) to service_role;
grant execute on function public.friend_count(uuid) to service_role;


-- -----------------------------------------------------------------------------
-- Functions the app calls (as the signed-in person)
-- -----------------------------------------------------------------------------
-- Error messages are short codes the app turns into sentences.

-- Ask someone by their exact @username. If they already asked YOU, this accepts
-- their request instead (and says so).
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

-- Only the person who was asked can accept or decline. Declining deletes the row.
create or replace function public.respond_friend_request(p_id uuid, p_accept boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  request public.friendships%rowtype;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;

  select f.* into request
  from public.friendships f
  where f.id = p_id and f.addressee_id = caller and f.status = 'pending'
  for update;
  if not found then
    raise exception 'request_not_found' using errcode = 'P0002';
  end if;

  if coalesce(p_accept, false) then
    if public.friend_count(caller) >= 200 or public.friend_count(request.requester_id) >= 200 then
      raise exception 'too_many_friends' using errcode = '54000';
    end if;
    update public.friendships
       set status = 'accepted', responded_at = now()
     where id = request.id;
    return 'accepted';
  end if;

  delete from public.friendships where id = request.id;
  return 'declined';
end;
$$;

-- Either person can cancel a pending request they sent or remove a friend.
-- (The person who RECEIVED a pending request declines it with
-- respond_friend_request; removing it here works for them too.)
create or replace function public.remove_friendship(p_id uuid)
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
  delete from public.friendships f
   where f.id = p_id and (f.requester_id = caller or f.addressee_id = caller);
  if not found then
    raise exception 'request_not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- Your friends and your pending requests, with only what a friends list shows
-- (no bio, no interests). kind is 'friend', 'incoming' (they asked you) or
-- 'outgoing' (you asked them).
create or replace function public.list_friendships()
returns table (
  id uuid,
  kind text,
  user_id uuid,
  username text,
  display_name text,
  avatar_path text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select f.id,
         case
           when f.status = 'accepted' then 'friend'
           when f.requester_id = (select auth.uid()) then 'outgoing'
           else 'incoming'
         end,
         p.id,
         p.username,
         p.display_name,
         p.avatar_path,
         coalesce(f.responded_at, f.created_at)
  from public.friendships f
  join public.profiles p
    on p.id = case when f.requester_id = (select auth.uid()) then f.addressee_id else f.requester_id end
  where (select auth.uid()) is not null
    and (f.requester_id = (select auth.uid()) or f.addressee_id = (select auth.uid()))
  order by (f.status = 'accepted') desc, lower(p.display_name), p.id
  limit 400;
$$;

revoke all on function public.send_friend_request(text) from public, anon, authenticated;
revoke all on function public.respond_friend_request(uuid, boolean) from public, anon, authenticated;
revoke all on function public.remove_friendship(uuid) from public, anon, authenticated;
revoke all on function public.list_friendships() from public, anon, authenticated;
grant execute on function public.send_friend_request(text) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.remove_friendship(uuid) to authenticated;
grant execute on function public.list_friendships() to authenticated;


-- -----------------------------------------------------------------------------
-- Live updates: each person's own private channel "user:<id>"
-- -----------------------------------------------------------------------------
-- Both people get a "something changed" message when a request is made,
-- answered or removed, so their lists refresh without a reload. A failure to
-- broadcast must never undo the change, so errors are swallowed; the app also
-- re-reads the lists, so a missed message only delays an update.
create or replace function public.broadcast_friendship_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  one uuid;
  other uuid;
begin
  if tg_op = 'DELETE' then
    one := old.requester_id;
    other := old.addressee_id;
  else
    one := new.requester_id;
    other := new.addressee_id;
  end if;

  begin
    perform realtime.broadcast_changes('user:' || one::text, tg_op, tg_op, tg_table_name, tg_table_schema, new, old);
    perform realtime.broadcast_changes('user:' || other::text, tg_op, tg_op, tg_table_name, tg_table_schema, new, old);
  exception when others then
    null;
  end;
  return null;
end;
$$;
revoke all on function public.broadcast_friendship_change() from public, anon, authenticated;

drop trigger if exists friendships_broadcast on public.friendships;
create trigger friendships_broadcast
  after insert or update or delete on public.friendships
  for each row execute function public.broadcast_friendship_change();

-- "user:<uuid>" -> uuid, or null for any other topic.
create or replace function public.user_id_from_topic(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic ~ '^user:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substr(p_topic, 6)::uuid
    else null
  end;
$$;
revoke all on function public.user_id_from_topic(text) from public, anon;
grant execute on function public.user_id_from_topic(text) to authenticated, service_role;

-- Only YOU may receive messages on YOUR channel. Skipped (with a notice) on a
-- database that has no Realtime schema.
do $realtime$
begin
  if to_regclass('realtime.messages') is null then
    raise notice 'realtime.messages not found: Realtime policy skipped.';
  else
    execute 'drop policy if exists users_receive_own_broadcasts on realtime.messages';
    execute $policy$
      create policy users_receive_own_broadcasts
        on realtime.messages for select
        to authenticated
        using (
          realtime.messages.extension = 'broadcast'
          and public.user_id_from_topic((select realtime.topic())) = (select auth.uid())
        )
    $policy$;
  end if;
end
$realtime$;
