/**
 * Whether search engines may list SONORA. OFF unless the host sets SONORA_ALLOW_INDEXING to exactly `true`
 * (Vercel, Project Settings, Environment Variables, Production only). Turning it on is a launch decision:
 * until then every page says "noindex" and robots.txt disallows everything. A preview build can never turn it on
 * (the environment check refuses it). Read on the server at build time, so changing it needs a redeploy.
 */
export function isIndexingAllowed(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return (env.SONORA_ALLOW_INDEXING ?? "").trim() === "true";
}
