import type {
  EpochMs,
  ListenerContext,
  PlaybackDecision,
  PlaybackDenialReason,
  RightsStatus,
  TrackAvailability,
} from "./types";

export interface RightsContext {
  readonly listener: ListenerContext;
  /** More than one person will hear this track at the same time. */
  readonly isGroupSession: boolean;
  /** The service is run commercially (for example paid plans or ads). */
  readonly isCommercialService: boolean;
  readonly nowMs: EpochMs;
}

/**
 * Decides whether one listener may play one track right now.
 *
 * Default is "no": every right that applies must be explicitly granted, and a
 * missing or unknown answer blocks playback. Run it for every listener of a
 * group session; the track plays for a listener only if their result is allowed.
 */
export function evaluatePlaybackRights(
  availability: TrackAvailability,
  context: RightsContext,
): PlaybackDecision {
  const { terms } = availability;
  const reasons = new Set<PlaybackDenialReason>();

  const require = (
    status: RightsStatus,
    deniedReason: PlaybackDenialReason,
  ) => {
    if (status === "unknown") reasons.add("rights_unknown");
    else if (status === "denied") reasons.add(deniedReason);
  };

  require(terms.interactiveStreaming, "interactive_streaming_not_granted");
  if (context.isGroupSession) {
    require(terms.groupListening, "group_listening_not_granted");
  }
  if (context.isCommercialService) {
    require(terms.commercialUse, "commercial_use_not_granted");
  }

  checkTerritory(availability, context, reasons);

  if (terms.validFrom !== undefined && context.nowMs < terms.validFrom) {
    reasons.add("license_not_yet_valid");
  }
  if (terms.validUntil !== undefined && context.nowMs > terms.validUntil) {
    reasons.add("license_expired");
  }

  if (availability.requiresListenerAccount && !context.listener.hasProviderAccess) {
    reasons.add("listener_not_entitled");
  }

  return reasons.size === 0
    ? { allowed: true }
    : { allowed: false, reasons: [...reasons] };
}

function checkTerritory(
  availability: TrackAvailability,
  context: RightsContext,
  reasons: Set<PlaybackDenialReason>,
): void {
  const rule = availability.terms.territories;
  switch (rule.mode) {
    case "worldwide":
      return;
    case "unknown":
      reasons.add("rights_unknown");
      return;
    case "allow":
    case "deny": {
      const territory = context.listener.territory?.toUpperCase();
      if (!territory) {
        reasons.add("territory_unknown");
        return;
      }
      const listed = rule.territories.some(
        (code) => code.toUpperCase() === territory,
      );
      if (rule.mode === "allow" ? !listed : listed) {
        reasons.add("territory_not_allowed");
      }
      return;
    }
  }
}
