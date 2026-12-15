"use server";

import { z } from "zod";

import { requireMember } from "@/features/library/require-member";
import { loadPeople } from "@/lib/people/queries";
import { PEOPLE_GENRE_MAX, PEOPLE_QUERY_MAX, type PeoplePage } from "@/lib/people/types";
import { REPORT_DETAILS_MAX, REPORT_REASONS, type ReportReason } from "@/lib/rooms/settings";
import { socialFailure } from "@/lib/social/failures";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";
import { parseInput } from "@/lib/validation/parse";
import { reportRoomSchema } from "@/lib/validation/room-admin";
import { uuidSchema } from "@/lib/validation/common";
import type { ActionResult } from "@/types/result";

/**
 * Everything discovery asks or changes beyond the room list: finding people, reporting
 * a room and reading what was reported about your own. Each action: (1) who is asking
 * (checked here, never trusted from the browser), (2) the input checked again, (3) a
 * database function called with the person's OWN login. The functions
 * (supabase/migrations/20261214290000_discovery.sql) decide who may see or do what.
 */

const clean = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform((value) => value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max))
    .transform((value) => (value === "" ? null : value));

const peopleSchema = z.object({
  query: clean(PEOPLE_QUERY_MAX).nullable().default(null),
  genre: clean(PEOPLE_GENRE_MAX).nullable().default(null),
  page: z.number().int().min(1).max(80).default(1),
});

const roomOnlySchema = z.object({ roomId: uuidSchema });

/** People you may like (no words), or a search by name or genre. One page of twelve. */
export async function discoverPeopleAction(input: unknown): Promise<ActionResult<PeoplePage>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(peopleSchema, input ?? {});
  if (!parsed.ok) return parsed;
  const loaded = await loadPeople(parsed.data);
  if (loaded.status === "ok") return ok(loaded.data);
  if (loaded.status === "rate_limited") return fail("rate_limited", "You are doing that very fast. Wait a little and try again.");
  return fail("unavailable", loaded.notSetUp ? "People are not available yet on this server." : "People could not be loaded. Try again in a moment.");
}

/** Reports a public room (or one you are in). Not your own; once at a time per room. */
export async function reportRoomAction(input: unknown): Promise<ActionResult> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(reportRoomSchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("report_room", {
    p_room: parsed.data.roomId,
    p_reason: parsed.data.reason,
    p_details: parsed.data.details ?? null,
  });
  if (error) return socialFailure(error, "Your report could not be sent. Try again in a moment.");
  return ok();
}

export interface RoomReportItem {
  id: string;
  reason: ReportReason;
  details: string | null;
  status: "open" | "reviewed" | "dismissed";
  createdAt: string;
}
export interface RoomReports {
  openCount: number;
  items: RoomReportItem[];
}

const reportsRow = z.object({
  open_count: z.coerce.number().int().min(0),
  items: z.array(
    z.object({
      id: z.string().uuid(),
      reason: z.enum(REPORT_REASONS.map((r) => r.value) as [ReportReason, ...ReportReason[]]),
      details: z.string().max(REPORT_DETAILS_MAX).nullable(),
      status: z.enum(["open", "reviewed", "dismissed"]),
      created_at: z.string().min(1),
    }),
  ),
});

/** What was reported about a room, for its host and moderators. Never who reported. */
export async function listRoomReportsAction(input: unknown): Promise<ActionResult<RoomReports>> {
  const who = await requireMember();
  if ("failure" in who) return who.failure;
  const parsed = parseInput(roomOnlySchema, input);
  if (!parsed.ok) return parsed;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("list_room_reports", { p_room: parsed.data.roomId });
  if (error) return socialFailure(error, "The reports could not be loaded. Try again in a moment.");
  const row = reportsRow.safeParse(data);
  if (!row.success) return fail("unavailable", "The server sent something unexpected. Try again in a moment.");
  return ok({
    openCount: row.data.open_count,
    items: row.data.items.map((item) => ({ id: item.id, reason: item.reason, details: item.details, status: item.status, createdAt: item.created_at })),
  });
}
