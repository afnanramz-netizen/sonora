export type CheckResult = { id: string; label: string; status: "pass" | "fail" | "note"; detail: string; blocking: boolean };
export type ChecklistItem = { section: string; id: string; ticked: boolean; text: string; auto: string | null };
export function parseObjectLiteral(source: string, name: string): Record<string, string | number | boolean | null> | null;
export function parseChecklist(markdown: string): ChecklistItem[];
export function localChecks(input: {
  legalSource: string;
  launchSource: string;
  environments: { production?: { appUrl?: string; supabaseUrl?: string } };
  pkg: { version?: string };
  changelog: string;
  checklist: string;
  git: { available: boolean; dirty?: number; branch?: string; tags?: string[] };
}): CheckResult[];
export function liveChecks(baseUrl: string, fetchFn: typeof fetch, options?: { expect?: "hidden" | "public"; region?: string | null }): Promise<CheckResult[]>;
export function formatReport(results: CheckResult[], title: string): string;
export function blockersOf(results: CheckResult[]): number;
