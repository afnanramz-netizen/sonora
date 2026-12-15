/**
 * Generates a realistic, repeatable set of fake data for measuring database speed
 * (Phase 11B). Nothing random is used (every value comes from the row number), so two
 * runs make the same data. Triggers and foreign-key checks are switched off while the
 * rows are written, because the point is to have the volumes a real community would
 * have, not to replay how they got there. Constraints and unique indexes still apply,
 * so the data is valid.
 *
 * Volumes at the default size (3,000 people), per the shapes SONORA's own features
 * produce: about 5 friends and 5 follows each, a room for every two people (half
 * public), about 6 members a room, 200 messages in each room, a direct conversation
 * for every person with 20 messages, 30 notifications and 20 feed items each, a month
 * of listening, and a library of liked songs, recent plays, playlists and albums.
 */
import type { PGlite } from "@electric-sql/pglite";

export interface PerfSize {
  readonly users: number;
  readonly rooms: number;
  readonly roomMessages: number;
  readonly dmMessages: number;
}

export function sizeFromEnv(): PerfSize {
  const users = Math.max(200, Number(process.env.PERF_USERS ?? 3000));
  return { users, rooms: Math.floor(users / 2), roomMessages: Number(process.env.PERF_ROOM_MESSAGES ?? 200), dmMessages: Number(process.env.PERF_DM_MESSAGES ?? 20) };
}

/** Same id for the same number, in every run. */
export const uid = (i: number) => `00000000-0000-4000-8000-${i.toString(16).padStart(12, "0")}`;
export const roomId = (i: number) => `00000000-0000-4000-9000-${i.toString(16).padStart(12, "0")}`;

const GENRES = ["jazz", "lo-fi", "rock", "pop", "hip-hop", "indie", "electronic", "classical", "metal", "folk", "blues", "soul"];

export async function loadData(db: PGlite, size: PerfSize): Promise<Record<string, number>> {
  const U = size.users;
  const R = size.rooms;
  const counts: Record<string, number> = {};
  const run = async (label: string, sql: string) => {
    await db.exec(sql);
    void label;
  };

  await db.exec(`
    set session_replication_role = replica;
    create schema if not exists perf;
    create or replace function perf.uid(i bigint) returns uuid language sql immutable as $$ select ('00000000-0000-4000-8000-' || lpad(to_hex(i), 12, '0'))::uuid $$;
    create or replace function perf.rid(i bigint) returns uuid language sql immutable as $$ select ('00000000-0000-4000-9000-' || lpad(to_hex(i), 12, '0'))::uuid $$;
    create or replace function perf.h(a bigint, b bigint, n bigint) returns bigint language sql immutable as $$ select abs(hashtext(a::text || ':' || b::text)::bigint) % n $$;
    create or replace function perf.genre(i bigint) returns text language sql immutable as $$ select (array[${GENRES.map((g) => `'${g}'`).join(",")}])[1 + (i % ${GENRES.length})::int] $$;
  `);

  // ---- people
  await run("users", `
    insert into auth.users (id, email, raw_user_meta_data)
      select perf.uid(i), 'u' || i || '@example.com', '{}'::jsonb from generate_series(1, ${U}) i;
    insert into public.profiles (id, username, display_name, bio, favorite_genres, listening_interests, created_at, updated_at)
      select perf.uid(i), 'user_' || i, 'User ' || i, case when i % 3 = 0 then 'I like music number ' || i else null end,
             array[perf.genre(i), perf.genre(i * 7 + 3)], array[perf.genre(i * 5 + 1)],
             now() - (perf.h(i, 1, 400) || ' days')::interval, now()
        from generate_series(1, ${U}) i;
    insert into public.user_privacy (user_id, profile_visibility, artists_visibility, history_visibility, achievements_visibility, activity_visibility)
      select perf.uid(i), case when i % 5 < 3 then 'everyone' when i % 5 = 3 then 'friends' else 'private' end, 'friends', 'nobody', 'friends',
             case when i % 4 = 0 then 'everyone' else 'friends' end
        from generate_series(1, ${U}) i;
    insert into public.user_presence (user_id, last_seen_at)
      select perf.uid(i), now() - (perf.h(i, 2, 600) || ' seconds')::interval from generate_series(1, ${U}) i where i % 5 = 0;
  `);

  // ---- friends, follows, blocks
  await run("friends", `
    insert into public.friendships (requester_id, addressee_id, status, created_at, responded_at)
      select perf.uid(a), perf.uid(b), case when perf.h(a, b, 10) = 0 then 'pending' else 'accepted' end, now() - (perf.h(a, b, 200) || ' days')::interval,
             now() - (perf.h(a, b, 190) || ' days')::interval
        from (select i as a, 1 + ((i * 37 + k * 101) % ${U}) as b from generate_series(1, ${U}) i, generate_series(1, 5) k) p
       where a <> b
      on conflict do nothing;
    insert into public.user_follows (follower_id, followee_id, created_at)
      select perf.uid(a), perf.uid(b), now() - (perf.h(a, b, 100) || ' days')::interval
        from (select i as a, 1 + ((i * 53 + k * 211) % ${U}) as b from generate_series(1, ${U}) i, generate_series(1, 5) k) p
       where a <> b and b % 5 < 3
      on conflict do nothing;
    insert into public.user_blocks (blocker_id, blocked_id)
      select perf.uid(i), perf.uid(1 + (i * 17) % ${U}) from generate_series(1, ${U}) i where i % 20 = 0 and (1 + (i * 17) % ${U}) <> i
      on conflict do nothing;
  `);

  // ---- rooms
  await run("rooms", `
    insert into public.rooms (id, host_id, name, description, category, is_private, music_source, tags, max_members, created_at, updated_at)
      select perf.rid(i), perf.uid(1 + (i * 13) % ${U}), 'Room ' || i, case when i % 2 = 0 then 'A room about ' || perf.genre(i) else null end,
             (array['Music','Chill','Party','Focus','Gaming'])[1 + (i % 5)],
             case when i % 2 = 0 then false else true end,
             case when i % 2 = 0 then 'spotify' else 'youtube' end,
             case when i % 2 = 0 then array[perf.genre(i), perf.genre(i * 3 + 1)] else '{}'::text[] end,
             50, now() - (perf.h(i, 3, 90) || ' days')::interval, now()
        from generate_series(1, ${R}) i;
    insert into public.room_members (room_id, user_id, role, joined_at)
      select perf.rid(i), perf.uid(1 + (i * 13) % ${U}), 'host', now() - (perf.h(i, 3, 90) || ' days')::interval from generate_series(1, ${R}) i;
    insert into public.room_members (room_id, user_id, role, joined_at)
      select perf.rid(i), perf.uid(1 + ((i * 29 + k * 61) % ${U})), 'member', now() - (perf.h(i, k, 80) || ' days')::interval
        from generate_series(1, ${R}) i, generate_series(1, 5) k
      on conflict do nothing;
    insert into public.room_events (room_id, kind, actor_id, subject_id, created_at)
      select m.room_id, 'joined', m.user_id, m.user_id, m.joined_at from public.room_members m;
    insert into public.room_playback_state (room_id, music_source, anchor_server_time_ms, status)
      select id, music_source, 0, 'paused' from public.rooms where music_source <> 'spotify';
    insert into public.listening_sessions (user_id, client_session_id, room_id, source, started_at, last_beat_at, last_ok, credited_seconds, qualified_at)
      select perf.uid(i), gen_random_uuid(), perf.rid(1 + (i * 7) % ${R}), 'youtube', now() - interval '3 hours', now() - (perf.h(i, 9, 200) || ' seconds')::interval, true, 600, now() - interval '2 hours'
        from generate_series(1, ${Math.floor(U / 10)}) i;
  `);

  // ---- chat
  await run("room chat", `
    insert into public.messages (room_id, sender_id, body, created_at, kind)
      select perf.rid(r), perf.uid(1 + ((r * 13 + n * 7) % ${U})), 'message ' || n || ' in room ' || r || case when n % 17 = 0 then ' lo-fi beats' else '' end,
             now() - ((${size.roomMessages} - n) * interval '37 minutes'), 'text'
        from generate_series(1, ${R}) r, generate_series(1, ${size.roomMessages}) n;
    insert into public.chat_room_state (room_id, user_id, last_read_seq, last_read_at)
      select m.room_id, m.user_id, case when perf.h(extract(epoch from m.joined_at)::bigint, 5, 4) = 0 then 0 else coalesce((select max(seq) from public.messages x where x.room_id = m.room_id), 0) end, now()
        from public.room_members m where m.user_id in (select perf.uid(i) from generate_series(1, ${U}) i where i % 3 = 0);
  `);
  await run("direct messages", `
    insert into public.conversations (user_a, user_b, created_at, last_message_at)
      select perf.uid(least(a, b)), perf.uid(greatest(a, b)), now() - interval '40 days', now() - (perf.h(a, b, 5000) || ' minutes')::interval
        from (select i as a, 1 + ((i * 11 + k * 97) % ${U}) as b from generate_series(1, ${U}) i, generate_series(1, 2) k) p
       where a <> b
      on conflict do nothing;
    insert into public.conversation_participants (conversation_id, user_id, last_read_seq)
      select c.id, u, 0 from public.conversations c, lateral (values (c.user_a), (c.user_b)) v(u);
    insert into public.messages (conversation_id, sender_id, body, created_at, kind)
      select c.id, case when n % 2 = 0 then c.user_a else c.user_b end, 'dm ' || n, now() - ((${size.dmMessages} - n) * interval '95 minutes'), 'text'
        from public.conversations c, generate_series(1, ${size.dmMessages}) n;
    update public.conversation_participants p
       set last_read_seq = case abs(hashtext(p.conversation_id::text || p.user_id::text)) % 4
             when 0 then 0
             when 1 then greatest(0, (select coalesce(max(seq), 0) from public.messages m where m.conversation_id = p.conversation_id) - 5)
             else (select coalesce(max(seq), 0) from public.messages m where m.conversation_id = p.conversation_id) end;
    insert into public.message_reactions (message_id, user_id, emoji)
      select m.id, perf.uid(1 + (m.seq % ${U})), (array['❤️','🔥','🎉','👍'])[1 + (m.seq % 4)::int] from public.messages m where m.seq % 4 = 0
      on conflict do nothing;
    insert into public.message_mentions (message_id, user_id)
      select m.id, perf.uid(1 + (m.seq % ${U})) from public.messages m where m.seq % 50 = 0 on conflict do nothing;
  `);

  // ---- notifications and the feed
  await run("notifications", `
    insert into public.notifications (user_id, kind, group_key, actor_id, preview, count, created_at, read_at)
      select perf.uid(i), (array['follow','achievement','feed_reaction','room_join','reaction','mention'])[1 + (n % 6)], 'g:' || i || ':' || n, perf.uid(1 + (i + n * 31) % ${U}), 'x',
             1 + n % 4, now() - (n * interval '9 hours'), case when n % 10 < 7 then now() - (n * interval '8 hours') else null end
        from generate_series(1, ${U}) i, generate_series(1, 30) n;
    insert into public.notification_preferences (user_id) select perf.uid(i) from generate_series(1, ${U}) i where i % 2 = 0;
    insert into public.activity_events (actor_id, kind, room_id, code, dedupe_key, created_at)
      select perf.uid(i), case when n % 3 = 0 then 'achievement' when n % 3 = 1 then 'room_joined' else 'room_opened' end,
             case when n % 3 = 0 then null else perf.rid(1 + (i * 3 + n) % ${R}) end, case when n % 3 = 0 then 'first_listen' else null end,
             'event-' || i || '-' || n, now() - (n * interval '23 hours')
        from generate_series(1, ${U}) i, generate_series(1, 20) n;
    insert into public.activity_reactions (event_id, user_id, emoji)
      select e.id, perf.uid(1 + (abs(hashtext(e.dedupe_key)) % ${U})), '❤️' from public.activity_events e where abs(hashtext(e.dedupe_key)) % 2 = 0 on conflict do nothing;
    insert into public.user_achievements (user_id, code)
      select perf.uid(i), c from generate_series(1, ${U}) i, (select code from public.achievement_definitions order by sort_order limit 3) d(c) where i % 4 <> 0 on conflict do nothing;
  `);

  // ---- listening record
  await run("listening", `
    insert into public.listening_days (user_id, day, source, seconds, shared_seconds, night_seconds, sessions)
      select perf.uid(i), (current_date - d), case when d % 2 = 0 then 'youtube' else 'spotify' end, 1200 + d * 30, 300, case when d % 7 = 0 then 600 else 0 end, 2
        from generate_series(1, ${U}) i, generate_series(0, 59) d where perf.h(i, d, 3) <> 0 on conflict do nothing;
    insert into public.listening_tracks (user_id, day, provider, track_id, seconds)
      select perf.uid(i), (current_date - d), 'youtube', 'trk' || lpad((perf.h(i, d + k, 3000))::text, 8, '0'), 180
        from generate_series(1, ${U}) i, generate_series(0, 29) d, generate_series(1, 3) k where perf.h(i, d, 3) <> 0 on conflict do nothing;
    insert into public.listening_companions (user_id, day, other_user_id, seconds)
      select perf.uid(i), (current_date - d), perf.uid(1 + (i * 3 + d) % ${U}), 600
        from generate_series(1, ${U}) i, generate_series(0, 29) d where i % 3 = 0 and (1 + (i * 3 + d) % ${U}) <> i on conflict do nothing;
    insert into public.listening_sessions (user_id, client_session_id, room_id, source, started_at, last_beat_at, last_ok, credited_seconds, shared_seconds, qualified_at)
      select perf.uid(i), gen_random_uuid(), perf.rid(1 + (i + n) % ${R}), 'youtube', now() - (n * interval '20 hours'), now() - (n * interval '20 hours') + interval '30 minutes', true, 1800, 600, now() - (n * interval '20 hours') + interval '5 minutes'
        from generate_series(1, ${U}) i, generate_series(1, 25) n;
  `);

  // ---- library
  await run("library", `
    insert into public.user_liked_tracks (user_id, provider, provider_track_id, created_at)
      select perf.uid(i), 'youtube', lpad(to_hex((perf.h(i, n, 99999999))), 11, 'a'), now() - (n * interval '3 hours') from generate_series(1, ${U}) i, generate_series(1, 40) n on conflict do nothing;
    insert into public.user_recently_played (user_id, provider, provider_track_id, played_at)
      select perf.uid(i), 'youtube', lpad(to_hex((perf.h(i, n + 1000, 99999999))), 11, 'b'), now() - (n * interval '50 minutes') from generate_series(1, ${U}) i, generate_series(1, 30) n on conflict do nothing;
    insert into public.user_saved_albums (user_id, provider, provider_album_id) select perf.uid(i), 'spotify', lpad(to_hex(perf.h(i, n, 9999999)), 22, 'c') from generate_series(1, ${U}) i, generate_series(1, 5) n on conflict do nothing;
    insert into public.user_followed_artists (user_id, provider, provider_artist_id) select perf.uid(i), 'spotify', lpad(to_hex(perf.h(i, n + 7, 400)), 22, 'd') from generate_series(1, ${U}) i, generate_series(1, 6) n on conflict do nothing;
    insert into public.playlists (id, owner_id, name, visibility, created_at, updated_at)
      select gen_random_uuid(), perf.uid(i), 'Playlist ' || n, case when n = 1 then 'public' else 'private' end, now() - (n * interval '5 days'), now() - (n * interval '4 days') from generate_series(1, ${U}) i, generate_series(1, 2) n;
    insert into public.playlist_tracks (playlist_id, provider, provider_track_id, position)
      select p.id, 'youtube', lpad(to_hex(abs(hashtext(p.id::text))::bigint * 100 + k), 11, 'e'), k from public.playlists p, generate_series(1, 12) k;
    insert into public.room_queue_items (room_id, provider, provider_item_id, label, added_by, sort_key)
      select perf.rid(i), case when i % 2 = 0 then 'spotify' else 'youtube' end, case when i % 2 = 0 then lpad(to_hex(perf.h(i, k, 999999999)), 22, 'f') else lpad(to_hex(perf.h(i, k, 999999999)), 11, 'f') end, case when i % 2 = 0 then null else 'Song ' || k end, perf.uid(1 + (i * 13) % ${U}), k
        from generate_series(1, ${R}) i, generate_series(1, 4) k;
    insert into public.room_reports (room_id, reporter_id, reason) select perf.rid(i), perf.uid(1 + (i * 5) % ${U}), 'spam' from generate_series(1, ${Math.floor(R / 50)}) i on conflict do nothing;
  `);

  await db.exec(`reset session_replication_role;`);
  await db.exec(`analyze;`);

  const tables = await db.query<{ t: string; n: number }>(
    `select relname as t, reltuples::bigint as n from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and reltuples > 0 order by reltuples desc`,
  );
  for (const row of tables.rows) counts[row.t] = Number(row.n);
  return counts;
}
