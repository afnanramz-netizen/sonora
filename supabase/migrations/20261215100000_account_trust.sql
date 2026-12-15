-- =============================================================================
-- SONORA migration 21: account trust (Phase 12B)
-- =============================================================================
-- What this adds, in plain words:
--
--   * public.user_reports, public.message_reports   reports about a PERSON and about a
--       MESSAGE (reports about a room already exist: migration 17). Nobody can read or
--       write these tables from the browser; the owner reads them in the Supabase dashboard
--       (docs/MODERATION.md). The reporter's name is never shown to the person reported.
--   * report_user, report_message                   the only way to file one. Rate limited
--       and limited to what you could already see.
--   * export_my_data()                              everything SONORA holds about the
--       signed-in person, as one JSON document, for "Download my data". Reads ONLY the
--       caller's own rows (and the usernames of people they are connected to).
--   * my_storage_objects(offset, limit)             the list of files that belong to the
--       signed-in person (pictures, chat files) so the app can delete them through Storage
--       BEFORE the account goes (Storage does not let SQL delete files).
--   * delete_my_account(username)                   deletes the signed-in person's account
--       and, through the foreign keys that already cascade, everything that depends on it:
--       profile, library, playlists, friends, follows, blocks, listening record, feed,
--       notifications, messages they wrote, direct conversations (for BOTH people), and
--       the rooms they host. It refuses unless the person typed their own username and
--       signed in with their password in the last 10 minutes (the app asks for the
--       password right before calling it).
--
-- It changes no existing table, function or policy. Rollback script:
-- supabase/rollbacks/20261215100000_account_trust.down.sql.
--
-- NOT run by Claude: you run it by hand in the Supabase SQL Editor (docs/MIGRATION_ROLLBACK.md
-- has the checklist). Tested in an embedded Postgres (tests/db/account-trust-migration.test.ts),
-- NOT yet on a live Supabase project.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Reports about a person and about a message
-- -----------------------------------------------------------------------------
create table if not exists public.user_reports (
  id uuid primary key default gen_random_uuid(),
  -- The person reported. If their account goes, the report goes with it.
  reported_id uuid not null references auth.users (id) on delete cascade,
  -- Who reported. If THEIR account goes, the report stays (so abuse is still dealt with) without a name.
  reporter_id uuid references auth.users (id) on delete set null,
  reason text not null,
  details text,
  -- open until the owner reviews it in the dashboard; only the owner changes this.
  status text not null default 'open',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint user_reports_reason_valid
    check (reason in ('spam', 'inappropriate', 'harassment', 'hate', 'illegal', 'other')),
  constraint user_reports_status_valid check (status in ('open', 'reviewed', 'dismissed')),
  constraint user_reports_details_valid
    check (details is null or (char_length(details) between 1 and 500 and translate(details, E'\n', '') !~ '[[:cntrl:]]'))
);

comment on table public.user_reports is
  'Reports about a person. Written only by report_user; read by the owner in the dashboard. Never shown to the person reported.';

create unique index if not exists user_reports_one_open_per_person on public.user_reports (reporter_id, reported_id) where status = 'open';
create index if not exists user_reports_queue_idx on public.user_reports (status, created_at desc);
create index if not exists user_reports_reported_idx on public.user_reports (reported_id);

create table if not exists public.message_reports (
  id uuid primary key default gen_random_uuid(),
  -- Kept even if the message is later deleted or the room goes: the copy below is the evidence.
  message_id uuid references public.messages (id) on delete set null,
  room_id uuid references public.rooms (id) on delete set null,
  conversation_id uuid references public.conversations (id) on delete set null,
  -- The person who wrote the message. If their account goes, the report goes with it.
  reported_id uuid not null references auth.users (id) on delete cascade,
  reporter_id uuid references auth.users (id) on delete set null,
  -- A copy of the message at the time of the report (people delete messages after being reported).
  message_kind text not null default 'text',
  message_body text not null default '',
  message_sent_at timestamptz not null,
  reason text not null,
  details text,
  status text not null default 'open',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  constraint message_reports_reason_valid
    check (reason in ('spam', 'inappropriate', 'harassment', 'hate', 'illegal', 'other')),
  constraint message_reports_status_valid check (status in ('open', 'reviewed', 'dismissed')),
  constraint message_reports_body_valid check (char_length(message_body) <= 4000),
  constraint message_reports_details_valid
    check (details is null or (char_length(details) between 1 and 500 and translate(details, E'\n', '') !~ '[[:cntrl:]]'))
);

comment on table public.message_reports is
  'Reports about a message, with a copy of what it said. Written only by report_message; read by the owner in the dashboard. Never shown to the person reported.';

create unique index if not exists message_reports_one_open_per_message on public.message_reports (reporter_id, message_id) where status = 'open';
create index if not exists message_reports_queue_idx on public.message_reports (status, created_at desc);
create index if not exists message_reports_reported_idx on public.message_reports (reported_id);

do $lock$
begin
  alter table public.user_reports enable row level security;
  alter table public.message_reports enable row level security;
  revoke all on table public.user_reports from anon, authenticated;
  revoke all on table public.message_reports from anon, authenticated;
end
$lock$;


-- Report a person. You can only report someone you could already see or meet: a public
-- profile, a person in one of your rooms or conversations, or someone you have a
-- friend request with. Anyone else looks like "not found", so this cannot be used to
-- find out who has an account. Once at a time per person; 10 reports an hour.
create or replace function public.report_user(p_user uuid, p_reason text, p_details text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  clean text;
  n integer;
  visible boolean;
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
  if p_user is null or p_user = caller then
    raise exception 'cannot_report_self' using errcode = '22023';
  end if;

  visible := exists (select 1 from public.profiles p where p.id = p_user)
    and (
      (select e.profile_visibility from public.effective_privacy(p_user) e) = 'everyone'
      or exists (
        select 1 from public.room_members a join public.room_members b on b.room_id = a.room_id
         where a.user_id = caller and b.user_id = p_user)
      or exists (
        select 1 from public.conversation_participants a join public.conversation_participants b on b.conversation_id = a.conversation_id
         where a.user_id = caller and b.user_id = p_user)
      or exists (
        select 1 from public.friendships f
         where (f.requester_id = caller and f.addressee_id = p_user) or (f.requester_id = p_user and f.addressee_id = caller))
    );
  if not visible then
    raise exception 'user_not_found' using errcode = 'P0002';
  end if;
  perform public.chat_take('report_user', 10, 3600);

  insert into public.user_reports (reported_id, reporter_id, reason, details)
  values (p_user, caller, p_reason, clean)
  on conflict (reporter_id, reported_id) where status = 'open' do nothing;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
end;
$$;

-- Report a message you can read (in a room you are in, or a conversation you are in).
-- Not your own. A copy of what it said is kept with the report. 20 reports an hour.
create or replace function public.report_message(p_message uuid, p_reason text, p_details text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  msg record;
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

  select m.id, m.room_id, m.conversation_id, m.sender_id, m.kind, m.body, m.created_at, m.deleted_at
    into msg from public.messages m where m.id = p_message;
  if not found
     or msg.deleted_at is not null
     or (msg.room_id is not null and not public.is_room_member(msg.room_id, caller))
     or (msg.conversation_id is not null and not public.is_conversation_participant(msg.conversation_id, caller)) then
    raise exception 'message_not_found' using errcode = 'P0002';
  end if;
  if msg.sender_id = caller then
    raise exception 'cannot_report_own_message' using errcode = '22023';
  end if;
  perform public.chat_take('report_message', 20, 3600);

  insert into public.message_reports (message_id, room_id, conversation_id, reported_id, reporter_id, message_kind, message_body, message_sent_at, reason, details)
  values (msg.id, msg.room_id, msg.conversation_id, msg.sender_id, caller, msg.kind, left(msg.body, 4000), msg.created_at, p_reason, clean)
  on conflict (reporter_id, message_id) where status = 'open' do nothing;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'already_reported' using errcode = 'P0001';
  end if;
end;
$$;


-- -----------------------------------------------------------------------------
-- 2. "Download my data"
-- -----------------------------------------------------------------------------
-- Everything about the signed-in person, as one JSON document. It reads only rows that
-- belong to the caller; other people appear only as a username (friends, people you follow
-- or block, who you talk to). Long lists are cut at a fixed size and the document says so.
-- 3 downloads an hour.
create or replace function public.export_my_data()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  cap_messages constant integer := 10000;
  cap_played constant integer := 5000;
  cap_tracks constant integer := 5000;
  cap_notifications constant integer := 1000;
  n_messages bigint;
  n_played bigint;
  n_tracks bigint;
  n_notifications bigint;
  result jsonb;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  perform public.chat_take('export_my_data', 3, 3600);

  select count(*) into n_messages from public.messages m where m.sender_id = caller;
  select count(*) into n_played from public.user_recently_played p where p.user_id = caller;
  select count(*) into n_tracks from public.listening_tracks t where t.user_id = caller;
  select count(*) into n_notifications from public.notifications n where n.user_id = caller;

  result := jsonb_build_object(
    'about', jsonb_build_object(
      'service', 'SONORA',
      'document', 'Your data export',
      'created_at', now(),
      'note', 'This is what SONORA holds about your account. Other people appear only by username and what they wrote is not included (not even in notification previews). Passwords are never included (SONORA never sees them). Long lists are cut at the sizes shown under "limits".'
    ),
    'limits', jsonb_build_object(
      'messages', jsonb_build_object('kept', least(n_messages, cap_messages), 'total', n_messages),
      'recently_played', jsonb_build_object('kept', least(n_played, cap_played), 'total', n_played),
      'listening_tracks', jsonb_build_object('kept', least(n_tracks, cap_tracks), 'total', n_tracks),
      'notifications', jsonb_build_object('kept', least(n_notifications, cap_notifications), 'total', n_notifications)
    ),
    'account', (
      select jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at)
        from auth.users u where u.id = caller
    ),
    'profile', (
      select jsonb_build_object(
        'username', p.username, 'display_name', p.display_name, 'bio', p.bio,
        'favorite_genres', to_jsonb(p.favorite_genres), 'listening_interests', to_jsonb(p.listening_interests),
        'avatar_file', p.avatar_path, 'cover_file', p.cover_path, 'created_at', p.created_at, 'updated_at', p.updated_at)
        from public.profiles p where p.id = caller
    ),
    'privacy', (
      select jsonb_build_object(
        'profile_visibility', up.profile_visibility, 'artists_visibility', up.artists_visibility,
        'history_visibility', up.history_visibility, 'achievements_visibility', up.achievements_visibility,
        'activity_visibility', up.activity_visibility, 'time_zone', up.time_zone, 'updated_at', up.updated_at)
        from public.user_privacy up where up.user_id = caller
    ),
    'notification_settings', (
      select to_jsonb(np) - 'user_id' from public.notification_preferences np where np.user_id = caller
    ),
    'library', jsonb_build_object(
      'liked_tracks', coalesce((select jsonb_agg(jsonb_build_object('provider', l.provider, 'track_id', l.provider_track_id, 'liked_at', l.created_at) order by l.created_at desc)
                                  from public.user_liked_tracks l where l.user_id = caller), '[]'::jsonb),
      'recently_played', coalesce((select jsonb_agg(jsonb_build_object('provider', x.provider, 'track_id', x.provider_track_id, 'played_at', x.played_at) order by x.played_at desc)
                                     from (select * from public.user_recently_played p where p.user_id = caller order by p.played_at desc limit cap_played) x), '[]'::jsonb),
      'saved_albums', coalesce((select jsonb_agg(jsonb_build_object('provider', a.provider, 'album_id', a.provider_album_id, 'saved_at', a.created_at) order by a.created_at desc)
                                  from public.user_saved_albums a where a.user_id = caller), '[]'::jsonb),
      'followed_artists', coalesce((select jsonb_agg(jsonb_build_object('provider', f.provider, 'artist_id', f.provider_artist_id, 'followed_at', f.created_at) order by f.created_at desc)
                                      from public.user_followed_artists f where f.user_id = caller), '[]'::jsonb),
      'playlists', coalesce((
        select jsonb_agg(jsonb_build_object(
          'name', pl.name, 'description', pl.description, 'visibility', pl.visibility, 'created_at', pl.created_at, 'updated_at', pl.updated_at,
          'tracks', coalesce((select jsonb_agg(jsonb_build_object('provider', t.provider, 'track_id', t.provider_track_id, 'position', t.position, 'added_at', t.added_at) order by t.position)
                                from public.playlist_tracks t where t.playlist_id = pl.id), '[]'::jsonb)
        ) order by pl.created_at)
        from public.playlists pl where pl.owner_id = caller), '[]'::jsonb)
    ),
    'people', jsonb_build_object(
      'friends_and_requests', coalesce((
        select jsonb_agg(jsonb_build_object(
          'username', o.username, 'status', f.status,
          'direction', case when f.requester_id = caller then 'sent by you' else 'sent to you' end,
          'created_at', f.created_at, 'responded_at', f.responded_at) order by f.created_at desc)
        from public.friendships f
        join public.profiles o on o.id = case when f.requester_id = caller then f.addressee_id else f.requester_id end
        where f.requester_id = caller or f.addressee_id = caller), '[]'::jsonb),
      'following', coalesce((
        select jsonb_agg(jsonb_build_object('username', o.username, 'since', f.created_at) order by f.created_at desc)
        from public.user_follows f join public.profiles o on o.id = f.followee_id where f.follower_id = caller), '[]'::jsonb),
      'followers_count', (select count(*) from public.user_follows f where f.followee_id = caller),
      'blocked', coalesce((
        select jsonb_agg(jsonb_build_object('username', o.username, 'since', b.created_at) order by b.created_at desc)
        from public.user_blocks b join public.profiles o on o.id = b.blocked_id where b.blocker_id = caller), '[]'::jsonb)
    ),
    'rooms', jsonb_build_object(
      'hosted', coalesce((
        select jsonb_agg(jsonb_build_object(
          'name', r.name, 'description', r.description, 'category', r.category, 'private', r.is_private,
          'music_source', r.music_source, 'status', r.status, 'max_members', r.max_members, 'created_at', r.created_at) order by r.created_at desc)
        from public.rooms r where r.host_id = caller), '[]'::jsonb),
      'memberships', coalesce((
        select jsonb_agg(jsonb_build_object('room', r.name, 'role', rm.role, 'joined_at', rm.joined_at) order by rm.joined_at desc)
        from public.room_members rm join public.rooms r on r.id = rm.room_id where rm.user_id = caller), '[]'::jsonb),
      'invitations', coalesce((
        select jsonb_agg(jsonb_build_object(
          'room', r.name, 'status', i.status, 'created_at', i.created_at,
          'direction', case when i.inviter_id = caller then 'sent by you' else 'sent to you' end,
          'other_person', o.username) order by i.created_at desc)
        from public.room_invitations i
        join public.rooms r on r.id = i.room_id
        left join public.profiles o on o.id = case when i.inviter_id = caller then i.invitee_id else i.inviter_id end
        where i.inviter_id = caller or i.invitee_id = caller), '[]'::jsonb)
    ),
    'messages', jsonb_build_object(
      'sent', coalesce((
        select jsonb_agg(to_jsonb(x) order by x.sent_at desc)
        from (
          select m.id, m.created_at as sent_at, m.edited_at, m.deleted_at, m.kind, m.sticker_id, m.gif_id,
                 case when m.deleted_at is null then m.body else null end as body,
                 case when m.room_id is not null then 'room' else 'direct' end as scope,
                 r.name as room,
                 (select o.username from public.profiles o
                   where o.id = case when c.user_a = caller then c.user_b else c.user_a end) as with_person
            from public.messages m
            left join public.rooms r on r.id = m.room_id
            left join public.conversations c on c.id = m.conversation_id
           where m.sender_id = caller
           order by m.created_at desc
           limit cap_messages
        ) x), '[]'::jsonb),
      'reactions_given', coalesce((
        select jsonb_agg(jsonb_build_object('emoji', mr.emoji, 'at', mr.created_at) order by mr.created_at desc)
        from public.message_reactions mr where mr.user_id = caller), '[]'::jsonb),
      'files_uploaded', coalesce((
        select jsonb_agg(jsonb_build_object('file_name', a.file_name, 'type', a.mime_type, 'bytes', a.size_bytes, 'uploaded_at', a.created_at) order by a.created_at desc)
        from public.message_attachments a where a.uploader_id = caller), '[]'::jsonb),
      'conversations', coalesce((
        select jsonb_agg(jsonb_build_object('with', o.username, 'muted', cp.muted, 'joined_at', cp.joined_at) order by cp.joined_at desc)
        from public.conversation_participants cp
        join public.conversations c on c.id = cp.conversation_id
        join public.profiles o on o.id = case when c.user_a = caller then c.user_b else c.user_a end
        where cp.user_id = caller), '[]'::jsonb)
    ),
    'listening', jsonb_build_object(
      'days', coalesce((
        select jsonb_agg(jsonb_build_object(
          'day', d.day, 'source', d.source, 'seconds', d.seconds, 'shared_seconds', d.shared_seconds,
          'night_seconds', d.night_seconds, 'sessions', d.sessions) order by d.day desc)
        from public.listening_days d where d.user_id = caller), '[]'::jsonb),
      'tracks', coalesce((
        select jsonb_agg(jsonb_build_object('day', x.day, 'provider', x.provider, 'track_id', x.track_id, 'seconds', x.seconds) order by x.day desc)
        from (select * from public.listening_tracks t where t.user_id = caller order by t.day desc limit cap_tracks) x), '[]'::jsonb),
      'listened_with', coalesce((
        select jsonb_agg(jsonb_build_object('day', lc.day, 'person', o.username, 'seconds', lc.seconds) order by lc.day desc)
        from public.listening_companions lc join public.profiles o on o.id = lc.other_user_id where lc.user_id = caller), '[]'::jsonb)
    ),
    'achievements', coalesce((
      select jsonb_agg(jsonb_build_object('code', ua.code, 'unlocked_at', ua.unlocked_at) order by ua.unlocked_at)
      from public.user_achievements ua where ua.user_id = caller), '[]'::jsonb),
    'feed', jsonb_build_object(
      'activity', coalesce((
        select jsonb_agg(jsonb_build_object('kind', e.kind, 'code', e.code, 'created_at', e.created_at, 'hidden_at', e.hidden_at) order by e.created_at desc)
        from public.activity_events e where e.actor_id = caller), '[]'::jsonb),
      'reactions_given', coalesce((
        select jsonb_agg(jsonb_build_object('emoji', ar.emoji, 'at', ar.created_at) order by ar.created_at desc)
        from public.activity_reactions ar where ar.user_id = caller), '[]'::jsonb)
    ),
    'notifications', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', x.kind,
        -- A message notification's preview is what ANOTHER person wrote to you: not part of your data, so it is left out.
        'preview', case when x.kind in ('direct_message', 'room_message', 'mention', 'reaction') then null else x.preview end,
        'created_at', x.created_at, 'read_at', x.read_at) order by x.created_at desc)
      from (select * from public.notifications n where n.user_id = caller order by n.created_at desc limit cap_notifications) x), '[]'::jsonb),
    'reports_you_made', jsonb_build_object(
      'rooms', coalesce((
        select jsonb_agg(jsonb_build_object('room', r.name, 'reason', rr.reason, 'details', rr.details, 'status', rr.status, 'created_at', rr.created_at) order by rr.created_at desc)
        from public.room_reports rr join public.rooms r on r.id = rr.room_id where rr.reporter_id = caller), '[]'::jsonb),
      'people', coalesce((
        select jsonb_agg(jsonb_build_object('person', o.username, 'reason', ur.reason, 'details', ur.details, 'status', ur.status, 'created_at', ur.created_at) order by ur.created_at desc)
        from public.user_reports ur left join public.profiles o on o.id = ur.reported_id where ur.reporter_id = caller), '[]'::jsonb),
      'messages', coalesce((
        select jsonb_agg(jsonb_build_object('reason', mr.reason, 'details', mr.details, 'status', mr.status, 'created_at', mr.created_at) order by mr.created_at desc)
        from public.message_reports mr where mr.reporter_id = caller), '[]'::jsonb)
    )
  );
  return result;
end;
$$;


-- -----------------------------------------------------------------------------
-- 3. Files that belong to the signed-in person
-- -----------------------------------------------------------------------------
-- Storage will not let SQL delete files, so before deleting an account the app asks which
-- files are this person's and removes them through the Storage service (with their own
-- login). This returns, a page at a time, the files the database knows about: the profile
-- picture and cover, the covers of rooms they host, every chat file they uploaded, and every
-- chat file inside rooms they host (those rooms go with the account, and a host may remove
-- their room's files). It also lists the rooms they host so the app can look for stray
-- cover files in those rooms' folders.
create or replace function public.my_storage_objects(p_offset integer default 0, p_limit integer default 500)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  lim integer := least(greatest(coalesce(p_limit, 500), 1), 1000);
  off integer := greatest(coalesce(p_offset, 0), 0);
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  return jsonb_build_object(
    'hosted_room_ids', coalesce((select jsonb_agg(r.id order by r.id) from public.rooms r where r.host_id = caller), '[]'::jsonb),
    'objects', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', x.bucket, 'path', x.path) order by x.bucket, x.path)
      from (
        select o.bucket, o.path
          from (
            select 'avatars'::text as bucket, p.avatar_path as path from public.profiles p where p.id = caller and p.avatar_path is not null
            union
            select 'profile-covers', p.cover_path from public.profiles p where p.id = caller and p.cover_path is not null
            union
            select 'room-covers', r.cover_path from public.rooms r where r.host_id = caller and r.cover_path is not null
            union
            select 'chat-media', a.storage_path from public.message_attachments a where a.uploader_id = caller
            union
            select 'chat-media', a.storage_path from public.message_attachments a join public.rooms r on r.id = a.room_id where r.host_id = caller
          ) o
         order by o.bucket, o.path
         offset off limit lim
      ) x
    ), '[]'::jsonb)
  );
end;
$$;


-- -----------------------------------------------------------------------------
-- 4. Deleting the account
-- -----------------------------------------------------------------------------
-- Permanent. Two safeguards in the database itself, because someone who stole a session
-- could call this directly and skip the app: the person must pass their own username, and
-- must have signed in with their password in the last 10 minutes (the app asks for the
-- password and signs in again right before calling). Deleting the sign-in record removes
-- everything that points at it (every foreign key to auth.users cascades or sets null; a test
-- checks that none can block it). Two kinds of leftovers have no foreign key and are cleaned
-- here: the room history lines that name the person, and invite links they made in other
-- people's rooms (switched off first, because their creator is about to be forgotten).
create or replace function public.delete_my_account(p_username text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  own_username text;
  last_in timestamptz;
begin
  if caller is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  select p.username into own_username from public.profiles p where p.id = caller;
  if own_username is null or lower(btrim(coalesce(p_username, ''))) <> lower(own_username) then
    raise exception 'confirmation_mismatch' using errcode = '22023';
  end if;
  select u.last_sign_in_at into last_in from auth.users u where u.id = caller;
  if last_in is null or last_in < now() - interval '10 minutes' then
    raise exception 'recent_sign_in_required' using errcode = '28000';
  end if;

  update public.room_invite_links set revoked_at = now() where created_by = caller and revoked_at is null;

  delete from auth.users where id = caller;

  -- Written while the account was being removed (a "left the room" line) or before: no foreign key holds them.
  delete from public.room_events where actor_id = caller or subject_id = caller;
end;
$$;


-- -----------------------------------------------------------------------------
-- 5. Who may call what
-- -----------------------------------------------------------------------------
revoke all on function public.report_user(uuid, text, text) from public, anon, authenticated;
revoke all on function public.report_message(uuid, text, text) from public, anon, authenticated;
revoke all on function public.export_my_data() from public, anon, authenticated;
revoke all on function public.my_storage_objects(integer, integer) from public, anon, authenticated;
revoke all on function public.delete_my_account(text) from public, anon, authenticated;

grant execute on function public.report_user(uuid, text, text) to authenticated;
grant execute on function public.report_message(uuid, text, text) to authenticated;
grant execute on function public.export_my_data() to authenticated;
grant execute on function public.my_storage_objects(integer, integer) to authenticated;
grant execute on function public.delete_my_account(text) to authenticated;
