/**
 * Runs in the browser BEFORE the app's own code (Next.js "instrumentation-client").
 * Anything that must be in place before the first module of the app is evaluated goes
 * here. Phase 11: stop zod probing for eval, which a Content-Security-Policy reports as
 * a violation (the probe runs while the first schemas are built, earlier than any
 * component could change the setting).
 */
import "@/lib/validation/browser-config";
