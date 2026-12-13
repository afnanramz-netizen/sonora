/**
 * The three places a room's music can come from, and what each one can honestly do.
 *
 * Every room has exactly ONE source, chosen when the room is created and never
 * changed afterwards. The interface only offers what these records say is true,
 * so a source can never be shown with a feature its provider does not allow.
 *
 * Reasons behind each record are in docs/MUSIC_SOURCES.md (what Spotify and
 * YouTube officially permit, checked 2026-12-13).
 */

export const MUSIC_SOURCE_IDS = ["sonora", "spotify", "youtube"] as const;
export type MusicSourceId = (typeof MUSIC_SOURCE_IDS)[number];

export function isMusicSourceId(value: unknown): value is MusicSourceId {
  return typeof value === "string" && (MUSIC_SOURCE_IDS as readonly string[]).includes(value);
}

/**
 * How a room behaves:
 *  - synchronized: one shared state kept by the server; every device plays its
 *    own licensed copy and stays in step (SONORA Music only).
 *  - coordinated: each member's own, visible YouTube player can be steered from
 *    the shared state, but only if that member chooses to follow.
 *  - individual: each member plays on their own account. Nothing is synchronized.
 */
export type PlaybackMode = "synchronized" | "coordinated" | "individual";

export type SourceAvailability = "available" | "coming_soon";

export interface SourceCapabilities {
  readonly id: MusicSourceId;
  readonly label: string;
  readonly availability: SourceAvailability;
  readonly playbackMode: PlaybackMode;
  /** Short chip text shown next to the source name. */
  readonly modeLabel: string;
  /** A room keeps a shared play / pause / position state for this source. */
  readonly sharedPlaybackState: boolean;
  /** Each member needs their own Spotify Premium account. */
  readonly needsSpotifyAccount: boolean;
  /** The provider's own player must stay visible while it plays. */
  readonly requiresVisiblePlayer: boolean;
  readonly roomVisibility: "any" | "private_only";
  /**
   * What a queue row may keep. Spotify's terms forbid keeping copies of its
   * content, so a Spotify row holds only the track id. YouTube rows may also
   * hold a short title that a member typed themselves.
   */
  readonly queueKeeps: "item_id_only" | "item_id_and_label";
  /** One plain sentence everyone in the room can read. */
  readonly summary: string;
  /** What this source cannot do, in plain words, shown to the host and members. */
  readonly limitations: readonly string[];
  /** Label of the link that opens the item at the provider, when there is one. */
  readonly externalLinkLabel: string | null;
}

const CAPABILITIES: Readonly<Record<MusicSourceId, SourceCapabilities>> = {
  sonora: {
    id: "sonora",
    label: "SONORA Music",
    availability: "coming_soon",
    playbackMode: "synchronized",
    modeLabel: "Synced",
    sharedPlaybackState: true,
    needsSpotifyAccount: false,
    requiresVisiblePlayer: false,
    roomVisibility: "any",
    queueKeeps: "item_id_only",
    summary: "SONORA's own library, played together and kept in sync.",
    limitations: [
      "Coming soon. SONORA has no licensed music yet, so this source cannot play anything.",
    ],
    externalLinkLabel: null,
  },
  spotify: {
    id: "spotify",
    label: "Spotify",
    availability: "available",
    playbackMode: "individual",
    modeLabel: "Listen separately",
    sharedPlaybackState: false,
    needsSpotifyAccount: true,
    requiresVisiblePlayer: false,
    roomVisibility: "any",
    queueKeeps: "item_id_only",
    summary:
      "Everyone listens on their own Spotify account. SONORA shares the queue, not the sound.",
    limitations: [
      "Each member needs Spotify Premium and connects their own account.",
      "Nothing is synchronized. Spotify does not allow SONORA to send one stream to several listeners.",
      "While SONORA is in Spotify's personal tier, only people the app owner has added can connect.",
    ],
    externalLinkLabel: "Open in Spotify",
  },
  youtube: {
    id: "youtube",
    label: "YouTube",
    availability: "available",
    playbackMode: "coordinated",
    modeLabel: "Follow the host",
    sharedPlaybackState: true,
    needsSpotifyAccount: false,
    requiresVisiblePlayer: true,
    roomVisibility: "private_only",
    queueKeeps: "item_id_and_label",
    summary:
      "Everyone watches in their own YouTube player. Members can choose to follow the host's play, pause and seek.",
    limitations: [
      "Available in private rooms only.",
      "Following the host is optional and each member turns it on themselves.",
      "The YouTube player must stay visible. It pauses if the page is hidden.",
      "YouTube's controls and ads are not changed. Some videos cannot be embedded.",
    ],
    externalLinkLabel: "Watch on YouTube",
  },
};

export function getSourceCapabilities(id: MusicSourceId): SourceCapabilities {
  return CAPABILITIES[id];
}

export function listSourceCapabilities(): readonly SourceCapabilities[] {
  return MUSIC_SOURCE_IDS.map((id) => CAPABILITIES[id]);
}

export type RoomSourceCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

/** Whether a room with this source and visibility may be created. */
export function checkRoomSource(id: MusicSourceId, isPrivate: boolean): RoomSourceCheck {
  const source = CAPABILITIES[id];
  if (source.availability === "coming_soon") {
    return { ok: false, message: `${source.label} is coming soon. Choose another source for now.` };
  }
  if (source.roomVisibility === "private_only" && !isPrivate) {
    return {
      ok: false,
      message: `${source.label} rooms must be private. Turn on "Private room" or choose another source.`,
    };
  }
  return { ok: true };
}
