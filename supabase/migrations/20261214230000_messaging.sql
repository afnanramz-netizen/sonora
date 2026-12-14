-- =============================================================================
-- SONORA migration 11: messaging (room chat, direct messages, files, notifications)
-- =============================================================================
-- Builds on migration 1 (profiles, avatars), 2 (rooms, members), 6 (friends) and
-- 7 (room_is_open, the realtime.send pattern of migrations 8 and 9). It adds, and
-- changes nothing that already works:
--
--   * conversations / conversation_participants   one private conversation per pair
--                                                 of FRIENDS, with each person's
--                                                 read position and mute switch
--   * messages                                    room messages AND direct messages
--                                                 in one table (a row belongs to
--                                                 exactly one room or conversation)
--   * message_reactions / message_mentions / message_attachments
--   * chat_room_state                             a person's read position and mute
--                                                 switch for one room's chat
--   * notifications / notification_preferences    real notifications, coalesced
--   * user_presence                               "last seen", for online dots
--   * chat_budget                                 per-person rate limits
--   * the private Storage bucket "chat-media" and its policies
--   * the functions that are the ONLY way to change any of it, and the ones that
--     read it (pages of messages, conversations, search, summary)
--   * Realtime rules for the chat channels
--
-- How it is protected
--   * Browsers cannot read or write any of these tables. Row Level Security is
--     on, and no policy exists; everything goes through the functions below,
--     which read auth.uid() themselves. A sender, an owner or a reader id typed by
--     a browser is never believed.
--   * Room chat: only members of the room. Direct messages: only the two people in
--     the conversation, and only friends can start or keep sending.
--   * Files live in a PRIVATE bucket. A file can only be uploaded after the
--     database has approved it (type, size, rate, membership) and written a
--     "pending" row for that exact path; it can only be read by people who may read
--     the message it belongs to.
--   * Live channels are private: members may receive; nobody can send message
--     content on them (only the functions, with realtime.send). The one thing a
--     browser may send is "I am typing" (presence).
--
-- Safe to run on the live database: it only adds. Run it ONCE. Until it runs,
-- only the chat parts say "not available yet"; the rest of SONORA is unaffected.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Tables
-- -----------------------------------------------------------------------------
-- One private conversation per pair of people. user_a < user_b makes the pair
-- unique whichever of them asks first.
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references auth.users (id) on delete cascade,
  user_b uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- Null until the first message: a conversation nobody wrote in stays invisible
  -- to the other person.
  last_message_at timestamptz,
  constraint conversations_pair_ordered check (user_a < user_b),
  constraint conversations_pair_unique unique (user_a, user_b)
);
create index if not exists conversations_user_b_idx on public.conversations (user_b);

create table if not exists public.conversation_participants (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Everything up to this message number is read (see messages.seq).
  last_read_seq bigint not null default 0,
  last_read_at timestamptz,
  -- "Looking at this conversation right now" until this time: no notification.
  viewing_until timestamptz,
  muted boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index if not exists conversation_participants_user_idx on public.conversation_participants (user_id);

-- A person's place in one room's chat. Created when they first open it or mute it.
create table if not exists public.chat_room_state (
  room_id uuid not null references public.rooms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  last_read_seq bigint not null default 0,
  last_read_at timestamptz,
  viewing_until timestamptz,
  muted boolean not null default false,
  primary key (room_id, user_id)
);
create index if not exists chat_room_state_user_idx on public.chat_room_state (user_id);

-- Room messages and direct messages. seq is one increasing number for the whole
-- table: a stable order, and the "cursor" for paging and for read positions.
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  room_id uuid references public.rooms (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete cascade,
  sender_id uuid not null references auth.users (id) on delete cascade,
  -- Plain text only. Empty only when the message is a deleted one or has files.
  body text not null default '',
  reply_to uuid references public.messages (id) on delete set null,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  -- A deleted message stays as a marker (so replies still make sense) with its
  -- text, files, reactions and mentions removed.
  deleted_at timestamptz,
  pinned_at timestamptz,
  pinned_by uuid references auth.users (id) on delete set null,
  constraint messages_one_scope check ((room_id is null) <> (conversation_id is null)),
  constraint messages_body_length check (char_length(body) <= 4000),
  constraint messages_pin_room_only check (pinned_at is null or room_id is not null)
);
create index if not exists messages_room_seq_idx on public.messages (room_id, seq) where room_id is not null;
create index if not exists messages_conversation_seq_idx on public.messages (conversation_id, seq) where conversation_id is not null;
create index if not exists messages_room_pinned_idx on public.messages (room_id, pinned_at) where pinned_at is not null;
create index if not exists messages_reply_to_idx on public.messages (reply_to) where reply_to is not null;
create index if not exists messages_sender_idx on public.messages (sender_id);
create unique index if not exists messages_seq_key on public.messages (seq);

-- One row per person, message and emoji, so nobody can react with the same emoji
-- twice. Only a short list of emoji is accepted.
create table if not exists public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji),
  constraint message_reactions_emoji_allowed
    check (emoji in ('👍', '❤️', '😂', '🎉', '😮', '😢', '🔥', '👀'))
);
create index if not exists message_reactions_user_idx on public.message_reactions (user_id);

-- Who a message @-mentioned (only people who can read it, never the sender).
create table if not exists public.message_mentions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  primary key (message_id, user_id)
);
create index if not exists message_mentions_user_idx on public.message_mentions (user_id);

-- A file. "pending" from the moment the database approves an upload until the
-- upload has been checked; "ready" once checked; message_id is set when a message
-- carries it. storage_path is the object's path inside the "chat-media" bucket:
--   room/<room id>/<uploader id>/<random uuid>.<ext>
--   dm/<conversation id>/<uploader id>/<random uuid>.<ext>
create table if not exists public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.messages (id) on delete cascade,
  uploader_id uuid not null references auth.users (id) on delete cascade,
  room_id uuid references public.rooms (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete cascade,
  storage_path text not null,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  verified_at timestamptz,
  constraint message_attachments_one_scope check ((room_id is null) <> (conversation_id is null)),
  constraint message_attachments_status check (status in ('pending', 'ready')),
  constraint message_attachments_size check (size_bytes between 1 and 52428800),
  constraint message_attachments_name check (char_length(file_name) between 1 and 120),
  constraint message_attachments_mime_shape check (mime_type ~ '^[a-z]+/[a-z0-9.+-]+$'),
  constraint message_attachments_ready_checked check (status = 'pending' or verified_at is not null),
  constraint message_attachments_path_unique unique (storage_path)
);
create index if not exists message_attachments_message_idx on public.message_attachments (message_id) where message_id is not null;
create index if not exists message_attachments_uploader_idx on public.message_attachments (uploader_id, status);
create index if not exists message_attachments_room_idx on public.message_attachments (room_id) where room_id is not null;
create index if not exists message_attachments_conversation_idx on public.message_attachments (conversation_id) where conversation_id is not null;

-- Real notifications. group_key rolls many events into one unread row: "3 new
-- messages in Friday vibes". Once read, the next event starts a new row.
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  group_key text not null,
  actor_id uuid references auth.users (id) on delete set null,
  room_id uuid references public.rooms (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete cascade,
  message_id uuid references public.messages (id) on delete cascade,
  -- A short piece of the latest message (the recipient may read the message anyway).
  preview text not null default '',
  count integer not null default 1,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint notifications_kind check (kind in ('direct_message', 'room_message', 'mention', 'reaction')),
  constraint notifications_preview_length check (char_length(preview) <= 200),
  constraint notifications_count_positive check (count >= 1)
);
create unique index if not exists notifications_one_unread_per_group
  on public.notifications (user_id, group_key) where read_at is null;
create index if not exists notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_room_idx on public.notifications (room_id) where room_id is not null;
create index if not exists notifications_conversation_idx on public.notifications (conversation_id) where conversation_id is not null;
create index if not exists notifications_message_idx on public.notifications (message_id) where message_id is not null;

-- What a person wants to hear about. No row means "everything on".
create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  direct_messages boolean not null default true,
  room_messages boolean not null default true,
  mentions boolean not null default true,
  reactions boolean not null default true,
  updated_at timestamptz not null default now()
);

-- When a person was last seen with SONORA open. Friends' online dots come from it.
create table if not exists public.user_presence (
  user_id uuid primary key references auth.users (id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

-- A simple per-person budget for each kind of action (see chat_take).
create table if not exists public.chat_budget (
  user_id uuid not null references auth.users (id) on delete cascade,
  bucket text not null,
  window_start timestamptz not null default now(),
  n integer not null default 0,
  primary key (user_id, bucket)
);

-- Nobody reads or writes these from a browser. (Supabase hands out table rights
-- by default, so they are taken away explicitly.)
do $lock$
declare
  t text;
begin
  foreach t in array array[
    'conversations', 'conversation_participants', 'chat_room_state', 'messages',
    'message_reactions', 'message_mentions', 'message_attachments', 'notifications',
    'notification_preferences', 'user_presence', 'chat_budget'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end
$lock$;


-- -----------------------------------------------------------------------------
-- 2. Small helpers (internal: browsers cannot call these)
-- -----------------------------------------------------------------------------
-- Spend one action from a per-person budget: at most p_max in p_window_seconds.
-- Raises 'rate_limited' when the budget is gone (which also undoes the action).
create or replace function public.chat_take(p_bucket text, p_max integer, p_window_seconds integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  used integer;
begin
  insert into public.chat_budget as b (user_id, bucket, window_start, n)
  values (caller, p_bucket, now(), 1)
  on conflict (user_id, bucket) do update
    set window_start = case when now() - b.window_start > make_interval(secs => p_window_seconds) then now() else b.window_start end,
        n = case when now() - b.window_start > make_interval(secs => p_window_seconds) then 1 else b.n + 1 end
  returning n into used;
  if used > p_max then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
end;
$$;

-- Clean a message the way every message is cleaned: line endings made uniform,
-- control characters and "text direction override" characters removed (they can
-- make text pretend to be something else), long runs of blank lines shortened,
-- edges trimmed. Messages are PLAIN TEXT; nothing here (or anywhere) treats a
-- message as HTML.
create or replace function public.chat_clean_body(p_body text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(
    regexp_replace(
      regexp_replace(
        replace(replace(coalesce(p_body, ''), E'\r\n', E'\n'), E'\r', E'\n'),
        '[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]', '', 'g'
      ),
      E'\n{4,}', E'\n\n\n', 'g'
    ),
    E' \n\t'
  );
$$;

-- The @usernames in a message (lower-case, no duplicates, at most 10).
create or replace function public.chat_mentioned_usernames(p_body text)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce((array_agg(u order by u))[1:10], '{}'::text[])
  from (
    select distinct lower(m[1]) as u
    from regexp_matches(coalesce(p_body, ''), '(?:^|[^A-Za-z0-9_])@([A-Za-z0-9_]{3,24})', 'g') as m
  ) names;
$$;

-- A one-line piece of a message for lists and notifications.
create or replace function public.chat_preview(p_body text, p_has_files boolean)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when btrim(coalesce(p_body, '')) <> '' then left(regexp_replace(p_body, '\s+', ' ', 'g'), 140)
    when p_has_files then 'Sent an attachment'
    else ''
  end;
$$;

-- The reactions people may use (kept in step with src/lib/messaging/reactions.ts).
create or replace function public.chat_reaction_allowed(p_emoji text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_emoji in ('👍', '❤️', '😂', '🎉', '😮', '😢', '🔥', '👀');
$$;

-- The kind of file for a type + extension pair, or null when it is not allowed.
-- This is the ONE allowlist: the Storage bucket below carries the same types, and
-- src/lib/messaging/files.ts mirrors it for the app. Nothing that can run as a
-- program or script (executables, installers, web pages, SVG, archives, Office
-- files that can carry macros) is on it.
create or replace function public.chat_attachment_kind(p_mime text, p_ext text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_mime = 'image/jpeg' and p_ext in ('jpg', 'jpeg') then 'image'
    when p_mime = 'image/png' and p_ext = 'png' then 'image'
    when p_mime = 'image/webp' and p_ext = 'webp' then 'image'
    when p_mime = 'image/gif' and p_ext = 'gif' then 'image'
    when p_mime = 'video/mp4' and p_ext in ('mp4', 'm4v') then 'video'
    when p_mime = 'video/webm' and p_ext = 'webm' then 'video'
    when p_mime = 'audio/mpeg' and p_ext = 'mp3' then 'audio'
    when p_mime = 'audio/mp4' and p_ext = 'm4a' then 'audio'
    when p_mime = 'audio/wav' and p_ext = 'wav' then 'audio'
    when p_mime = 'audio/ogg' and p_ext in ('ogg', 'oga') then 'audio'
    when p_mime = 'application/pdf' and p_ext = 'pdf' then 'document'
    when p_mime = 'text/plain' and p_ext = 'txt' then 'document'
    when p_mime = 'text/csv' and p_ext = 'csv' then 'document'
    when p_mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' and p_ext = 'docx' then 'document'
    when p_mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' and p_ext = 'xlsx' then 'document'
    when p_mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation' and p_ext = 'pptx' then 'document'
    else null
  end;
$$;

-- Is this person one of the two in the conversation? (Used by the Realtime rules
-- too, so it is callable by signed-in people.)
create or replace function public.is_conversation_participant(p_conversation_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversation_participants cp
    where cp.conversation_id = p_conversation_id and cp.user_id = p_user_id
  );
$$;

-- The other person in a conversation (null when p_user is not in it).
create or replace function public.conversation_other_user(p_conversation_id uuid, p_user_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when c.user_a = p_user_id then c.user_b when c.user_b = p_user_id then c.user_a else null end
  from public.conversations c
  where c.id = p_conversation_id;
$$;

-- Can this person read the message (member of its room / person in its conversation)?
create or replace function public.chat_can_read_message(p_message_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.messages m
    where m.id = p_message_id
      and (
        (m.room_id is not null and public.is_room_member(m.room_id, p_user_id))
        or (m.conversation_id is not null and public.is_conversation_participant(m.conversation_id, p_user_id))
      )
  );
$$;

-- Tell a private channel something happened. A failure to announce must never undo
-- the change itself, so it is swallowed.
create or replace function public.chat_announce(p_topic text, p_event text, p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform realtime.send(p_payload, p_event, p_topic, true);
  exception when others then
    null;
  end;
end;
$$;

-- The whole picture of one message, the same for every reader: who sent it, what
-- it replies to, reactions (with WHO reacted, so each browser can tell which are
-- its own), files and mentions. A deleted message shows no text.
create or replace function public.chat_message_view(p_message_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.id,
    'seq', m.seq,
    'roomId', m.room_id,
    'conversationId', m.conversation_id,
    'sender', jsonb_build_object(
      'id', m.sender_id,
      'username', p.username,
      'displayName', p.display_name,
      'avatarPath', p.avatar_path
    ),
    'body', case when m.deleted_at is null then m.body else '' end,
    'createdAt', m.created_at,
    'editedAt', m.edited_at,
    'deletedAt', m.deleted_at,
    'pinnedAt', m.pinned_at,
    'pinnedBy', m.pinned_by,
    'replyTo', case when m.reply_to is null then null else (
      select jsonb_build_object(
        'id', r.id,
        'seq', r.seq,
        'senderName', rp.display_name,
        'preview', case when r.deleted_at is null
          then public.chat_preview(r.body, exists (select 1 from public.message_attachments ra where ra.message_id = r.id))
          else '' end,
        'deleted', r.deleted_at is not null
      )
      from public.messages r
      join public.profiles rp on rp.id = r.sender_id
      where r.id = m.reply_to
    ) end,
    'reactions', coalesce((
      select jsonb_agg(jsonb_build_object('emoji', x.emoji, 'userIds', x.users) order by x.first_at, x.emoji)
      from (
        select rx.emoji, array_agg(rx.user_id order by rx.created_at, rx.user_id) as users, min(rx.created_at) as first_at
        from public.message_reactions rx
        where rx.message_id = m.id
        group by rx.emoji
      ) x
    ), '[]'::jsonb),
    'attachments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'fileName', a.file_name,
        'mimeType', a.mime_type,
        'sizeBytes', a.size_bytes
      ) order by a.created_at, a.id)
      from public.message_attachments a
      where a.message_id = m.id
    ), '[]'::jsonb),
    'mentions', coalesce((
      select jsonb_agg(jsonb_build_object('id', mp.id, 'username', mp.username) order by mp.username)
      from public.message_mentions mm
      join public.profiles mp on mp.id = mm.user_id
      where mm.message_id = m.id
    ), '[]'::jsonb)
  )
  from public.messages m
  join public.profiles p on p.id = m.sender_id
  where m.id = p_message_id;
$$;

revoke all on function public.chat_take(text, integer, integer) from public, anon, authenticated;
revoke all on function public.chat_clean_body(text) from public, anon, authenticated;
revoke all on function public.chat_mentioned_usernames(text) from public, anon, authenticated;
revoke all on function public.chat_preview(text, boolean) from public, anon, authenticated;
revoke all on function public.chat_reaction_allowed(text) from public, anon, authenticated;
revoke all on function public.chat_attachment_kind(text, text) from public, anon, authenticated;
revoke all on function public.conversation_other_user(uuid, uuid) from public, anon, authenticated;
revoke all on function public.chat_can_read_message(uuid, uuid) from public, anon, authenticated;
revoke all on function public.chat_announce(text, text, jsonb) from public, anon, authenticated;
revoke all on function public.chat_message_view(uuid) from public, anon, authenticated;
revoke all on function public.is_conversation_participant(uuid, uuid) from public, anon;
grant execute on function public.is_conversation_participant(uuid, uuid) to authenticated, service_role;


-- -----------------------------------------------------------------------------
-- 3. Conversations and presence
-- -----------------------------------------------------------------------------
-- Start (or find) the private conversation with a FRIEND. Idempotent: asking twice
-- gives the same conversation.
create or replace function public.get_or_create_conversation(p_other uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_id uuid;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if p_other is null or p_other = caller then
    raise exception 'invalid_person' using errcode = '22023';
  end if;
  if not public.are_friends(caller, p_other) then
    raise exception 'not_friends' using errcode = '42501';
  end if;
  perform public.chat_take('conversation', 30, 600);

  insert into public.conversations (user_a, user_b)
  values (least(caller, p_other), greatest(caller, p_other))
  on conflict (user_a, user_b) do nothing;

  select c.id into v_id
    from public.conversations c
   where c.user_a = least(caller, p_other) and c.user_b = greatest(caller, p_other);

  insert into public.conversation_participants (conversation_id, user_id)
  values (v_id, caller), (v_id, p_other)
  on conflict (conversation_id, user_id) do nothing;

  return v_id;
end;
$$;

-- "I have SONORA open." Called by the app every so often while a tab is visible.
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
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Sending
-- -----------------------------------------------------------------------------
-- Checks shared by both kinds of message: the attachments a message carries must
-- be the sender's own, checked ("ready"), not yet used, and from the same room or
-- conversation. Returns how many there are.
create or replace function public.chat_check_attachments(
  p_ids uuid[],
  p_room_id uuid,
  p_conversation_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  wanted integer := coalesce(cardinality(array(select distinct x from unnest(coalesce(p_ids, '{}'::uuid[])) as x)), 0);
  found integer;
begin
  if wanted > 4 then
    raise exception 'too_many_attachments' using errcode = '54000';
  end if;
  if wanted = 0 then
    return 0;
  end if;
  select count(*) into found
    from public.message_attachments a
   where a.id = any(p_ids)
     and a.uploader_id = caller
     and a.status = 'ready'
     and a.message_id is null
     and a.room_id is not distinct from p_room_id
     and a.conversation_id is not distinct from p_conversation_id;
  if found <> wanted then
    raise exception 'invalid_attachment' using errcode = '22023';
  end if;
  return wanted;
end;
$$;

-- Turn the @usernames of a new (or edited) message into mention rows. Only people
-- who can read the message count, and never the sender. Returns the new mentions.
create or replace function public.chat_store_mentions(p_message_id uuid, p_room_id uuid, p_body text)
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  fresh uuid[];
begin
  if p_room_id is null then
    return '{}'::uuid[];
  end if;
  -- Drop mentions the edit removed.
  delete from public.message_mentions mm
   where mm.message_id = p_message_id
     and mm.user_id not in (
       select p.id from public.profiles p
        where p.username = any (public.chat_mentioned_usernames(p_body))
     );
  with ins as (
    insert into public.message_mentions (message_id, user_id)
    select p_message_id, p.id
      from public.profiles p
      join public.room_members rm on rm.room_id = p_room_id and rm.user_id = p.id
     where p.username = any (public.chat_mentioned_usernames(p_body))
       and p.id <> caller
    on conflict (message_id, user_id) do nothing
    returning user_id
  )
  select coalesce(array_agg(user_id), '{}'::uuid[]) into fresh from ins;
  return fresh;
end;
$$;

-- Send a message to a room. The sender is the signed-in person; nothing else is
-- believed. Returns the message as every reader sees it.
create or replace function public.send_room_message(
  p_room_id uuid,
  p_body text,
  p_reply_to uuid default null,
  p_attachment_ids uuid[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_body text := public.chat_clean_body(p_body);
  v_files integer;
  v_id uuid;
  v_seq bigint;
  v_view jsonb;
  v_mentioned uuid[];
  v_notified uuid[];
  v_user uuid;
  v_preview text;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not public.is_room_member(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not public.room_is_open(p_room_id) then
    raise exception 'room_closed' using errcode = '55000';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'too_long' using errcode = '22001';
  end if;
  v_files := public.chat_check_attachments(p_attachment_ids, p_room_id, null);
  if v_body = '' and v_files = 0 then
    raise exception 'empty_message' using errcode = '22023';
  end if;
  if p_reply_to is not null and not exists (
    select 1 from public.messages r where r.id = p_reply_to and r.room_id = p_room_id
  ) then
    raise exception 'invalid_reply' using errcode = '22023';
  end if;
  perform public.chat_take('message', 30, 60);

  insert into public.messages (room_id, sender_id, body, reply_to)
  values (p_room_id, caller, v_body, p_reply_to)
  returning id, seq into v_id, v_seq;

  if v_files > 0 then
    update public.message_attachments set message_id = v_id
     where id = any (p_attachment_ids) and message_id is null and uploader_id = caller;
  end if;
  v_mentioned := public.chat_store_mentions(v_id, p_room_id, v_body);

  -- The sender has, of course, read their own message.
  insert into public.chat_room_state as s (room_id, user_id, last_read_seq, last_read_at)
  values (p_room_id, caller, v_seq, now())
  on conflict (room_id, user_id) do update
    set last_read_seq = greatest(s.last_read_seq, v_seq), last_read_at = now();

  v_preview := public.chat_preview(v_body, v_files > 0);

  -- Notifications. A mention reaches everyone mentioned (even a muted room) who
  -- wants mentions and is not looking at the room right now. Everyone else in the
  -- room gets ONE rolling "new messages" line, unless they muted the room, switched
  -- room messages off, or are looking at it.
  with ins as (
    insert into public.notifications as n (user_id, kind, group_key, actor_id, room_id, message_id, preview)
    select mm.user_id, 'mention', 'mention:' || v_id::text, caller, p_room_id, v_id, v_preview
      from public.message_mentions mm
      left join public.notification_preferences np on np.user_id = mm.user_id
      left join public.chat_room_state s on s.room_id = p_room_id and s.user_id = mm.user_id
     where mm.message_id = v_id
       and coalesce(np.mentions, true)
       and coalesce(s.viewing_until, '-infinity'::timestamptz) < now()
    on conflict (user_id, group_key) where read_at is null do nothing
    returning user_id
  ), ins2 as (
    insert into public.notifications as n (user_id, kind, group_key, actor_id, room_id, message_id, preview)
    select rm.user_id, 'room_message', 'room:' || p_room_id::text, caller, p_room_id, v_id, v_preview
      from public.room_members rm
      left join public.notification_preferences np on np.user_id = rm.user_id
      left join public.chat_room_state s on s.room_id = rm.room_id and s.user_id = rm.user_id
     where rm.room_id = p_room_id
       and rm.user_id <> caller
       and not (rm.user_id = any (v_mentioned) and coalesce(np.mentions, true))
       and coalesce(np.room_messages, true)
       and not coalesce(s.muted, false)
       and coalesce(s.viewing_until, '-infinity'::timestamptz) < now()
    on conflict (user_id, group_key) where read_at is null do update
      set count = n.count + 1,
          actor_id = excluded.actor_id,
          message_id = excluded.message_id,
          preview = excluded.preview,
          created_at = now()
    returning user_id
  )
  select coalesce(array_agg(u), '{}'::uuid[]) into v_notified
    from (select user_id as u from ins union select user_id from ins2) x;

  v_view := public.chat_message_view(v_id);
  perform public.chat_announce('chat:room:' || p_room_id::text, 'message', jsonb_build_object('kind', 'message', 'message', v_view));
  foreach v_user in array v_notified loop
    perform public.chat_announce('inbox:' || v_user::text, 'notification', jsonb_build_object('kind', 'notification'));
  end loop;
  return v_view;
end;
$$;

-- Send a message in a private conversation. Both people must still be friends.
create or replace function public.send_direct_message(
  p_conversation_id uuid,
  p_body text,
  p_reply_to uuid default null,
  p_attachment_ids uuid[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_body text := public.chat_clean_body(p_body);
  v_other uuid;
  v_files integer;
  v_id uuid;
  v_seq bigint;
  v_view jsonb;
  v_preview text;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  v_other := public.conversation_other_user(p_conversation_id, caller);
  if v_other is null or not public.is_conversation_participant(p_conversation_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not public.are_friends(caller, v_other) then
    raise exception 'not_friends' using errcode = '42501';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'too_long' using errcode = '22001';
  end if;
  v_files := public.chat_check_attachments(p_attachment_ids, null, p_conversation_id);
  if v_body = '' and v_files = 0 then
    raise exception 'empty_message' using errcode = '22023';
  end if;
  if p_reply_to is not null and not exists (
    select 1 from public.messages r where r.id = p_reply_to and r.conversation_id = p_conversation_id
  ) then
    raise exception 'invalid_reply' using errcode = '22023';
  end if;
  perform public.chat_take('message', 30, 60);

  insert into public.messages (conversation_id, sender_id, body, reply_to)
  values (p_conversation_id, caller, v_body, p_reply_to)
  returning id, seq into v_id, v_seq;

  if v_files > 0 then
    update public.message_attachments set message_id = v_id
     where id = any (p_attachment_ids) and message_id is null and uploader_id = caller;
  end if;

  update public.conversations set last_message_at = now() where id = p_conversation_id;
  update public.conversation_participants
     set last_read_seq = greatest(last_read_seq, v_seq), last_read_at = now()
   where conversation_id = p_conversation_id and user_id = caller;

  v_preview := public.chat_preview(v_body, v_files > 0);

  -- One rolling "new messages" line for the other person, unless they muted this
  -- conversation, switched direct-message notifications off, or are looking at it.
  insert into public.notifications as n (user_id, kind, group_key, actor_id, conversation_id, message_id, preview)
  select cp.user_id, 'direct_message', 'dm:' || p_conversation_id::text, caller, p_conversation_id, v_id, v_preview
    from public.conversation_participants cp
    left join public.notification_preferences np on np.user_id = cp.user_id
   where cp.conversation_id = p_conversation_id
     and cp.user_id = v_other
     and coalesce(np.direct_messages, true)
     and not cp.muted
     and coalesce(cp.viewing_until, '-infinity'::timestamptz) < now()
  on conflict (user_id, group_key) where read_at is null do update
    set count = n.count + 1,
        actor_id = excluded.actor_id,
        message_id = excluded.message_id,
        preview = excluded.preview,
        created_at = now();

  v_view := public.chat_message_view(v_id);
  perform public.chat_announce('chat:conv:' || p_conversation_id::text, 'message', jsonb_build_object('kind', 'message', 'message', v_view));
  -- The conversation list and the unread badges of both people (and their other tabs).
  perform public.chat_announce('inbox:' || v_other::text, 'dm', jsonb_build_object('kind', 'dm', 'conversationId', p_conversation_id));
  perform public.chat_announce('inbox:' || caller::text, 'dm', jsonb_build_object('kind', 'dm', 'conversationId', p_conversation_id));
  return v_view;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Changing and removing messages
-- -----------------------------------------------------------------------------
-- Edit your own message. Mentions are recalculated; people newly mentioned get a
-- notification, people already notified do not get a second one.
create or replace function public.edit_message(p_message_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_body text := public.chat_clean_body(p_body);
  m public.messages%rowtype;
  v_fresh uuid[];
  v_user uuid;
  v_view jsonb;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select * into m from public.messages where id = p_message_id;
  if not found or m.deleted_at is not null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if m.sender_id <> caller then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if m.room_id is not null then
    if not public.is_room_member(m.room_id, caller) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if not public.room_is_open(m.room_id) then
      raise exception 'room_closed' using errcode = '55000';
    end if;
  elsif not public.is_conversation_participant(m.conversation_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'too_long' using errcode = '22001';
  end if;
  if v_body = '' and not exists (select 1 from public.message_attachments a where a.message_id = m.id) then
    raise exception 'empty_message' using errcode = '22023';
  end if;
  if v_body = m.body then
    return public.chat_message_view(m.id);
  end if;
  perform public.chat_take('edit', 30, 60);

  update public.messages set body = v_body, edited_at = now() where id = m.id;
  v_fresh := public.chat_store_mentions(m.id, m.room_id, v_body);

  if m.room_id is not null and cardinality(v_fresh) > 0 then
    for v_user in
      select mm.user_id
        from public.message_mentions mm
        left join public.notification_preferences np on np.user_id = mm.user_id
        left join public.chat_room_state s on s.room_id = m.room_id and s.user_id = mm.user_id
       where mm.message_id = m.id
         and mm.user_id = any (v_fresh)
         and coalesce(np.mentions, true)
         and coalesce(s.viewing_until, '-infinity'::timestamptz) < now()
    loop
      insert into public.notifications (user_id, kind, group_key, actor_id, room_id, message_id, preview)
      values (v_user, 'mention', 'mention:' || m.id::text, caller, m.room_id, m.id,
              public.chat_preview(v_body, exists (select 1 from public.message_attachments a where a.message_id = m.id)))
      on conflict (user_id, group_key) where read_at is null do nothing;
      perform public.chat_announce('inbox:' || v_user::text, 'notification', jsonb_build_object('kind', 'notification'));
    end loop;
  end if;

  v_view := public.chat_message_view(m.id);
  perform public.chat_announce(
    case when m.room_id is not null then 'chat:room:' || m.room_id::text else 'chat:conv:' || m.conversation_id::text end,
    'edited',
    jsonb_build_object('kind', 'edited', 'message', v_view)
  );
  return v_view;
end;
$$;

-- Delete a message: your own, or (in a room) anyone's if you are the host or a
-- Moderator. The message stays as a "deleted" marker; its text, files, reactions
-- and mentions go. Returns the storage paths of the files that were attached: the
-- app removes them from Storage next (the same person's session does it, and the
-- Storage rules allow exactly this person to).
create or replace function public.delete_message(p_message_id uuid)
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  m public.messages%rowtype;
  v_paths text[];
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select * into m from public.messages where id = p_message_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if m.room_id is not null then
    if not public.is_room_member(m.room_id, caller) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if m.sender_id <> caller and not public.is_room_manager(m.room_id, caller) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  else
    if not public.is_conversation_participant(m.conversation_id, caller) or m.sender_id <> caller then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  end if;
  if m.deleted_at is not null then
    return '{}'::text[];
  end if;

  select coalesce(array_agg(a.storage_path), '{}'::text[]) into v_paths
    from public.message_attachments a where a.message_id = m.id;
  delete from public.message_attachments where message_id = m.id;
  delete from public.message_reactions where message_id = m.id;
  delete from public.message_mentions where message_id = m.id;
  -- Notifications about this one message go; rolling lines keep their count but
  -- lose the text.
  delete from public.notifications where message_id = m.id and kind in ('mention', 'reaction');
  update public.notifications set preview = '' where message_id = m.id;
  update public.messages
     set body = '', deleted_at = now(), pinned_at = null, pinned_by = null
   where id = m.id;

  perform public.chat_announce(
    case when m.room_id is not null then 'chat:room:' || m.room_id::text else 'chat:conv:' || m.conversation_id::text end,
    'deleted',
    jsonb_build_object('kind', 'deleted', 'message', public.chat_message_view(m.id))
  );
  if m.conversation_id is not null then
    perform public.chat_announce('inbox:' || public.conversation_other_user(m.conversation_id, caller)::text, 'dm',
      jsonb_build_object('kind', 'dm', 'conversationId', m.conversation_id));
    perform public.chat_announce('inbox:' || caller::text, 'dm',
      jsonb_build_object('kind', 'dm', 'conversationId', m.conversation_id));
  end if;
  return v_paths;
end;
$$;

-- React with one of the allowed emoji, or take the same reaction back. Returns
-- true when the reaction is now there. The author hears about it once.
create or replace function public.toggle_reaction(p_message_id uuid, p_emoji text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  m public.messages%rowtype;
  v_added boolean;
  v_view jsonb;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not public.chat_reaction_allowed(p_emoji) then
    raise exception 'invalid_emoji' using errcode = '22023';
  end if;
  select * into m from public.messages where id = p_message_id;
  if not found or m.deleted_at is not null or not public.chat_can_read_message(m.id, caller) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if m.room_id is not null then
    if not public.room_is_open(m.room_id) then
      raise exception 'room_closed' using errcode = '55000';
    end if;
  elsif not public.are_friends(caller, public.conversation_other_user(m.conversation_id, caller)) then
    raise exception 'not_friends' using errcode = '42501';
  end if;
  perform public.chat_take('reaction', 60, 60);

  delete from public.message_reactions
   where message_id = m.id and user_id = caller and emoji = p_emoji;
  if found then
    v_added := false;
    -- Nobody else reacts any more: the unread "reacted" note is no longer true.
    delete from public.notifications n
     where n.group_key = 'reaction:' || m.id::text and n.read_at is null
       and not exists (
         select 1 from public.message_reactions r where r.message_id = m.id and r.user_id <> m.sender_id
       );
  else
    v_added := true;
    insert into public.message_reactions (message_id, user_id, emoji) values (m.id, caller, p_emoji);
    if m.sender_id <> caller then
      insert into public.notifications as n (user_id, kind, group_key, actor_id, room_id, conversation_id, message_id, preview)
      select m.sender_id, 'reaction', 'reaction:' || m.id::text, caller, m.room_id, m.conversation_id, m.id, p_emoji
        from (select 1) one
        left join public.notification_preferences np on np.user_id = m.sender_id
        left join public.chat_room_state s on s.room_id = m.room_id and s.user_id = m.sender_id
        left join public.conversation_participants cp on cp.conversation_id = m.conversation_id and cp.user_id = m.sender_id
       where coalesce(np.reactions, true)
         and coalesce(s.viewing_until, cp.viewing_until, '-infinity'::timestamptz) < now()
      on conflict (user_id, group_key) where read_at is null do update
        set count = n.count + 1, actor_id = excluded.actor_id, preview = excluded.preview, created_at = now();
      perform public.chat_announce('inbox:' || m.sender_id::text, 'notification', jsonb_build_object('kind', 'notification'));
    end if;
  end if;

  v_view := public.chat_message_view(m.id);
  perform public.chat_announce(
    case when m.room_id is not null then 'chat:room:' || m.room_id::text else 'chat:conv:' || m.conversation_id::text end,
    'reactions',
    jsonb_build_object('kind', 'reactions', 'messageId', m.id, 'reactions', v_view -> 'reactions')
  );
  return jsonb_build_object('added', v_added, 'reactions', v_view -> 'reactions');
end;
$$;

-- Pin or unpin a room message. Only the host and Moderators, at most 10 at once.
create or replace function public.pin_message(p_message_id uuid, p_pinned boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  m public.messages%rowtype;
  v_view jsonb;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select * into m from public.messages where id = p_message_id;
  if not found or m.room_id is null or m.deleted_at is not null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not public.is_room_manager(m.room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not public.room_is_open(m.room_id) then
    raise exception 'room_closed' using errcode = '55000';
  end if;
  perform public.chat_take('pin', 30, 60);

  if coalesce(p_pinned, false) then
    if m.pinned_at is null and (
      select count(*) from public.messages x where x.room_id = m.room_id and x.pinned_at is not null
    ) >= 10 then
      raise exception 'too_many_pins' using errcode = '54000';
    end if;
    update public.messages set pinned_at = coalesce(pinned_at, now()), pinned_by = coalesce(pinned_by, caller) where id = m.id;
  else
    update public.messages set pinned_at = null, pinned_by = null where id = m.id;
  end if;

  v_view := public.chat_message_view(m.id);
  perform public.chat_announce('chat:room:' || m.room_id::text, 'pinned', jsonb_build_object('kind', 'pinned', 'message', v_view));
  return v_view;
end;
$$;


-- -----------------------------------------------------------------------------
-- 6. Reading: pages of messages, conversations, search, files
-- -----------------------------------------------------------------------------
-- Escape the characters that mean something in a LIKE pattern, so a search for
-- "100%" or "a_b" looks for exactly that.
create or replace function public.chat_like_escape(p_text text)
returns text
language sql
immutable
set search_path = ''
as $$
  select replace(replace(replace(coalesce(p_text, ''), '\', '\\'), '%', '\%'), '_', '\_');
$$;

-- Where a person has read up to in a room's chat. Without a saved position it is
-- "everything from before they joined" (so a new member does not see a pile of
-- unread messages they could never have seen).
create or replace function public.chat_room_read_seq(p_room_id uuid, p_user_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.last_read_seq from public.chat_room_state s where s.room_id = p_room_id and s.user_id = p_user_id),
    (select coalesce(max(m.seq), 0)
       from public.messages m
       join public.room_members rm on rm.room_id = m.room_id and rm.user_id = p_user_id
      where m.room_id = p_room_id and m.created_at < rm.joined_at),
    0
  );
$$;

-- One conversation as one person sees it: the other person (and whether they are
-- online, which only friends can see), unread count, last message, read positions.
create or replace function public.chat_conversation_row(p_conversation_id uuid, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id,
    'other', jsonb_build_object(
      'id', op.id,
      'username', op.username,
      'displayName', op.display_name,
      'avatarPath', op.avatar_path
    ),
    'isFriend', public.are_friends(p_viewer, op.id),
    'lastSeenAt', case when public.are_friends(p_viewer, op.id) then up.last_seen_at end,
    'online', coalesce(public.are_friends(p_viewer, op.id) and up.last_seen_at > now() - interval '2 minutes', false),
    'muted', cp.muted,
    'readSeq', cp.last_read_seq,
    'otherReadSeq', ocp.last_read_seq,
    'unread', (
      select count(*) from public.messages m
       where m.conversation_id = c.id and m.seq > cp.last_read_seq
         and m.sender_id <> p_viewer and m.deleted_at is null
    ),
    'lastMessageAt', c.last_message_at,
    'lastMessage', (
      select jsonb_build_object(
        'id', lm.id,
        'seq', lm.seq,
        'senderId', lm.sender_id,
        'preview', case when lm.deleted_at is null
          then public.chat_preview(lm.body, exists (select 1 from public.message_attachments la where la.message_id = lm.id))
          else '' end,
        'deleted', lm.deleted_at is not null,
        'createdAt', lm.created_at
      )
      from public.messages lm
      where lm.conversation_id = c.id
      order by lm.seq desc
      limit 1
    )
  )
  from public.conversations c
  join public.conversation_participants cp on cp.conversation_id = c.id and cp.user_id = p_viewer
  join public.conversation_participants ocp on ocp.conversation_id = c.id and ocp.user_id <> p_viewer
  join public.profiles op on op.id = ocp.user_id
  left join public.user_presence up on up.user_id = op.id
  where c.id = p_conversation_id;
$$;

revoke all on function public.chat_like_escape(text) from public, anon, authenticated;
revoke all on function public.chat_room_read_seq(uuid, uuid) from public, anon, authenticated;
revoke all on function public.chat_conversation_row(uuid, uuid) from public, anon, authenticated;
revoke all on function public.chat_check_attachments(uuid[], uuid, uuid) from public, anon, authenticated;
revoke all on function public.chat_store_mentions(uuid, uuid, text) from public, anon, authenticated;

-- A page of a room's messages, newest last, older ones before p_before_seq.
create or replace function public.list_room_messages(
  p_room_id uuid,
  p_before_seq bigint default null,
  p_limit integer default 30
)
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
  if not public.is_room_member(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  with page as (
    select m.id, m.seq
      from public.messages m
     where m.room_id = p_room_id and (p_before_seq is null or m.seq < p_before_seq)
     order by m.seq desc
     limit v_limit + 1
  ), kept as (
    select * from page order by seq desc limit v_limit
  )
  select jsonb_build_object(
    'messages', coalesce((select jsonb_agg(public.chat_message_view(k.id) order by k.seq) from kept k), '[]'::jsonb),
    'hasMore', (select count(*) from page) > v_limit
  ) into v_result;
  return v_result || jsonb_build_object(
    'readSeq', public.chat_room_read_seq(p_room_id, caller),
    'muted', coalesce((select s.muted from public.chat_room_state s where s.room_id = p_room_id and s.user_id = caller), false)
  );
end;
$$;

-- The pinned messages of a room, newest pin first.
create or replace function public.list_pinned_messages(p_room_id uuid)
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
  if not public.is_room_member(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(public.chat_message_view(x.id) order by x.pinned_at desc)
    from (
      select m.id, m.pinned_at from public.messages m
       where m.room_id = p_room_id and m.pinned_at is not null and m.deleted_at is null
       order by m.pinned_at desc
       limit 10
    ) x
  ), '[]'::jsonb);
end;
$$;

-- A page of a conversation's messages. Also says how far each person has read.
create or replace function public.list_direct_messages(
  p_conversation_id uuid,
  p_before_seq bigint default null,
  p_limit integer default 30
)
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
  if not public.is_conversation_participant(p_conversation_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  with page as (
    select m.id, m.seq
      from public.messages m
     where m.conversation_id = p_conversation_id and (p_before_seq is null or m.seq < p_before_seq)
     order by m.seq desc
     limit v_limit + 1
  ), kept as (
    select * from page order by seq desc limit v_limit
  )
  select jsonb_build_object(
    'messages', coalesce((select jsonb_agg(public.chat_message_view(k.id) order by k.seq) from kept k), '[]'::jsonb),
    'hasMore', (select count(*) from page) > v_limit
  ) into v_result;
  return v_result;
end;
$$;

-- One conversation (for opening it from a link or the friends page).
create or replace function public.get_conversation(p_conversation_id uuid)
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
  if not public.is_conversation_participant(p_conversation_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return public.chat_conversation_row(p_conversation_id, caller);
end;
$$;

-- The caller's conversations that have at least one message, most recent first,
-- optionally only those with a person whose name or username matches.
create or replace function public.list_conversations(p_search text default null, p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_pattern text := case when btrim(coalesce(p_search, '')) = '' then null
                         else '%' || public.chat_like_escape(btrim(p_search)) || '%' end;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  return coalesce((
    select jsonb_agg(public.chat_conversation_row(x.id, caller) order by x.newest desc)
    from (
      -- Newest first by the number of each conversation's latest message: unlike a
      -- clock time, that never ties.
      select c.id, lm.newest
        from public.conversation_participants cp
        join public.conversations c on c.id = cp.conversation_id
        join public.profiles op on op.id = case when c.user_a = caller then c.user_b else c.user_a end
        cross join lateral (
          select max(m.seq) as newest from public.messages m where m.conversation_id = c.id
        ) lm
       where cp.user_id = caller
         and lm.newest is not null
         and (v_pattern is null
              or op.username ilike v_pattern escape '\'
              or op.display_name ilike v_pattern escape '\')
       order by lm.newest desc
       limit v_limit
    ) x
  ), '[]'::jsonb);
end;
$$;

-- Search message text and shared file names in everything the caller may read (or
-- in one room or one conversation). Newest first; p_before_seq pages on.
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

-- The files shared in one room or conversation, newest first (a page counts
-- messages, each carrying at most four files).
create or replace function public.list_shared_files(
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
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_result jsonb;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if (p_room_id is null) = (p_conversation_id is null) then
    raise exception 'invalid_scope' using errcode = '22023';
  end if;
  if p_room_id is not null and not public.is_room_member(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_conversation_id is not null and not public.is_conversation_participant(p_conversation_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  with page as (
    select m.id, m.seq
      from public.messages m
     where m.deleted_at is null
       and m.room_id is not distinct from p_room_id
       and m.conversation_id is not distinct from p_conversation_id
       and (p_before_seq is null or m.seq < p_before_seq)
       and exists (select 1 from public.message_attachments a where a.message_id = m.id and a.status = 'ready')
     order by m.seq desc
     limit v_limit + 1
  ), kept as (
    select * from page order by seq desc limit v_limit
  )
  select jsonb_build_object(
    'files', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id,
        'fileName', a.file_name,
        'mimeType', a.mime_type,
        'sizeBytes', a.size_bytes,
        'messageId', m.id,
        'seq', m.seq,
        'senderId', m.sender_id,
        'senderName', p.display_name,
        'createdAt', m.created_at
      ) order by m.seq desc, a.created_at, a.id)
      from kept k
      join public.messages m on m.id = k.id
      join public.profiles p on p.id = m.sender_id
      join public.message_attachments a on a.message_id = m.id and a.status = 'ready'
    ), '[]'::jsonb),
    'hasMore', (select count(*) from page) > v_limit
  ) into v_result;
  return v_result;
end;
$$;

-- One message (to open a link to it).
create or replace function public.get_message(p_message_id uuid)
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
  if not public.chat_can_read_message(p_message_id, caller) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return public.chat_message_view(p_message_id);
end;
$$;


-- -----------------------------------------------------------------------------
-- 7. Read positions, muting, unread counts
-- -----------------------------------------------------------------------------
-- "I have read this room's chat up to here." p_viewing says whether the person is
-- looking at it right now (which keeps new messages from raising notifications
-- for the next 90 seconds). Notifications for what they have now read are marked
-- read too.
create or replace function public.mark_room_read(
  p_room_id uuid,
  p_seq bigint default null,
  p_viewing boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_max bigint;
  v_ptr bigint;
  v_before bigint;
  v_changed integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not public.is_room_member(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform public.chat_take('read', 120, 60);

  select coalesce(max(m.seq), 0) into v_max from public.messages m where m.room_id = p_room_id;
  v_before := public.chat_room_read_seq(p_room_id, caller);
  v_ptr := greatest(least(coalesce(p_seq, v_max), v_max), v_before);

  insert into public.chat_room_state as s (room_id, user_id, last_read_seq, last_read_at, viewing_until)
  values (p_room_id, caller, v_ptr, now(), case when coalesce(p_viewing, true) then now() + interval '90 seconds' end)
  on conflict (room_id, user_id) do update
    set last_read_seq = greatest(s.last_read_seq, excluded.last_read_seq),
        last_read_at = now(),
        viewing_until = excluded.viewing_until;

  update public.notifications n
     set read_at = now()
   where n.user_id = caller
     and n.room_id = p_room_id
     and n.read_at is null
     and n.kind in ('room_message', 'mention', 'reaction')
     and (n.message_id is null
          or exists (select 1 from public.messages mm where mm.id = n.message_id and mm.seq <= v_ptr));
  get diagnostics v_changed = row_count;
  if v_changed > 0 or v_ptr > v_before then
    perform public.chat_announce('inbox:' || caller::text, 'read', jsonb_build_object('kind', 'read', 'roomId', p_room_id));
  end if;
end;
$$;

-- The same for a private conversation. The other person is told how far you have
-- read, so their messages can show "Read".
create or replace function public.mark_conversation_read(
  p_conversation_id uuid,
  p_seq bigint default null,
  p_viewing boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_max bigint;
  v_ptr bigint;
  v_before bigint;
  v_changed integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if not public.is_conversation_participant(p_conversation_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform public.chat_take('read', 120, 60);

  select coalesce(max(m.seq), 0) into v_max from public.messages m where m.conversation_id = p_conversation_id;
  select cp.last_read_seq into v_before
    from public.conversation_participants cp
   where cp.conversation_id = p_conversation_id and cp.user_id = caller;
  v_ptr := greatest(least(coalesce(p_seq, v_max), v_max), v_before);

  update public.conversation_participants cp
     set last_read_seq = v_ptr,
         last_read_at = now(),
         viewing_until = case when coalesce(p_viewing, true) then now() + interval '90 seconds' end
   where cp.conversation_id = p_conversation_id and cp.user_id = caller;

  update public.notifications n
     set read_at = now()
   where n.user_id = caller
     and n.conversation_id = p_conversation_id
     and n.read_at is null
     and (n.message_id is null
          or exists (select 1 from public.messages mm where mm.id = n.message_id and mm.seq <= v_ptr));
  get diagnostics v_changed = row_count;

  if v_ptr > v_before then
    perform public.chat_announce('chat:conv:' || p_conversation_id::text, 'read',
      jsonb_build_object('kind', 'read', 'userId', caller, 'seq', v_ptr));
  end if;
  if v_changed > 0 or v_ptr > v_before then
    perform public.chat_announce('inbox:' || caller::text, 'read', jsonb_build_object('kind', 'read', 'conversationId', p_conversation_id));
  end if;
end;
$$;

-- Mute or unmute one room's chat (mentions of you still get through).
create or replace function public.set_room_chat_muted(p_room_id uuid, p_muted boolean)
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
  if not public.is_room_member(p_room_id, caller) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform public.chat_take('settings', 60, 60);
  insert into public.chat_room_state as s (room_id, user_id, last_read_seq, muted)
  values (p_room_id, caller, public.chat_room_read_seq(p_room_id, caller), coalesce(p_muted, false))
  on conflict (room_id, user_id) do update set muted = excluded.muted;
end;
$$;

-- Mute or unmute one private conversation.
create or replace function public.set_conversation_muted(p_conversation_id uuid, p_muted boolean)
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
  perform public.chat_take('settings', 60, 60);
  update public.conversation_participants
     set muted = coalesce(p_muted, false)
   where conversation_id = p_conversation_id and user_id = caller;
  if not found then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end;
$$;

-- The numbers for the badges: unread notifications, unread private messages, and
-- unread chat messages in each of the person's open rooms.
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


-- -----------------------------------------------------------------------------
-- 8. Notifications and preferences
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
        'messageSeq', (select m.seq from public.messages m where m.id = k.message_id)
      ) order by k.created_at desc, k.id)
      from kept k
      left join public.profiles ap on ap.id = k.actor_id
      left join public.rooms r on r.id = k.room_id
    ), '[]'::jsonb),
    'hasMore', (select count(*) from page) > v_limit
  ) into v_result;
  return v_result;
end;
$$;

-- Mark notifications read: the given ones, or all of them.
create or replace function public.mark_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_changed integer;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  update public.notifications n
     set read_at = now()
   where n.user_id = caller and n.read_at is null
     and (p_ids is null or n.id = any (p_ids));
  get diagnostics v_changed = row_count;
  if v_changed > 0 then
    perform public.chat_announce('inbox:' || caller::text, 'read', jsonb_build_object('kind', 'read'));
  end if;
  return v_changed;
end;
$$;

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
      'reactions', np.reactions
    )
    from public.notification_preferences np
    where np.user_id = caller
  ), jsonb_build_object('directMessages', true, 'roomMessages', true, 'mentions', true, 'reactions', true));
end;
$$;

-- Change what you want to hear about. A null leaves that one as it is.
create or replace function public.set_notification_preferences(
  p_direct_messages boolean default null,
  p_room_messages boolean default null,
  p_mentions boolean default null,
  p_reactions boolean default null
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
  insert into public.notification_preferences as np (user_id, direct_messages, room_messages, mentions, reactions)
  values (caller, coalesce(p_direct_messages, true), coalesce(p_room_messages, true), coalesce(p_mentions, true), coalesce(p_reactions, true))
  on conflict (user_id) do update
    set direct_messages = coalesce(p_direct_messages, np.direct_messages),
        room_messages = coalesce(p_room_messages, np.room_messages),
        mentions = coalesce(p_mentions, np.mentions),
        reactions = coalesce(p_reactions, np.reactions),
        updated_at = now();
  return public.get_notification_preferences();
end;
$$;


-- -----------------------------------------------------------------------------
-- 9. Files
-- -----------------------------------------------------------------------------
-- Step 1 of an upload: the database approves it (or refuses) and records a
-- "pending" file for ONE exact path. Storage will accept bytes only for a path
-- that has such a row (see the Storage rules below), so this is the real gate:
-- type allowlist, size ceiling, rate, membership, room open, friendship.
create or replace function public.prepare_attachment(
  p_room_id uuid,
  p_conversation_id uuid,
  p_file_name text,
  p_mime text,
  p_size bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_name text;
  v_ext text;
  v_kind text;
  v_other uuid;
  v_id uuid := gen_random_uuid();
  v_path text;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if (p_room_id is null) = (p_conversation_id is null) then
    raise exception 'invalid_scope' using errcode = '22023';
  end if;
  if p_room_id is not null then
    if not public.is_room_member(p_room_id, caller) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if not public.room_is_open(p_room_id) then
      raise exception 'room_closed' using errcode = '55000';
    end if;
  else
    v_other := public.conversation_other_user(p_conversation_id, caller);
    if v_other is null or not public.is_conversation_participant(p_conversation_id, caller) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if not public.are_friends(caller, v_other) then
      raise exception 'not_friends' using errcode = '42501';
    end if;
  end if;

  -- The name people will see: no folders, no control characters, at most 120.
  v_name := regexp_replace(coalesce(p_file_name, ''), '^.*[/\\]', '');
  v_name := btrim(regexp_replace(v_name, '[\u0001-\u001F\u007F\u202A-\u202E\u2066-\u2069]', '', 'g'));
  if char_length(v_name) > 120 then
    v_name := right(v_name, 120);
  end if;
  if v_name = '' or v_name in ('.', '..') then
    raise exception 'invalid_file' using errcode = '22023';
  end if;

  v_ext := lower(substring(v_name from '\.([A-Za-z0-9]{1,5})$'));
  v_kind := public.chat_attachment_kind(lower(coalesce(p_mime, '')), coalesce(v_ext, ''));
  if v_kind is null then
    raise exception 'file_type_not_allowed' using errcode = '22023';
  end if;
  if p_size is null or p_size < 1 then
    raise exception 'invalid_file' using errcode = '22023';
  end if;
  if p_size > 52428800 then
    raise exception 'file_too_large' using errcode = '54000';
  end if;

  perform public.chat_take('upload', 20, 600);
  if (
    select count(*) from public.message_attachments a
     where a.uploader_id = caller and a.status = 'pending' and a.created_at > now() - interval '1 hour'
  ) >= 8 then
    raise exception 'too_many_pending' using errcode = '54000';
  end if;

  v_path := case when p_room_id is not null
                 then 'room/' || p_room_id::text
                 else 'dm/' || p_conversation_id::text end
            || '/' || caller::text || '/' || v_id::text || '.' || v_ext;

  insert into public.message_attachments (id, uploader_id, room_id, conversation_id, storage_path, file_name, mime_type, size_bytes)
  values (v_id, caller, p_room_id, p_conversation_id, v_path, v_name, lower(p_mime), p_size);

  return jsonb_build_object('id', v_id, 'path', v_path, 'kind', v_kind, 'fileName', v_name);
end;
$$;

-- Step 3: the upload has happened (and the app has looked at the file's first
-- bytes). Storage's OWN record of the object must match what was approved: it
-- exists, and has the approved size and type. Only then is the file "ready" and
-- usable in a message. Anything else is an error, and the app discards the file.
create or replace function public.complete_attachment(p_attachment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  a public.message_attachments%rowtype;
  v_size bigint;
  v_mime text;
  v_found boolean;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select * into a from public.message_attachments where id = p_attachment_id;
  if not found or a.uploader_id <> caller then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if a.status = 'ready' then
    return jsonb_build_object('id', a.id, 'fileName', a.file_name, 'mimeType', a.mime_type, 'sizeBytes', a.size_bytes);
  end if;

  -- Storage records the object's size and type in "metadata". The usual keys are "size" and
  -- "mimetype"; "contentLength" and "contentType" are accepted as other spellings of the same facts.
  select true,
         coalesce(o.metadata ->> 'size', o.metadata ->> 'contentLength')::bigint,
         coalesce(o.metadata ->> 'mimetype', o.metadata ->> 'contentType')
    into v_found, v_size, v_mime
    from storage.objects o
   where o.bucket_id = 'chat-media' and o.name = a.storage_path;
  if v_found is not true then
    raise exception 'upload_missing' using errcode = '55000';
  end if;
  if v_size is distinct from a.size_bytes or lower(v_mime) is distinct from a.mime_type then
    raise exception 'upload_mismatch' using errcode = '22023';
  end if;

  update public.message_attachments set status = 'ready', verified_at = now() where id = a.id;
  return jsonb_build_object('id', a.id, 'fileName', a.file_name, 'mimeType', a.mime_type, 'sizeBytes', a.size_bytes);
end;
$$;

-- Cancel or clean up a file that is not in a message yet. Returns its storage
-- path so the app can remove the bytes (null when there was nothing to discard).
create or replace function public.discard_attachment(p_attachment_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_path text;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  delete from public.message_attachments a
   where a.id = p_attachment_id and a.uploader_id = caller and a.message_id is null
  returning a.storage_path into v_path;
  return v_path;
end;
$$;

-- What the app's server needs to look at an upload that is waiting to be checked:
-- where it is and what it was approved as. Only the uploader can ask.
create or replace function public.get_pending_attachment(p_attachment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  a public.message_attachments%rowtype;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select * into a from public.message_attachments
   where id = p_attachment_id and uploader_id = caller and status = 'pending';
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', a.id, 'path', a.storage_path, 'fileName', a.file_name, 'mimeType', a.mime_type, 'sizeBytes', a.size_bytes);
end;
$$;

-- Files the caller started and never used (abandoned uploads, files attached in
-- the composer and never sent). Their rows are removed and their paths returned
-- so the app can delete the bytes. Called each time the person prepares an upload.
create or replace function public.take_stale_attachments()
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  v_paths text[];
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  with gone as (
    delete from public.message_attachments a
     where a.uploader_id = caller
       and a.message_id is null
       and ((a.status = 'pending' and a.created_at < now() - interval '1 hour')
            or (a.status = 'ready' and a.created_at < now() - interval '24 hours'))
    returning a.storage_path
  )
  select coalesce(array_agg(storage_path), '{}'::text[]) into v_paths from gone;
  return v_paths;
end;
$$;

-- May this person see this file? Yes for people who can read the message it is
-- in; the uploader can also see a ready file they have not sent yet. Returns what
-- the app needs to mint a short-lived link, or raises.
create or replace function public.get_attachment_access(p_attachment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  a public.message_attachments%rowtype;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select * into a from public.message_attachments where id = p_attachment_id and status = 'ready';
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if a.message_id is not null then
    if not public.chat_can_read_message(a.message_id, caller) then
      raise exception 'not_found' using errcode = 'P0002';
    end if;
  elsif a.uploader_id <> caller then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform public.chat_take('file_link', 300, 60);
  return jsonb_build_object(
    'id', a.id,
    'path', a.storage_path,
    'fileName', a.file_name,
    'mimeType', a.mime_type,
    'sizeBytes', a.size_bytes,
    'kind', public.chat_attachment_kind(a.mime_type, lower(substring(a.file_name from '\.([A-Za-z0-9]{1,5})$')))
  );
end;
$$;


-- -----------------------------------------------------------------------------
-- 10. Storage: the private "chat-media" bucket
-- -----------------------------------------------------------------------------
-- PRIVATE (not public): nothing here has an address anyone can open. Storage
-- itself enforces 50 MB and the allowed types, whoever uploads and however.
-- Object paths: room/<room id>/<uploader id>/<uuid>.<ext>
--               dm/<conversation id>/<uploader id>/<uuid>.<ext>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'chat-media',
  'chat-media',
  false,
  52428800,
  array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'video/mp4', 'video/webm',
    'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg',
    'application/pdf', 'text/plain', 'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Does the path have the shape we create (and nothing else)?
create or replace function public.chat_object_shape_ok(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_name ~ '^(room|dm)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,5}$', false);
$$;

-- Is this person in the room / conversation the object's path points at?
create or replace function public.chat_object_in_scope(p_name text, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not public.chat_object_shape_ok(p_name) then false
    when split_part(p_name, '/', 1) = 'room' then public.is_room_member(split_part(p_name, '/', 2)::uuid, p_user)
    else public.is_conversation_participant(split_part(p_name, '/', 2)::uuid, p_user)
  end;
$$;

-- Upload: only to a path the database approved for THIS person (a pending file,
-- less than an hour old), into their own folder, while still in the room/chat.
create or replace function public.can_upload_chat_object(p_name text, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.chat_object_shape_ok(p_name)
     and split_part(p_name, '/', 3) = p_user::text
     and public.chat_object_in_scope(p_name, p_user)
     and exists (
       select 1 from public.message_attachments a
        where a.storage_path = p_name
          and a.uploader_id = p_user
          and a.status = 'pending'
          and a.created_at > now() - interval '1 hour'
     );
$$;

-- Read: people in the room/conversation, for files that are ready and in a
-- message; the uploader can also read their own file before sending it.
create or replace function public.can_read_chat_object(p_name text, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.chat_object_shape_ok(p_name)
     and public.chat_object_in_scope(p_name, p_user)
     and (
       split_part(p_name, '/', 3) = p_user::text
       or exists (
         select 1 from public.message_attachments a
          where a.storage_path = p_name and a.status = 'ready' and a.message_id is not null
       )
     );
$$;

-- Remove: the uploader, or (for room files) the host or a Moderator of the room.
create or replace function public.can_remove_chat_object(p_name text, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.chat_object_shape_ok(p_name)
     and (
       split_part(p_name, '/', 3) = p_user::text
       or (split_part(p_name, '/', 1) = 'room' and public.is_room_manager(split_part(p_name, '/', 2)::uuid, p_user))
     );
$$;

revoke all on function public.chat_object_shape_ok(text) from public, anon;
revoke all on function public.chat_object_in_scope(text, uuid) from public, anon;
revoke all on function public.can_upload_chat_object(text, uuid) from public, anon;
revoke all on function public.can_read_chat_object(text, uuid) from public, anon;
revoke all on function public.can_remove_chat_object(text, uuid) from public, anon;
grant execute on function public.chat_object_shape_ok(text) to authenticated, service_role;
grant execute on function public.chat_object_in_scope(text, uuid) to authenticated, service_role;
grant execute on function public.can_upload_chat_object(text, uuid) to authenticated, service_role;
grant execute on function public.can_read_chat_object(text, uuid) to authenticated, service_role;
grant execute on function public.can_remove_chat_object(text, uuid) to authenticated, service_role;

drop policy if exists chat_media_insert on storage.objects;
create policy chat_media_insert
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'chat-media'
    and public.can_upload_chat_object(name, (select auth.uid()))
  );

drop policy if exists chat_media_select on storage.objects;
create policy chat_media_select
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'chat-media'
    and public.can_read_chat_object(name, (select auth.uid()))
  );

drop policy if exists chat_media_delete on storage.objects;
create policy chat_media_delete
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'chat-media'
    and public.can_remove_chat_object(name, (select auth.uid()))
  );
-- No update policy on purpose: a file can never be replaced after it was checked.


-- -----------------------------------------------------------------------------
-- 11. Leaving a room
-- -----------------------------------------------------------------------------
-- Someone who leaves (or is removed from) a room keeps what they wrote there, but
-- loses their place in its chat and its notifications.
create or replace function public.forget_room_chat_for_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.chat_room_state where room_id = old.room_id and user_id = old.user_id;
  delete from public.notifications where room_id = old.room_id and user_id = old.user_id;
  return old;
end;
$$;
revoke all on function public.forget_room_chat_for_member() from public, anon, authenticated;

drop trigger if exists room_members_forget_chat on public.room_members;
create trigger room_members_forget_chat
  after delete on public.room_members
  for each row execute function public.forget_room_chat_for_member();


-- -----------------------------------------------------------------------------
-- 12. Permissions on the functions
-- -----------------------------------------------------------------------------
revoke all on function public.get_or_create_conversation(uuid) from public, anon;
revoke all on function public.touch_presence() from public, anon;
revoke all on function public.send_room_message(uuid, text, uuid, uuid[]) from public, anon;
revoke all on function public.send_direct_message(uuid, text, uuid, uuid[]) from public, anon;
revoke all on function public.edit_message(uuid, text) from public, anon;
revoke all on function public.delete_message(uuid) from public, anon;
revoke all on function public.toggle_reaction(uuid, text) from public, anon;
revoke all on function public.pin_message(uuid, boolean) from public, anon;
revoke all on function public.list_room_messages(uuid, bigint, integer) from public, anon;
revoke all on function public.list_pinned_messages(uuid) from public, anon;
revoke all on function public.list_direct_messages(uuid, bigint, integer) from public, anon;
revoke all on function public.get_conversation(uuid) from public, anon;
revoke all on function public.list_conversations(text, integer) from public, anon;
revoke all on function public.search_messages(text, uuid, uuid, bigint, integer) from public, anon;
revoke all on function public.list_shared_files(uuid, uuid, bigint, integer) from public, anon;
revoke all on function public.get_message(uuid) from public, anon;
revoke all on function public.mark_room_read(uuid, bigint, boolean) from public, anon;
revoke all on function public.mark_conversation_read(uuid, bigint, boolean) from public, anon;
revoke all on function public.set_room_chat_muted(uuid, boolean) from public, anon;
revoke all on function public.set_conversation_muted(uuid, boolean) from public, anon;
revoke all on function public.get_chat_summary() from public, anon;
revoke all on function public.list_notifications(integer, timestamptz) from public, anon;
revoke all on function public.mark_notifications_read(uuid[]) from public, anon;
revoke all on function public.get_notification_preferences() from public, anon;
revoke all on function public.set_notification_preferences(boolean, boolean, boolean, boolean) from public, anon;
revoke all on function public.prepare_attachment(uuid, uuid, text, text, bigint) from public, anon;
revoke all on function public.complete_attachment(uuid) from public, anon;
revoke all on function public.discard_attachment(uuid) from public, anon;
revoke all on function public.get_pending_attachment(uuid) from public, anon;
revoke all on function public.take_stale_attachments() from public, anon;
revoke all on function public.get_attachment_access(uuid) from public, anon;

grant execute on function public.get_or_create_conversation(uuid) to authenticated;
grant execute on function public.touch_presence() to authenticated;
grant execute on function public.send_room_message(uuid, text, uuid, uuid[]) to authenticated;
grant execute on function public.send_direct_message(uuid, text, uuid, uuid[]) to authenticated;
grant execute on function public.edit_message(uuid, text) to authenticated;
grant execute on function public.delete_message(uuid) to authenticated;
grant execute on function public.toggle_reaction(uuid, text) to authenticated;
grant execute on function public.pin_message(uuid, boolean) to authenticated;
grant execute on function public.list_room_messages(uuid, bigint, integer) to authenticated;
grant execute on function public.list_pinned_messages(uuid) to authenticated;
grant execute on function public.list_direct_messages(uuid, bigint, integer) to authenticated;
grant execute on function public.get_conversation(uuid) to authenticated;
grant execute on function public.list_conversations(text, integer) to authenticated;
grant execute on function public.search_messages(text, uuid, uuid, bigint, integer) to authenticated;
grant execute on function public.list_shared_files(uuid, uuid, bigint, integer) to authenticated;
grant execute on function public.get_message(uuid) to authenticated;
grant execute on function public.mark_room_read(uuid, bigint, boolean) to authenticated;
grant execute on function public.mark_conversation_read(uuid, bigint, boolean) to authenticated;
grant execute on function public.set_room_chat_muted(uuid, boolean) to authenticated;
grant execute on function public.set_conversation_muted(uuid, boolean) to authenticated;
grant execute on function public.get_chat_summary() to authenticated;
grant execute on function public.list_notifications(integer, timestamptz) to authenticated;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;
grant execute on function public.get_notification_preferences() to authenticated;
grant execute on function public.set_notification_preferences(boolean, boolean, boolean, boolean) to authenticated;
grant execute on function public.prepare_attachment(uuid, uuid, text, text, bigint) to authenticated;
grant execute on function public.complete_attachment(uuid) to authenticated;
grant execute on function public.discard_attachment(uuid) to authenticated;
grant execute on function public.get_pending_attachment(uuid) to authenticated;
grant execute on function public.take_stale_attachments() to authenticated;
grant execute on function public.get_attachment_access(uuid) to authenticated;


-- -----------------------------------------------------------------------------
-- 13. Who may receive what on the live channels
-- -----------------------------------------------------------------------------
-- Topic shapes (all private channels):
--   chat:room:<room id>     messages, edits, deletes, pins, reactions (members);
--                           members may also send "typing" presence here
--   chat:conv:<conv id>     the same for a private conversation (its two people),
--                           plus "read" announcements
--   inbox:<user id>         "you have something new" for ONE person
-- Browsers cannot SEND messages on any of these (there is no insert policy for
-- broadcast); only the functions above can, with realtime.send(). The only thing a
-- browser may send is presence ("is typing"), and only on a chat channel it may join.
create or replace function public.chat_room_from_topic(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic ~ '^chat:room:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substr(p_topic, 11)::uuid
    else null
  end;
$$;

create or replace function public.chat_conv_from_topic(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic ~ '^chat:conv:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substr(p_topic, 11)::uuid
    else null
  end;
$$;

create or replace function public.chat_inbox_from_topic(p_topic text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when p_topic ~ '^inbox:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then substr(p_topic, 7)::uuid
    else null
  end;
$$;

revoke all on function public.chat_room_from_topic(text) from public, anon;
revoke all on function public.chat_conv_from_topic(text) from public, anon;
revoke all on function public.chat_inbox_from_topic(text) from public, anon;
grant execute on function public.chat_room_from_topic(text) to authenticated, service_role;
grant execute on function public.chat_conv_from_topic(text) to authenticated, service_role;
grant execute on function public.chat_inbox_from_topic(text) to authenticated, service_role;

do $realtime$
begin
  if to_regclass('realtime.messages') is null then
    raise notice 'realtime.messages not found: chat policies skipped.';
  else
    execute 'drop policy if exists chat_room_members_receive on realtime.messages';
    execute $policy$
      create policy chat_room_members_receive
        on realtime.messages for select
        to authenticated
        using (
          realtime.messages.extension in ('broadcast', 'presence')
          and public.is_room_member(
            public.chat_room_from_topic((select realtime.topic())),
            (select auth.uid())
          )
        )
    $policy$;

    execute 'drop policy if exists chat_room_members_send_presence on realtime.messages';
    execute $policy$
      create policy chat_room_members_send_presence
        on realtime.messages for insert
        to authenticated
        with check (
          realtime.messages.extension = 'presence'
          and public.is_room_member(
            public.chat_room_from_topic((select realtime.topic())),
            (select auth.uid())
          )
        )
    $policy$;

    execute 'drop policy if exists chat_conversation_people_receive on realtime.messages';
    execute $policy$
      create policy chat_conversation_people_receive
        on realtime.messages for select
        to authenticated
        using (
          realtime.messages.extension in ('broadcast', 'presence')
          and public.is_conversation_participant(
            public.chat_conv_from_topic((select realtime.topic())),
            (select auth.uid())
          )
        )
    $policy$;

    execute 'drop policy if exists chat_conversation_people_send_presence on realtime.messages';
    execute $policy$
      create policy chat_conversation_people_send_presence
        on realtime.messages for insert
        to authenticated
        with check (
          realtime.messages.extension = 'presence'
          and public.is_conversation_participant(
            public.chat_conv_from_topic((select realtime.topic())),
            (select auth.uid())
          )
        )
    $policy$;

    execute 'drop policy if exists chat_inbox_owner_receives on realtime.messages';
    execute $policy$
      create policy chat_inbox_owner_receives
        on realtime.messages for select
        to authenticated
        using (
          realtime.messages.extension = 'broadcast'
          and public.chat_inbox_from_topic((select realtime.topic())) = (select auth.uid())
        )
    $policy$;
  end if;
end
$realtime$;
