/** Dates for user management. Always UTC and always the same text on the server and in the browser. */
import { ROLE_LABEL, type AdminRole } from "../roles";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/** "21 Dec 2026" */
export function utcDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "21 Dec 2026, 17:03 UTC" */
export function utcDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : `${utcDate(iso)}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC`;
}

export const roleLabel = (role: AdminRole | null): string => (role ? ROLE_LABEL[role] : "Member");

/** "1 day", "3 days" */
export const daysLabel = (days: number): string => (days === 1 ? "1 day" : `${days} days`);

/** Two letters for an avatar that has no picture. */
export function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
}
