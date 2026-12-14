/**
 * Turning what getUserMedia throws into something a person can act on. Pure, so
 * every case is tested without a browser. The browser's own error names are the
 * input; the page never shows them raw.
 */

export type MicProblem =
  /** The person (or their browser settings) said no. */
  | "denied"
  /** No microphone, or the chosen one is gone. */
  | "unavailable"
  /** Another app or tab has the microphone, or the hardware refused to start. */
  | "busy"
  /** The page is not on a secure address (https), so browsers hide the microphone. */
  | "insecure"
  /** This browser cannot do voice at all. */
  | "unsupported"
  | "error";

export function classifyMicError(error: unknown): MicProblem {
  const name = typeof error === "object" && error !== null && "name" in error ? String((error as { name: unknown }).name) : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
    case "OverconstrainedError":
    case "ConstraintNotSatisfiedError":
      return "unavailable";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "busy";
    case "InsecureContext":
      // Set by SONORA itself when the page is not on https (see the engine factory).
      return "insecure";
    case "TypeError":
      // getUserMedia called with nothing to call, or with bad constraints.
      return "unsupported";
    default:
      return "error";
  }
}

export interface MicMessage {
  readonly title: string;
  readonly hint: string;
}

export function describeMicProblem(problem: MicProblem): MicMessage {
  switch (problem) {
    case "denied":
      return {
        title: "Microphone access is blocked",
        hint: "Allow the microphone for this site in your browser's address bar or settings, then try again. You can still join to listen.",
      };
    case "unavailable":
      return {
        title: "No microphone found",
        hint: "Plug one in or pick another input. You can still join to listen.",
      };
    case "busy":
      return {
        title: "The microphone is in use",
        hint: "Another app or browser tab may be using it. Close it and try again. You can still join to listen.",
      };
    case "insecure":
      return {
        title: "Voice needs a secure connection",
        hint: "Open SONORA at its https address. Browsers hide the microphone on plain http.",
      };
    case "unsupported":
      return {
        title: "This browser cannot do voice chat",
        hint: "Try a recent Chrome, Edge, Firefox or Safari.",
      };
    default:
      return {
        title: "The microphone could not be started",
        hint: "Try again. You can still join to listen.",
      };
  }
}
