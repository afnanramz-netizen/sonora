-- =============================================================================
-- SONORA migration 12: stickers and GIFs in chat
-- =============================================================================
-- Builds on migration 11 (messaging). It adds, and keeps every message already
-- there exactly as it is:
--
--   * messages.kind         'text' (all existing messages), 'sticker' or 'gif'
--   * messages.sticker_id   which built-in sticker (checked against a fixed list)
--   * messages.gif_id       a GIPHY id (letters and digits only), plus width,
--                           height and a short title for layout and screen readers
--   * the send functions    send_room_message / send_direct_message take three
--                           optional extra values (kind, sticker, gif); a plain
--                           text call looks exactly as before
--
-- What is NOT stored: an address. A browser never sends a picture address; it
-- sends a GIPHY id and the app builds the address itself from that id, so a
-- message can never point at some other web site. Stickers are drawn by the app
-- from a fixed list, so they carry no address at all.
--
-- A sticker or a GIF is a whole message: no text, no files. It can be replied to,
-- reacted to, pinned and deleted like any message (deleting it also forgets which
-- sticker or GIF it was). It cannot be edited.
--
-- Safe to run on the live database; run it ONCE, after migration 11 (and never run
-- migration 11 again afterwards: it would bring back the old four-value send
-- functions next to the new ones). Existing messages stay valid.
-- Until it runs, text chat works as before and the Stickers and GIFs tabs say
-- they are not available yet.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. The columns
-- -----------------------------------------------------------------------------
alter table public.messages add column if not exists kind text not null default 'text';
alter table public.messages add column if not exists sticker_id text;
alter table public.messages add column if not exists gif_id text;
alter table public.messages add column if not exists gif_width integer;
alter table public.messages add column if not exists gif_height integer;
alter table public.messages add column if not exists gif_title text;

alter table public.messages drop constraint if exists messages_kind_shape;
alter table public.messages add constraint messages_kind_shape check (
  kind in ('text', 'sticker', 'gif')
  and (
    -- a deleted message has forgotten what it was
    deleted_at is not null
    or (kind = 'text' and sticker_id is null and gif_id is null)
    or (kind = 'sticker' and sticker_id is not null and gif_id is null and body = '')
    or (kind = 'gif' and gif_id is not null and sticker_id is null and body = '')
  )
);

alter table public.messages drop constraint if exists messages_sticker_shape;
alter table public.messages add constraint messages_sticker_shape check (
  sticker_id is null or sticker_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(sticker_id) <= 30
);

alter table public.messages drop constraint if exists messages_gif_shape;
alter table public.messages add constraint messages_gif_shape check (
  gif_id is null or (
    gif_id ~ '^[A-Za-z0-9]{5,40}$'
    and gif_width between 1 and 2000
    and gif_height between 1 and 2000
    and (gif_title is null or char_length(gif_title) <= 100)
  )
);


-- -----------------------------------------------------------------------------
-- 2. Small helpers (internal)
-- -----------------------------------------------------------------------------
-- The built-in stickers (kept in step with src/lib/messaging/stickers.ts; a test
-- compares the two lists).
create or replace function public.chat_sticker_allowed(p_id text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_id in ('yo', 'lol', 'love', 'fire', 'vibes', 'hype', 'gg', 'thanks', 'wow', 'no-way', 'ok', 'brb', 'sleepy', 'dance', 'cool', 'sorry', 'miss-you', 'good-song', 'turn-it-up', 'replay'), false);
$$;

-- What a message says in a list or a notification, for any kind.
create or replace function public.chat_message_preview(p_kind text, p_body text, p_has_files boolean)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_kind
    when 'sticker' then 'Sent a sticker'
    when 'gif' then 'Sent a GIF'
    else public.chat_preview(p_body, p_has_files)
  end;
$$;

-- Checks the sticker or GIF a send asks for and hands back the values to store.
-- Raises 'invalid_media' for anything that is not exactly what the app sends.
create or replace function public.chat_media_fields(p_kind text, p_sticker text, p_gif jsonb)
returns table (sticker_id text, gif_id text, gif_width integer, gif_height integer, gif_title text)
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_title text;
begin
  if p_kind is null or p_kind not in ('text', 'sticker', 'gif') then
    raise exception 'invalid_media' using errcode = '22023';
  end if;
  if p_kind = 'text' then
    if p_sticker is not null or p_gif is not null then
      raise exception 'invalid_media' using errcode = '22023';
    end if;
    return query select null::text, null::text, null::integer, null::integer, null::text;
    return;
  end if;
  if p_kind = 'sticker' then
    if p_gif is not null or not public.chat_sticker_allowed(p_sticker) then
      raise exception 'invalid_media' using errcode = '22023';
    end if;
    return query select p_sticker, null::text, null::integer, null::integer, null::text;
    return;
  end if;
  -- a GIF
  if p_sticker is not null or p_gif is null or jsonb_typeof(p_gif) <> 'object'
     or jsonb_typeof(p_gif -> 'id') is distinct from 'string'
     or (p_gif ->> 'id') !~ '^[A-Za-z0-9]{5,40}$'
     or jsonb_typeof(p_gif -> 'width') is distinct from 'number'
     or jsonb_typeof(p_gif -> 'height') is distinct from 'number'
     or (p_gif ->> 'width')::numeric not between 1 and 2000
     or (p_gif ->> 'height')::numeric not between 1 and 2000 then
    raise exception 'invalid_media' using errcode = '22023';
  end if;
  v_title := case when jsonb_typeof(p_gif -> 'title') = 'string'
                  then nullif(left(btrim(regexp_replace(public.chat_clean_body(p_gif ->> 'title'), '\s+', ' ', 'g')), 100), '')
                  else null end;
  return query select null::text, (p_gif ->> 'id'), round((p_gif ->> 'width')::numeric)::integer, round((p_gif ->> 'height')::numeric)::integer, v_title;
end;
$$;

revoke all on function public.chat_sticker_allowed(text) from public, anon, authenticated;
revoke all on function public.chat_message_preview(text, text, boolean) from public, anon, authenticated;
revoke all on function public.chat_media_fields(text, text, jsonb) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. How a message looks to a reader (now with its kind)
-- -----------------------------------------------------------------------------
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
    'kind', m.kind,
    'sticker', case when m.deleted_at is null then m.sticker_id end,
    'gif', case when m.deleted_at is null and m.gif_id is not null
                then jsonb_build_object('id', m.gif_id, 'width', m.gif_width, 'height', m.gif_height, 'title', m.gif_title) end,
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
          then public.chat_message_preview(r.kind, r.body, exists (select 1 from public.message_attachments ra where ra.message_id = r.id))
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
          then public.chat_message_preview(lm.kind, lm.body, exists (select 1 from public.message_attachments la where la.message_id = lm.id))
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

-- -----------------------------------------------------------------------------
-- 4. Sending: the same two functions, with three optional extra values
-- -----------------------------------------------------------------------------
-- A function with a different list of values is a different function, so the old
-- ones are removed first (nothing else calls them; the app calls the new ones, and
-- a plain text call with four values still finds them).
drop function if exists public.send_room_message(uuid, text, uuid, uuid[]);
drop function if exists public.send_direct_message(uuid, text, uuid, uuid[]);

create or replace function public.send_room_message(
  p_room_id uuid,
  p_body text,
  p_reply_to uuid default null,
  p_attachment_ids uuid[] default '{}',
  p_kind text default 'text',
  p_sticker_id text default null,
  p_gif jsonb default null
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
  v_sticker text;
  v_gif_id text;
  v_gif_w integer;
  v_gif_h integer;
  v_gif_title text;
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
  -- A sticker or a GIF is a message of its own: exactly what the app sends, no text, no files.
  select f.sticker_id, f.gif_id, f.gif_width, f.gif_height, f.gif_title
    into v_sticker, v_gif_id, v_gif_w, v_gif_h, v_gif_title
    from public.chat_media_fields(p_kind, p_sticker_id, p_gif) f;
  if p_kind <> 'text' and (v_body <> '' or v_files > 0) then
    raise exception 'invalid_media' using errcode = '22023';
  end if;
  if p_kind = 'text' and v_body = '' and v_files = 0 then
    raise exception 'empty_message' using errcode = '22023';
  end if;
  if p_reply_to is not null and not exists (
    select 1 from public.messages r where r.id = p_reply_to and r.room_id = p_room_id
  ) then
    raise exception 'invalid_reply' using errcode = '22023';
  end if;
  perform public.chat_take('message', 30, 60);

  insert into public.messages (room_id, sender_id, body, reply_to, kind, sticker_id, gif_id, gif_width, gif_height, gif_title)
  values (p_room_id, caller, v_body, p_reply_to, p_kind, v_sticker, v_gif_id, v_gif_w, v_gif_h, v_gif_title)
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

  v_preview := public.chat_message_preview(p_kind, v_body, v_files > 0);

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

create or replace function public.send_direct_message(
  p_conversation_id uuid,
  p_body text,
  p_reply_to uuid default null,
  p_attachment_ids uuid[] default '{}',
  p_kind text default 'text',
  p_sticker_id text default null,
  p_gif jsonb default null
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
  v_sticker text;
  v_gif_id text;
  v_gif_w integer;
  v_gif_h integer;
  v_gif_title text;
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
  -- A sticker or a GIF is a message of its own: exactly what the app sends, no text, no files.
  select f.sticker_id, f.gif_id, f.gif_width, f.gif_height, f.gif_title
    into v_sticker, v_gif_id, v_gif_w, v_gif_h, v_gif_title
    from public.chat_media_fields(p_kind, p_sticker_id, p_gif) f;
  if p_kind <> 'text' and (v_body <> '' or v_files > 0) then
    raise exception 'invalid_media' using errcode = '22023';
  end if;
  if p_kind = 'text' and v_body = '' and v_files = 0 then
    raise exception 'empty_message' using errcode = '22023';
  end if;
  if p_reply_to is not null and not exists (
    select 1 from public.messages r where r.id = p_reply_to and r.conversation_id = p_conversation_id
  ) then
    raise exception 'invalid_reply' using errcode = '22023';
  end if;
  perform public.chat_take('message', 30, 60);

  insert into public.messages (conversation_id, sender_id, body, reply_to, kind, sticker_id, gif_id, gif_width, gif_height, gif_title)
  values (p_conversation_id, caller, v_body, p_reply_to, p_kind, v_sticker, v_gif_id, v_gif_w, v_gif_h, v_gif_title)
  returning id, seq into v_id, v_seq;

  if v_files > 0 then
    update public.message_attachments set message_id = v_id
     where id = any (p_attachment_ids) and message_id is null and uploader_id = caller;
  end if;

  update public.conversations set last_message_at = now() where id = p_conversation_id;
  update public.conversation_participants
     set last_read_seq = greatest(last_read_seq, v_seq), last_read_at = now()
   where conversation_id = p_conversation_id and user_id = caller;

  v_preview := public.chat_message_preview(p_kind, v_body, v_files > 0);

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
-- 5. Editing and deleting
-- -----------------------------------------------------------------------------
-- Only text can be edited.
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
  if m.kind <> 'text' then
    raise exception 'not_editable' using errcode = '22023';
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

-- Deleting a sticker or GIF also forgets which one it was.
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
     set body = '', deleted_at = now(), pinned_at = null, pinned_by = null,
         sticker_id = null, gif_id = null, gif_width = null, gif_height = null, gif_title = null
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

-- -----------------------------------------------------------------------------
-- 6. Permissions on the functions
-- -----------------------------------------------------------------------------
revoke all on function public.send_room_message(uuid, text, uuid, uuid[], text, text, jsonb) from public, anon;
revoke all on function public.send_direct_message(uuid, text, uuid, uuid[], text, text, jsonb) from public, anon;
grant execute on function public.send_room_message(uuid, text, uuid, uuid[], text, text, jsonb) to authenticated;
grant execute on function public.send_direct_message(uuid, text, uuid, uuid[], text, text, jsonb) to authenticated;
revoke all on function public.chat_message_view(uuid) from public, anon, authenticated;
revoke all on function public.chat_conversation_row(uuid, uuid) from public, anon, authenticated;
revoke all on function public.edit_message(uuid, text) from public, anon;
revoke all on function public.delete_message(uuid) from public, anon;
grant execute on function public.edit_message(uuid, text) to authenticated;
grant execute on function public.delete_message(uuid) to authenticated;
