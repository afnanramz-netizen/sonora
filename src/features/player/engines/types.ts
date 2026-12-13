import type { LibraryProvider } from "@/lib/library/track-ref";
import type { EngineStatus, PlayerError } from "@/lib/music/player/playback";

export type { EngineStatus, PlayerError, PlayerErrorKind } from "@/lib/music/player/playback";

/**
 * One provider's way of playing a song, behind one shape, so the player never
 * has provider-specific branches except where a provider really differs.
 */
export interface EngineEvents {
  status(status: EngineStatus): void;
  progress(positionSec: number, durationSec: number): void;
  error(error: PlayerError): void;
}

export interface PlaybackEngine {
  readonly provider: LibraryProvider;
  /** Starts this song now (and plays it). Rejects with a PlayerError. */
  load(providerId: string): Promise<void>;
  play(): void;
  pause(): void;
  seek(seconds: number): void;
  /** `volume` is 0 to 1; `muted` silences it without losing the level. */
  setOutput(volume: number, muted: boolean): void;
  destroy(): void;
}
