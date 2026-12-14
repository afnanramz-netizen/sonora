/** What is being shared, as a label. It only describes the share; nothing depends on it. */
export type ShareSurface = "monitor" | "window" | "browser" | "unknown";

/** Reads the label from what the browser says about the captured track (the picker decides, not SONORA). */
export function surfaceFromSettings(settings: { displaySurface?: unknown } | null | undefined): ShareSurface {
  const value = settings?.displaySurface;
  return value === "monitor" || value === "window" || value === "browser" ? value : "unknown";
}

/** "is sharing ..." in plain words. */
export function surfaceLabel(surface: ShareSurface): string {
  switch (surface) {
    case "monitor":
      return "their entire screen";
    case "window":
      return "a window";
    case "browser":
      return "a browser tab";
    default:
      return "their screen";
  }
}

/** The same, for the person who is sharing ("You are sharing ..."). */
export function ownSurfaceLabel(surface: ShareSurface): string {
  switch (surface) {
    case "monitor":
      return "your entire screen";
    case "window":
      return "a window";
    case "browser":
      return "a browser tab";
    default:
      return "your screen";
  }
}

export function isShareSurface(value: unknown): value is ShareSurface {
  return value === "monitor" || value === "window" || value === "browser" || value === "unknown";
}
