/**
 * The audit log, as the app writes it. Every later stage records what an
 * administrator did through this, so the rules live in one place: a fixed list
 * of actions, no secrets, and a failure to record is noticed but never breaks
 * the action itself.
 */
import { logEvent } from "@/lib/observability/log";

export const AUDIT_ACTIONS = [
  // Stage 01
  "admin.sign_in",
  "admin.sign_out",
  "admin.password_changed",
  "admin.email_change_requested",
  // For later stages
  "account.suspended",
  "account.restored",
  "room.closed",
  "content.removed",
  "admin.role_changed",
  "moderation.decided",
  "security.changed",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

const SECRET_KEY = /password|passwd|token|secret|cookie|authorization|api_?key|service_?role/i;

/** Drops anything that looks like a secret, at any depth. The database refuses such keys as well. */
export function scrubDetails(details: Record<string, unknown>): Record<string, unknown> {
  const clean = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(clean);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).filter(([key]) => !SECRET_KEY.test(key)).map(([key, inner]) => [key, clean(inner)]));
    }
    return value;
  };
  return clean(details) as Record<string, unknown>;
}

export interface AuditClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ error: { code?: string; message?: string } | null }>;
}

/** Records one action as the signed-in administrator. True when it was written. */
export async function recordAdminAction(
  client: AuditClient,
  entry: { action: AuditAction; targetType?: string; targetId?: string; details?: Record<string, unknown> },
): Promise<boolean> {
  try {
    const { error } = await client.rpc("admin_log_action", {
      p_action: entry.action,
      p_target_type: entry.targetType ?? null,
      p_target_id: entry.targetId ?? null,
      p_details: scrubDetails(entry.details ?? {}),
    });
    if (!error) return true;
    logEvent("warn", "admin_audit_failed", { action: entry.action, code: error.code ?? "unknown" });
  } catch {
    logEvent("warn", "admin_audit_failed", { action: entry.action, code: "network" });
  }
  return false;
}
