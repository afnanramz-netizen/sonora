"use server";

import { isSupabaseConfigured } from "@/config/env.public";
import { requireMember } from "@/features/library/require-member";
import { getAuthUser, type AuthUser } from "@/lib/auth/session";
import { checkRoomSource, getSourceCapabilities } from "@/lib/music/sources/capabilities";
import { resolveRoomCommand } from "@/lib/music/sources/playback-commands";
import { parseQueueInput } from "@/lib/music/sources/queue-input";
import { addSongsToRoomSchema, checkSongRefs, roomFit, type AddSongsResult } from "@/lib/rooms/add-songs";
import { roomFailure } from "@/lib/rooms/failures";
import { hashInviteToken } from "@/lib/rooms/invite-secret";
import { parseInvite } from "@/lib/rooms/invite-token";
import {
  PLAYBACK_COLUMNS,
  QUEUE_COLUMNS,
  toLivePlayback,
  toQueueItem,
  toRole,
  toSource,
  toSyncedState,
  type PlaybackRow,
  type QueueRow,
} from "@/lib/rooms/mappers";
import type { LivePlayback } from "@/lib/rooms/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";
import { parseInput } from "@/lib/validation/parse";
import {
  addQueueItemSchema,
  autoplayNextSchema,
  createLiveRoomSchema,
  joinByCodeSchema,
  moveQueueItemSchema,
  playbackCommandSchema,
  removeQueueItemSchema,
  roomIdSchema,
  shuffleQueueSchema,
} from "@/lib/validation/rooms";
import type { ActionFailure, ActionResult } from "@/types/result";

/**
 * Everything that changes a live room. Each action: (1) is the service set up,
 * (2) who is asking (re-checked here, never trusted from the browser),
 * (3) validate the input again, (4) act with the person's OWN login, so the
 * database's Row Level Security decides as well. See docs/MUSIC_SOURCES.md and
 * supabase/migrations/20261213150000_rooms_queue_playback.sql.
 */

async function requireUser(): Promise<{ user: AuthUser } | { failure: ActionFailure }> {
  if (!isSupabaseConfigured()) return { failure: fail("unavailable", "Accounts are not set up on this server yet.") };
  const user = await getAuthUser();
  if (!user) return { failure: fail("unauthenticated", "Your session has ended. Sign in again to continue.") };
  return { user };
}

/* ---- Rooms ---------------------------------------------------------------- */

export async function createRoomAction(input: unknown): Promise<ActionResult<{ roomId: string }>> {
  const auth = await requireUser();
  if ("failure" in auth) return auth.failure;

  const parsed = parseInput(createLiveRoomSchema, input);
  if (!parsed.ok) return parsed;
  const { name, category, isPrivate, source, description, maxMembers, invitePolicy, linksEnabled, modsCanRemove, tags } = parsed.data;

  // The same rule the database enforces, checked first so the person gets a clear sentence.
  const allowed = checkRoomSource(source, isPrivate);
  if (!allowed.ok) return fail("validation_failed", allowed.message, { source: [allowed.message] });

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("rooms")
    .insert({
      host_id: auth.user.id,
      name,
      category,
      is_private: isPrivate,
      music_source: source,
      description: description ?? null,
      max_members: maxMembers,
      invite_policy: invitePolicy,
      links_enabled: linksEnabled,
      mods_can_remove: modsCanRemove,
      // Sent only when there are tags, so a server that has not had the tags update still makes rooms without them.
      ...(tags && tags.length > 0 ? { tags } : {}),
    })
    .select("id")
    .maybeSingle<{ id: string }>();

  if (error) return roomFailure(error, "The room could not be created. Try again in a moment.");
  if (!data) return fail("internal", "The room could not be created. Try again in a moment.");
  return ok({ roomId: data.id });
}

export async function joinRoomAction(input: unknown): Promise<ActionResult<{ roomId: string }>> {
  const auth = await requireUser();
  if ("failure" in auth) return auth.failure;
  const parsed = parseInput(roomIdSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("join_room", { p_room_id: parsed.data.roomId });
  if (error) return roomFailure(error, "You could not join the room. Try again in a moment.");
  return ok({ roomId: String(data) });
}

/**
 * Accepts a whole invitation link or just its code. Two kinds exist: a link
 * token (made by an invitation link, hashed here so the database never sees the
 * token) and the old permanent 32-character code of rooms made before links.
 */
export async function joinByCodeAction(input: unknown): Promise<ActionResult<{ roomId: string }>> {
  const auth = await requireUser();
  if ("failure" in auth) return auth.failure;
  const parsed = parseInput(joinByCodeSchema, input);
  if (!parsed.ok) return parsed;

  const invite = parseInvite(parsed.data.code);
  if (!invite) return fail("validation_failed", "That does not look like an invite link or code.", { code: ["That does not look like an invite link or code."] });

  const supabase = await createSupabaseServerClient();
  const { data, error } =
    invite.kind === "legacy"
      ? await supabase.rpc("join_room_by_code", { p_code: invite.code })
      : await supabase.rpc("join_room_by_link", { p_token_hash: hashInviteToken(invite.token) });
  if (error) return roomFailure(error, "You could not join the room. Try again in a moment.");
  return ok({ roomId: String(data) });
}

export async function leaveRoomAction(input: unknown): Promise<ActionResult> {
  const auth = await requireUser();
  if ("failure" in auth) return auth.failure;
  const parsed = parseInput(roomIdSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("room_members")
    .delete()
    .eq("room_id", parsed.data.roomId)
    .eq("user_id", auth.user.id)
    .select("user_id");
  if (error) return roomFailure(error, "You could not leave the room. Try again in a moment.");
  if (!data || data.length === 0) {
    return fail("forbidden", "The host cannot leave their own room. Delete the room instead.");
  }
  return ok();
}

export async function deleteRoomAction(input: unknown): Promise<ActionResult> {
  const auth = await requireUser();
  if ("failure" in auth) return auth.failure;
  const parsed = parseInput(roomIdSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("rooms").delete().eq("id", parsed.data.roomId).select("id");
  if (error) return roomFailure(error, "The room could not be deleted. Try again in a moment.");
  if (!data || data.length === 0) return fail("forbidden", "Only the host can delete a room.");
  return ok();
}

/* ---- Queue ---------------------------------------------------------------- */

export async function addQueueItemAction(input: unknown): Promise<ActionResult<{ itemId: string }>> {
  const auth = await requireUser();
  if ("failure" in auth) return auth.failure;
  const parsed = parseInput(addQueueItemSchema, input);
  if (!parsed.ok) return parsed;
  const { roomId, input: rawInput, label } = parsed.data;

  const supabase = await createSupabaseServerClient();
  const { data: room } = await supabase
    .from("rooms")
    .select("music_source")
    .eq("id", roomId)
    .maybeSingle<{ music_source: string }>();
  if (!room) return fail("not_found", "That room does not exist, or you are not in it.");

  // The room's own source decides what can be added: a link for another source is refused.
  const item = parseQueueInput(toSource(room.music_source), rawInput, label);
  if (!item.ok) return fail("validation_failed", item.message, { input: [item.message] });

  const { data, error } = await supabase
    .from("room_queue_items")
    .insert({
      room_id: roomId,
      provider: item.item.provider,
      provider_item_id: item.item.providerItemId,
      label: item.item.label,
      added_by: auth.user.id,
    })
    .select("id")
    .maybeSingle<{ id: string }>();
  if (error) return roomFailure(error, "The item could not be added. Try again in a moment.");
  if (!data) return fail("internal", "The item could not be added. Try again in a moment.");
  return ok({ itemId: data.id });
}

export async function removeQueueItemAction(input: unknown): Promise<ActionResult> {
  const auth = await requireUser();
  if ("failure" in auth) return auth.failure;
  const parsed = parseInput(removeQueueItemSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("room_queue_items")
    .delete()
    .eq("id", parsed.data.itemId)
    .eq("room_id", parsed.data.roomId)
    .select("id");
  if (error) return roomFailure(error, "The item could not be removed. Try again in a moment.");
  if (!data || data.length === 0) return fail("forbidden", "You can only remove items you added, unless you run the room.");
  return ok();
}

/**
 * Moves one song in the queue: right after `afterItemId`, or first when that is
 * null. Only the host and moderators, in an open room; the database checks it and
 * applies one reorder at a time per room, so two people never overwrite each other.
 */
export async function moveQueueItemAction(input: unknown): Promise<ActionResult> {
  const auth = await requireUser();
  if ("failure" in auth) return auth.failure;
  const parsed = parseInput(moveQueueItemSchema, input);
  if (!parsed.ok) return parsed;
  const { roomId, itemId, afterItemId } = parsed.data;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("move_room_queue_item", {
    p_room_id: roomId,
    p_item_id: itemId,
    p_after_item_id: afterItemId,
  });
  if (error) return roomFailure(error, "The song could not be moved. Try again in a moment.");
  return ok();
}

/** Shuffles the songs still to come. What has played, and the song that is loaded, stay where they are. */
export async function shuffleQueueAction(input: unknown): Promise<ActionResult> {
  const auth = await requireUser();
  if ("failure" in auth) return auth.failure;
  const parsed = parseInput(shuffleQueueSchema, input);
  if (!parsed.ok) return parsed;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("shuffle_room_queue", { p_room_id: parsed.data.roomId });
  if (error) return roomFailure(error, "The queue could not be shuffled. Try again in a moment.");
  return ok();
}

/**
 * Adds songs picked on SONORA's music pages (search, albums, the Library) to a
 * room's queue, instead of pasting a link. Only the provider and the song's id
 * are saved, exactly as for a pasted link. The room's own source decides what it
 * takes (a Spotify room takes Spotify songs only, a YouTube room YouTube only),
 * and the database re-checks that, who may add, the id shape and the 100-item cap.
 *
 * Songs go in one at a time, in the order given, because the queue is ordered by
 * the time each row was saved: one bulk insert would give every song the same
 * time and scramble an album. A song already in the queue is left alone. If the
 * run stops part-way (the queue fills up), the result says how many went in.
 */
export async function addSongsToRoomAction(input: unknown): Promise<ActionResult<AddSongsResult>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;

  const parsed = addSongsToRoomSchema.safeParse(input);
  if (!parsed.success) return fail("validation_failed", parsed.error.issues[0]?.message ?? "That is not a valid request.");
  const { roomId, refs } = parsed.data;

  const checked = checkSongRefs(refs);
  if (!checked.ok) return fail("validation_failed", checked.message);

  const supabase = await createSupabaseServerClient();
  const [room, membership] = await Promise.all([
    supabase.from("rooms").select("music_source").eq("id", roomId).maybeSingle<{ music_source: string }>(),
    supabase.from("room_members").select("role").eq("room_id", roomId).eq("user_id", who.userId).maybeSingle<{ role: string }>(),
  ]);
  if (!room.data || !membership.data) return fail("not_found", "That room does not exist, or you are not in it.");

  const fit = roomFit(toSource(room.data.music_source), checked.provider);
  if (!fit.ok) return fail("validation_failed", fit.reason);

  const present = await supabase
    .from("room_queue_items")
    .select("provider_item_id")
    .eq("room_id", roomId)
    .eq("provider", checked.provider)
    .in("provider_item_id", [...checked.ids]);
  if (present.error) return roomFailure(present.error, "The songs could not be added. Try again in a moment.");
  const already = new Set((present.data ?? []).map((row: { provider_item_id: string }) => row.provider_item_id));

  let added = 0;
  let alreadyThere = 0;
  let stoppedBy: AddSongsResult["stoppedBy"] = null;
  for (const [index, providerItemId] of checked.ids.entries()) {
    if (already.has(providerItemId)) {
      alreadyThere += 1;
      continue;
    }
    const { error } = await supabase.from("room_queue_items").insert({
      room_id: roomId,
      provider: checked.provider,
      provider_item_id: providerItemId,
      label: null,
      added_by: who.userId,
    });
    if (error) {
      // Nothing went in at all: say why, as any other refusal would.
      if (added === 0 && alreadyThere === 0 && index === 0) return roomFailure(error, "The songs could not be added. Try again in a moment.");
      stoppedBy = (error.message ?? "").includes("queue_full") ? "queue_full" : "error";
      break;
    }
    added += 1;
  }
  const handled = added + alreadyThere;
  const notAdded = stoppedBy ? checked.ids.length - handled : 0;
  return ok({ added, alreadyThere, notAdded, stoppedBy });
}

/* ---- Shared playback (SONORA Music and YouTube rooms only) ---------------- */

export async function playbackCommandAction(input: unknown): Promise<ActionResult<{ playback: LivePlayback }>> {
  const auth = await requireUser();
  if ("failure" in auth) return auth.failure;
  const parsed = parseInput(playbackCommandSchema, input);
  if (!parsed.ok) return parsed;
  const { roomId, expectedRevision, command } = parsed.data;

  const supabase = await createSupabaseServerClient();
  const [room, membership, stateRow, queueRows] = await Promise.all([
    supabase.from("rooms").select("music_source").eq("id", roomId).maybeSingle<{ music_source: string }>(),
    supabase.from("room_members").select("role").eq("room_id", roomId).eq("user_id", auth.user.id).maybeSingle<{ role: string }>(),
    supabase.from("room_playback_state").select(PLAYBACK_COLUMNS).eq("room_id", roomId).maybeSingle<PlaybackRow>(),
    supabase
      .from("room_queue_items")
      .select(QUEUE_COLUMNS)
      .eq("room_id", roomId)
      .order("sort_key", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
  ]);

  if (!room.data || !membership.data) return fail("not_found", "That room does not exist, or you are not in it.");
  const source = toSource(room.data.music_source);

  // A source that cannot share playback never gets a shared state (Spotify).
  if (!getSourceCapabilities(source).sharedPlaybackState || !stateRow.data) {
    return fail("validation_failed", "This room's music source does not have shared playback.");
  }
  const role = toRole(membership.data.role);
  if (role !== "host" && role !== "co_host") {
    // Every member may, once migration 23 is run (the function exists only then; the database enforces it either way).
    const open = await supabase.rpc("members_can_control_playback");
    if (open.error || open.data !== true) return fail("forbidden", "Only the host can control playback for the room.");
  }

  const current = toLivePlayback(stateRow.data);
  if (current.revision !== expectedRevision) {
    return fail("conflict", "The room changed while you were pressing that. It has been refreshed.");
  }

  const queue = ((queueRows.data ?? []) as QueueRow[]).map(toQueueItem);
  const resolved = resolveRoomCommand({
    command,
    state: toSyncedState(current, source),
    currentItemId: current.queueItemId,
    queue: queue.map((item) => ({ id: item.id, providerItemId: item.providerItemId })),
    source,
    serverNowMs: Date.now(),
    actorId: auth.user.id,
    repeatMode: current.repeatMode,
  });
  if (resolved.kind === "noop") return ok({ playback: current });
  if (resolved.kind === "rejected") return fail("validation_failed", resolved.message);

  const next = resolved.state;
  // The write only succeeds if the revision is still the one we read (no lost updates).
  const { data, error } = await supabase
    .from("room_playback_state")
    .update({
      revision: next.revision,
      queue_item_id: resolved.queueItemId,
      provider_item_id: resolved.providerItemId,
      status: next.status,
      position_ms: Math.round(next.positionMs),
      anchor_server_time_ms: Math.round(next.anchorServerTimeMs),
      updated_by: auth.user.id,
      repeat_mode: resolved.repeatMode,
    })
    .eq("room_id", roomId)
    .eq("revision", expectedRevision)
    .select(PLAYBACK_COLUMNS)
    .maybeSingle<PlaybackRow>();

  if (error) return roomFailure(error, "That could not be applied. Try again in a moment.");
  if (!data) return fail("conflict", "The room changed while you were pressing that. It has been refreshed.");
  return ok({ playback: toLivePlayback(data) });
}

/**
 * Autoplay: the queue ran out, so add a suggested song and play it. Several
 * players can see the same song end at once; only the first change of that
 * revision wins, and a song added for a losing one is taken back out.
 */
export async function autoplayNextAction(input: unknown): Promise<ActionResult<{ playback: LivePlayback }>> {
  const auth = await requireUser();
  if ("failure" in auth) return auth.failure;
  const parsed = parseInput(autoplayNextSchema, input);
  if (!parsed.ok) return parsed;
  const { roomId, expectedRevision, endedItemId, videoId } = parsed.data;

  const supabase = await createSupabaseServerClient();
  const [room, stateRow, last] = await Promise.all([
    supabase.from("rooms").select("music_source").eq("id", roomId).maybeSingle<{ music_source: string }>(),
    supabase.from("room_playback_state").select(PLAYBACK_COLUMNS).eq("room_id", roomId).maybeSingle<PlaybackRow>(),
    supabase
      .from("room_queue_items")
      .select(QUEUE_COLUMNS)
      .eq("room_id", roomId)
      .order("sort_key", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1),
  ]);
  if (!room.data || !stateRow.data) return fail("not_found", "That room does not exist, or you are not in it.");
  if (toSource(room.data.music_source) !== "youtube") return fail("validation_failed", "Autoplay works in YouTube rooms.");

  const current = toLivePlayback(stateRow.data);
  // Someone else has moved the room on, or a song was added after this one: nothing to do here.
  const lastItem = ((last.data ?? []) as QueueRow[]).map(toQueueItem)[0];
  if (current.revision !== expectedRevision || current.queueItemId !== endedItemId || lastItem?.id !== endedItemId) {
    return playbackCommandAction({ roomId, expectedRevision, command: { type: "advance", itemId: endedItemId } });
  }

  const added = await addQueueItemAction({ roomId, input: videoId, label: null });
  if (!added.ok) return added;
  const played = await playbackCommandAction({ roomId, expectedRevision, command: { type: "load", itemId: added.data.itemId } });
  if (!played.ok) await removeQueueItemAction({ roomId, itemId: added.data.itemId });
  return played;
}
