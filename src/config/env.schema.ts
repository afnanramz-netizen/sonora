/**
 * Environment variable rules, kept free of side effects so they can be unit
 * tested. The files that actually read process.env are:
 *   - env.public.ts  (browser-safe NEXT_PUBLIC_* values)
 *   - env.server.ts  (secrets, importable from server code only)
 *
 * Every variable is optional here on purpose: the app must start and build
 * without credentials. A feature that needs a value asks for it with
 * requireEnv(), which fails with a clear message naming what is missing.
 * Error messages only ever contain variable NAMES, never values.
 */
import { z } from "zod";

type RawEnv = Readonly<Record<string, string | undefined>>;

/** Blank values (the placeholders in .env.example) count as "not set". */
const blankToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalSecret = z.preprocess(
  blankToUndefined,
  z.string().trim().min(1).optional(),
);

const optionalUrl = (protocol: RegExp) =>
  z.preprocess(blankToUndefined, z.url({ protocol }).optional());

const HTTP = /^https?$/;

export const publicEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.preprocess(
    blankToUndefined,
    z
      .url({ protocol: HTTP })
      .transform((value) => value.replace(/\/+$/, ""))
      .optional(),
  ),
  NEXT_PUBLIC_SUPABASE_URL: optionalUrl(HTTP),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: optionalSecret,
});

// There is deliberately no Supabase secret key (service role), no LiveKit key and no
// licensed-music-provider secret here: the app uses none of them (Phase 11 removed the
// unused settings so a secret that is not needed never has to exist on the host).
export const serverEnvSchema = z.object({
  // Encrypts the Spotify connection cookie (AES-256-GCM). Optional: without it the cookie stays as
  // before (readable text in an HttpOnly cookie) and an old cookie is always still understood.
  // At least 32 random characters (for example 64 hex characters).
  SONORA_COOKIE_SECRET: z.preprocess(blankToUndefined, z.string().trim().min(32).max(256).optional()),
  // Spotify sign-in (PKCE): a public client id and the exact callback address.
  // There is deliberately no Spotify client secret.
  SPOTIFY_CLIENT_ID: optionalSecret,
  SPOTIFY_REDIRECT_URI: optionalUrl(HTTP),
  // YouTube Data API v3 key for music search (server only, never sent to the browser),
  // and the country whose "most popular music" chart the Discover page shows.
  YOUTUBE_API_KEY: optionalSecret,
  // Voice chat (Phase 7). All optional: without them voice uses public STUN servers
  // only. TURN (a relay for strict networks) is configured here and nowhere else.
  VOICE_STUN_URLS: optionalSecret,
  VOICE_TURN_URLS: optionalSecret,
  VOICE_TURN_USERNAME: optionalSecret,
  VOICE_TURN_CREDENTIAL: optionalSecret,
  VOICE_TURN_SECRET: optionalSecret,
  VOICE_TURN_TTL_SECONDS: z.preprocess(blankToUndefined, z.coerce.number().int().min(300).max(86_400).optional()),
  // Search engines (Phase 12A): exactly "true" lets them list the public pages. Read by src/config/indexing.ts
  // straight from process.env (robots.txt, the sitemap and the page tags must not import server-only code).
  // Declared here so the list of settings, .env.example and the tests stay one list. Not a secret.
  SONORA_ALLOW_INDEXING: z.preprocess(blankToUndefined, z.string().trim().max(10).optional()),
  // GIF search in chat (Phase 9): a free GIPHY API key from developers.giphy.com. Server only.
  GIPHY_API_KEY: optionalSecret,
  // Chat file uploads (Phase 9): the largest file in megabytes, 1 to 50 (the Storage
  // bucket's own ceiling is 50). Empty = 25.
  CHAT_MAX_UPLOAD_MB: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(50).optional()),
  YOUTUBE_REGION_CODE: z.preprocess(
    blankToUndefined,
    z
      .string()
      .trim()
      .regex(/^[A-Za-z]{2}$/, "must be a 2-letter country code such as US")
      .transform((value) => value.toUpperCase())
      .optional(),
  ),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;
export type ServerEnv = z.infer<typeof serverEnvSchema>;

/** A variable is set but its value is malformed. */
export class InvalidEnvError extends Error {
  constructor(public readonly problems: readonly string[]) {
    super(`Invalid environment configuration: ${problems.join("; ")}`);
    this.name = "InvalidEnvError";
  }
}

/** A feature needs variables that are not set. */
export class MissingEnvError extends Error {
  constructor(
    public readonly integration: string,
    public readonly missing: readonly string[],
  ) {
    super(
      `${integration} is not configured. Missing environment variables: ${missing.join(", ")}.`,
    );
    this.name = "MissingEnvError";
  }
}

function parseWith<S extends z.ZodType>(schema: S, raw: RawEnv): z.output<S> {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new InvalidEnvError(
      result.error.issues.map(
        (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
      ),
    );
  }
  return result.data;
}

export function parsePublicEnv(raw: RawEnv): PublicEnv {
  return parseWith(publicEnvSchema, raw);
}

export function parseServerEnv(raw: RawEnv): ServerEnv {
  return parseWith(serverEnvSchema, raw);
}

/**
 * Returns the values with the "maybe missing" removed from their types, or
 * throws MissingEnvError naming every variable that is not set.
 * Pass the real variable names as keys so the error message is useful.
 */
export function requireEnv<T extends Record<string, string | undefined>>(
  integration: string,
  values: T,
): { [K in keyof T]: string } {
  const missing = Object.entries(values)
    .filter(([, value]) => value === undefined)
    .map(([name]) => name);
  if (missing.length > 0) throw new MissingEnvError(integration, missing);
  return values as { [K in keyof T]: string };
}
