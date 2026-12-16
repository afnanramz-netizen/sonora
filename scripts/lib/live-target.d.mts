export const REQUIRED: string[];
export const BLANKED: string[];
export function parseEnvFile(text: string): Record<string, string>;
export function projectRef(url: string): string | null;
export function looksLikeSecretKey(value: string): boolean;
export type LiveTarget = { supabaseUrl: string; publishableKey: string; ref: string };
export function resolveLiveTarget(
  env: Record<string, string | undefined>,
  production: { supabaseUrl: string; appUrl?: string },
): { ok: true; target: LiveTarget } | { ok: false; problems: string[] };
export function liveEnvironment(target: LiveTarget, port: number, baseEnv?: Record<string, string | undefined>): Record<string, string | undefined>;
export function findHost(dir: string, host: string, found?: string[]): string[];
export function scanBuildForHost(root: string, productionRef: string): string[];
