/** What the power control says it will do next, and what the page reports once it has been pressed. Tiny on purpose: every page with the footer loads this. */
export const POWER_LABEL = { on: "Turn off the sound universe", off: "Restore the sound universe" } as const;
export const POWER_STATUS = { on: "The sound universe is on.", off: "The sound universe is off." } as const;
