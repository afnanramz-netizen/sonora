/**
 * Why the browser's screen picker did not give a screen, in words a person can
 * use. The browser decides what is shareable and shows its own picker; SONORA
 * can only report what came back.
 */

export type CaptureProblem =
  /** The person closed the picker or pressed Cancel. Their choice: nothing to say. */
  | "cancelled"
  /** The operating system is blocking the browser from recording the screen (macOS "Screen Recording"). */
  | "system_blocked"
  /** Sharing has to start from a click or tap. */
  | "needs_click"
  /** This browser cannot share a screen (phones and tablets cannot). */
  | "unsupported"
  /** Screen capture only works on a secure (https) page. */
  | "insecure"
  /** The chosen source could not be read. */
  | "unreadable"
  | "no_source"
  | "other";

export interface CaptureMessage {
  readonly title: string;
  readonly hint: string;
}

function parts(error: unknown): { name: string; message: string } {
  if (typeof error === "object" && error !== null) {
    const record = error as { name?: unknown; message?: unknown };
    return { name: typeof record.name === "string" ? record.name : "", message: typeof record.message === "string" ? record.message : "" };
  }
  return { name: "", message: typeof error === "string" ? error : "" };
}

export function classifyCaptureError(error: unknown, secureContext = true): CaptureProblem {
  const { name, message } = parts(error);
  if (!secureContext) return "insecure";
  switch (name) {
    case "NotAllowedError":
      // Chrome says "Permission denied by system" when the operating system is the one refusing.
      if (/by system|screen recording|operating system/i.test(message)) return "system_blocked";
      return "cancelled";
    case "InvalidStateError":
      return "needs_click";
    case "NotSupportedError":
    case "TypeError":
      return "unsupported";
    case "SecurityError":
      return "insecure";
    case "NotFoundError":
      return "no_source";
    case "NotReadableError":
    case "AbortError":
    case "OverconstrainedError":
      return "unreadable";
    default:
      return "other";
  }
}

/** Plain words for a problem, or null when there is nothing to say (the person just cancelled). */
export function describeCaptureProblem(problem: CaptureProblem): CaptureMessage | null {
  switch (problem) {
    case "cancelled":
      return null;
    case "system_blocked":
      return {
        title: "Your computer is blocking screen sharing",
        hint: "On a Mac, open System Settings, then Privacy & Security, then Screen Recording, switch your browser on, and restart the browser. On Windows, check that your browser is allowed to capture the screen.",
      };
    case "needs_click":
      return { title: "Sharing has to start from a button press", hint: "Press Share screen again." };
    case "unsupported":
      return { title: "This browser cannot share its screen", hint: "Use a recent Chrome, Edge, Firefox or Safari on a computer. Phones and tablets can watch but not share." };
    case "insecure":
      return { title: "Screen sharing needs a secure page", hint: "Open SONORA at its https address." };
    case "unreadable":
      return { title: "The browser could not capture that", hint: "Close anything that might be holding it (another recording or sharing tool) and try again, or pick something else." };
    case "no_source":
      return { title: "There was nothing to share", hint: "Open the window or tab you want to share and try again." };
    default:
      return { title: "Screen sharing could not start", hint: "Try again. If it keeps happening, reload the page." };
  }
}

/** The pieces of the browser that decide whether this device can share at all. */
export interface CaptureEnvironment {
  readonly mediaDevices?: { readonly getDisplayMedia?: unknown } | null;
  readonly isSecureContext?: boolean;
}

export type CaptureSupport = { readonly supported: true } | { readonly supported: false; readonly reason: "insecure" | "no_api"; readonly message: CaptureMessage };

/** Whether this browser can share a screen, and if not, why. Phones land in "no_api": they can still watch. */
export function captureSupport(env: CaptureEnvironment): CaptureSupport {
  if (env.isSecureContext === false) return { supported: false, reason: "insecure", message: describeCaptureProblem("insecure")! };
  if (typeof env.mediaDevices?.getDisplayMedia !== "function") return { supported: false, reason: "no_api", message: describeCaptureProblem("unsupported")! };
  return { supported: true };
}
