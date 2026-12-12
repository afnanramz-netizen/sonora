/**
 * Provider-independent music model.
 *
 * SONORA never hosts, downloads or re-streams music. A licensed provider
 * (not chosen yet) supplies the catalogue and the audio; SONORA only decides
 * whether playback is allowed and keeps listeners' playback positions in step.
 * Nothing here names a specific service, so the player can stay the same when
 * a provider is added later.
 */

/** Stable id of a provider, e.g. the value its adapter registers under. */
export type MusicProviderId = string;

/** ISO 3166-1 alpha-2 country code, upper case (e.g. "GB"). */
export type Territory = string;

/** Epoch milliseconds. */
export type EpochMs = number;

export interface TrackRef {
  readonly providerId: MusicProviderId;
  /** The provider's own id for the track. Opaque to SONORA. */
  readonly providerTrackId: string;
}

export interface ArtistCredit {
  readonly name: string;
  readonly providerArtistId?: string;
}

export interface TrackMetadata {
  readonly ref: TrackRef;
  readonly title: string;
  readonly artists: readonly ArtistCredit[];
  readonly album?: string;
  readonly durationMs: number;
  readonly explicit: boolean;
  readonly isrc?: string;
  /** Must come from the provider and be used only as its terms allow. */
  readonly artworkUrl?: string;
}

/**
 * Whether a right has been granted. "unknown" is a real answer and is treated
 * as "no": SONORA only plays what a provider has explicitly said it may.
 */
export type RightsStatus = "granted" | "denied" | "unknown";

export type TerritoryRule =
  | { readonly mode: "worldwide" }
  | { readonly mode: "allow"; readonly territories: readonly Territory[] }
  | { readonly mode: "deny"; readonly territories: readonly Territory[] }
  | { readonly mode: "unknown" };

/**
 * What the provider's agreement allows for one track. The values must come
 * from the provider and the signed agreement, never from guesses. See
 * docs/TECHNICAL_ARCHITECTURE.md ("Music architecture").
 */
export interface LicensingTerms {
  /** A listener may choose and start tracks on demand. */
  readonly interactiveStreaming: RightsStatus;
  /** Several listeners hear the same track together, kept in sync. */
  readonly groupListening: RightsStatus;
  /** SONORA, as a (possibly monetised) service, may use the track. */
  readonly commercialUse: RightsStatus;
  readonly territories: TerritoryRule;
  readonly validFrom?: EpochMs;
  readonly validUntil?: EpochMs;
}

export interface TrackAvailability {
  readonly ref: TrackRef;
  readonly terms: LicensingTerms;
  /** Each listener must have their own account or entitlement with the provider. */
  readonly requiresListenerAccount: boolean;
}

export interface ListenerContext {
  readonly listenerId: string;
  /** Where the listener is, as determined server-side. null = could not tell. */
  readonly territory: Territory | null;
  /** The listener has the account or entitlement the provider requires. */
  readonly hasProviderAccess: boolean;
}

/**
 * How audio reaches one listener's device:
 *  - provider-sdk: the provider's own player plays it (usually needs the
 *    listener's own account).
 *  - licensed-stream: the provider gives a short-lived stream address that it
 *    has licensed for this use.
 * Audio never passes through SONORA's servers or through LiveKit.
 */
export type PlaybackDelivery =
  | { readonly kind: "provider-sdk"; readonly requiresListenerAccount: boolean }
  | {
      readonly kind: "licensed-stream";
      readonly streamUrl: string;
      readonly expiresAt: EpochMs;
    };

export interface PlaybackSession {
  readonly id: string;
  readonly ref: TrackRef;
  readonly listenerId: string;
  readonly delivery: PlaybackDelivery;
  readonly issuedAt: EpochMs;
  readonly expiresAt: EpochMs;
}

export type PlaybackDenialReason =
  | "rights_unknown"
  | "interactive_streaming_not_granted"
  | "group_listening_not_granted"
  | "commercial_use_not_granted"
  | "territory_unknown"
  | "territory_not_allowed"
  | "license_not_yet_valid"
  | "license_expired"
  | "listener_not_entitled";

export type PlaybackDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reasons: readonly PlaybackDenialReason[] };
