"use server";

/**
 * What an administrator can DO to an account. Each action confirms the caller is an administrator whose role allows it,
 * checks the input, and calls one database function, which checks the role and the rank again, makes the change, writes the
 * history row and the audit entry in one transaction. The database's own words are never shown: friendlyDbError turns them
 * into plain ones. Nothing here can reach an account's e-mail, password or sign-in details.
 */
import { z } from "zod";

import { logEvent } from "@/lib/observability/log";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fail, ok } from "@/lib/utils/result";
import { parseInput } from "@/lib/validation/parse";
import type { ActionResult } from "@/types/result";

import { getAdminVisitor } from "../guard";
import { refuse } from "../overview/gate";
import { isRange, type Loaded } from "../overview/types";
import { friendlyDbError } from "./errors";
import { refuseAction } from "./gate";
import { loadUsersInsights } from "./server";
import { WARNING_CATEGORIES, type UsersInsights } from "./types";

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "That is not a valid account.");
// No control characters: a reason is a sentence, not a place to hide anything.
const reason = z
  .string()
  .trim()
  .min(5, "Write a reason of at least 5 characters.")
  .max(500, "Keep the reason under 500 characters.")
  .refine((v) => !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v), "The reason has characters that are not allowed.");
const note = z
  .string()
  .trim()
  .min(1, "Write something first.")
  .max(1000, "Keep a note under 1,000 characters.")
  .refine((v) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v), "The note has characters that are not allowed.");

const suspendSchema = z.object({ userId: uuid, reason, days: z.number().int().min(1).max(365) });
const restoreSchema = z.object({ userId: uuid, reason });
const deactivateSchema = z.object({ userId: uuid, reason });
const warnSchema = z.object({ userId: uuid, category: z.enum(WARNING_CATEGORIES), reason });
const roleSchema = z.object({ userId: uuid, role: z.enum(["super_admin", "admin", "moderator", "content_manager", "support"]).nullable(), reason });
const addNoteSchema = z.object({ userId: uuid, note });
const updateNoteSchema = z.object({ noteId: uuid, note });
const deleteNoteSchema = z.object({ noteId: uuid });

async function run<T>(name: string, rpc: string, args: Record<string, unknown>, shape: (data: unknown) => T): Promise<ActionResult<T>> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc(rpc, args);
    if (error) {
      // The log says which action and which database code, never who or what was typed.
      logEvent("warn", "admin_user_action_refused", { action: name, code: error.code ?? "unknown", reason: (error.message ?? "").slice(0, 40) });
      const friendly = friendlyDbError(error);
      return fail(friendly.code, friendly.message);
    }
    return ok(shape(data));
  } catch {
    return fail("unavailable", "The database could not be reached. Try again in a moment.");
  }
}

export async function suspendUserAction(input: unknown): Promise<ActionResult<{ until: string }>> {
  const { visitor } = await getAdminVisitor();
  const no = refuseAction(visitor, "users.suspend");
  if (no) return no;
  const parsed = parseInput(suspendSchema, input);
  if (!parsed.ok) return parsed;
  return run("suspend", "admin_user_suspend", { p_user: parsed.data.userId, p_reason: parsed.data.reason, p_days: parsed.data.days }, (data) => ({ until: String(data) }));
}

export async function restoreUserAction(input: unknown): Promise<ActionResult<void>> {
  const { visitor } = await getAdminVisitor();
  const no = refuseAction(visitor, "users.suspend");
  if (no) return no;
  const parsed = parseInput(restoreSchema, input);
  if (!parsed.ok) return parsed;
  return run("restore", "admin_user_restore", { p_user: parsed.data.userId, p_reason: parsed.data.reason }, () => undefined);
}

export async function deactivateUserAction(input: unknown): Promise<ActionResult<void>> {
  const { visitor } = await getAdminVisitor();
  const no = refuseAction(visitor, "users.deactivate");
  if (no) return no;
  const parsed = parseInput(deactivateSchema, input);
  if (!parsed.ok) return parsed;
  return run("deactivate", "admin_user_deactivate", { p_user: parsed.data.userId, p_reason: parsed.data.reason }, () => undefined);
}

export async function warnUserAction(input: unknown): Promise<ActionResult<void>> {
  const { visitor } = await getAdminVisitor();
  const no = refuseAction(visitor, "users.warn");
  if (no) return no;
  const parsed = parseInput(warnSchema, input);
  if (!parsed.ok) return parsed;
  return run("warn", "admin_user_warn", { p_user: parsed.data.userId, p_category: parsed.data.category, p_reason: parsed.data.reason }, () => undefined);
}

export async function setUserRoleAction(input: unknown): Promise<ActionResult<void>> {
  const { visitor } = await getAdminVisitor();
  const no = refuseAction(visitor, "users.roles");
  if (no) return no;
  const parsed = parseInput(roleSchema, input);
  if (!parsed.ok) return parsed;
  return run("role", "admin_user_set_role", { p_user: parsed.data.userId, p_role: parsed.data.role, p_reason: parsed.data.reason }, () => undefined);
}

export async function addUserNoteAction(input: unknown): Promise<ActionResult<void>> {
  const { visitor } = await getAdminVisitor();
  const no = refuseAction(visitor, "users.notes");
  if (no) return no;
  const parsed = parseInput(addNoteSchema, input);
  if (!parsed.ok) return parsed;
  return run("note_add", "admin_user_note_add", { p_user: parsed.data.userId, p_note: parsed.data.note }, () => undefined);
}

export async function updateUserNoteAction(input: unknown): Promise<ActionResult<void>> {
  const { visitor } = await getAdminVisitor();
  const no = refuseAction(visitor, "users.notes");
  if (no) return no;
  const parsed = parseInput(updateNoteSchema, input);
  if (!parsed.ok) return parsed;
  return run("note_edit", "admin_user_note_update", { p_note: parsed.data.noteId, p_note_text: parsed.data.note }, () => undefined);
}

export async function deleteUserNoteAction(input: unknown): Promise<ActionResult<void>> {
  const { visitor } = await getAdminVisitor();
  const no = refuseAction(visitor, "users.notes");
  if (no) return no;
  const parsed = parseInput(deleteNoteSchema, input);
  if (!parsed.ok) return parsed;
  return run("note_delete", "admin_user_note_delete", { p_note: parsed.data.noteId }, () => undefined);
}

/** The insights for a time range, asked again by the page when the range changes. */
export async function loadUsersInsightsAction(range: string): Promise<Loaded<UsersInsights>> {
  const { visitor } = await getAdminVisitor();
  const no = refuse(visitor, "users.view");
  if (no) return no;
  if (!isRange(range)) return { ok: false, reason: "That time range does not exist." };
  return loadUsersInsights(range);
}
