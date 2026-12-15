import { z } from "zod";

/**
 * Zod can speed up parsing by compiling a parser with `new Function(...)`; before it does
 * it tries the call once to see whether the page allows it. A strict Content-Security-Policy
 * (src/lib/security/csp.ts) reports that harmless probe as a violation, which would bury the
 * real reports. In the BROWSER the speed-up is not needed, so it is switched off there; the
 * server keeps it (a policy does not govern the server).
 */
if (typeof window !== "undefined") {
  z.config({ jitless: true });
}
