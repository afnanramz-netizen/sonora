/**
 * CSV for the user export. Two rules matter more than the format:
 *  1. A cell that a spreadsheet would read as a formula (it starts with = + - @ or a tab or carriage return) is made
 *     harmless by a leading apostrophe, so a member who called themselves "=HYPERLINK(...)" cannot run anything on an
 *     administrator's computer.
 *  2. Only the columns the database function returns are written: never a password, a token or anything from sign-in.
 */
const FORMULA_START = /^[=+\-@\t\r]/;
/** After line breaks are flattened a formula can sit behind spaces; some programs still read it. */
const FORMULA_AFTER_SPACE = /^\s*[=+\-@]/;

export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : value instanceof Date ? value.toISOString() : String(value);
  const startsLikeFormula = FORMULA_START.test(text);
  // Line breaks inside a cell are flattened: they help nobody in an export and complicate every importer.
  text = text.replace(/[\r\n]+/g, " ");
  if (startsLikeFormula || FORMULA_AFTER_SPACE.test(text)) text = `'${text}`;
  return /[",]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvRow(cells: readonly unknown[]): string {
  return cells.map(csvCell).join(",");
}

export interface ExportRow {
  readonly user_id: string;
  readonly username: string;
  readonly display_name: string;
  readonly email: string | null;
  readonly status: string;
  readonly role: string | null;
  readonly verified: boolean | null;
  readonly created_at: string;
  readonly last_active: string | null;
}

export const EXPORT_HEADER = ["User ID", "Name", "Username", "Email", "Status", "Role", "Verified", "Registered (UTC)", "Last active (UTC)"] as const;

export function exportCsv(rows: readonly ExportRow[]): string {
  const lines = [csvRow(EXPORT_HEADER)];
  for (const r of rows) {
    lines.push(csvRow([r.user_id, r.display_name, r.username, r.email, r.status, r.role ?? "member", r.verified === null ? "n/a" : r.verified ? "yes" : "no", r.created_at, r.last_active]));
  }
  // A byte-order mark lets Excel read names with accents correctly.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
