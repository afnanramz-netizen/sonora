import type { LiveStatus } from "@/features/live-rooms/hooks/live-status";
import type { RoomLiveConfig } from "@/features/live-rooms/hooks/use-room-live";
import type { ScreenController } from "@/features/screen/screen-controller";
import type { VoiceController } from "@/features/voice/voice-controller";
import type { PlayerStatus } from "@/lib/music/sources/follow";
import type { RoomCommand } from "@/lib/music/sources/playback-commands";
import { decideEnter, sessionInUse } from "@/lib/rooms/session-rules";
import type { LivePlayback, RoomSnapshot } from "@/lib/rooms/types";

/** What the room page tells the session when it opens: which room, and the picture the server drew. */
export interface RoomSessionEntry {
  readonly roomId: string;
  readonly initial: RoomSnapshot;
  readonly live: RoomLiveConfig | null;
  readonly viewerId: string;
}

/** The room as the session keeps it current (one live connection for the whole app). */
export interface RoomLiveView {
  readonly snapshot: RoomSnapshot;
  readonly status: LiveStatus;
  readonly removed: boolean;
  readonly onlineIds: ReadonlySet<string>;
  readonly refetch: () => Promise<boolean>;
  readonly applyPlayback: (playback: LivePlayback) => void;
  readonly clock: { readonly ready: boolean; readonly serverNow: () => number };
}

/** The member's YouTube player for this room, as the page shows it. */
export interface RoomVideoState {
  readonly following: boolean;
  readonly playerReady: boolean;
  readonly playerStatus: PlayerStatus;
  readonly loadError: string | null;
  readonly videoError: { readonly message: string; readonly videoId: string | null } | null;
  readonly needsPress: boolean;
  readonly notice: string | null;
  readonly busy: boolean;
  /** This browser's own volume and mute. They never change what the room plays. */
  readonly volume: number;
  readonly muted: boolean;
  /** The length of the video the player has loaded, as the player itself reports it. */
  readonly playerLength: { readonly videoId: string; readonly ms: number } | null;
  /** A video is loaded and the window should show it (even while paused). */
  readonly hasVideo: boolean;
}

export interface RoomVideoActions {
  readonly setFollowing: (next: boolean) => void;
  readonly watchOnMyOwn: (videoId: string) => void;
  readonly send: (command: RoomCommand) => Promise<void>;
  readonly setVolume: (volume: number) => void;
  readonly setMuted: (muted: boolean) => void;
  /** Stops the video and closes its window. The room carries on without this member's player. */
  readonly close: () => void;
}

export interface RoomVideoView {
  readonly state: RoomVideoState;
  readonly actions: RoomVideoActions;
}

export interface PublishedSession {
  readonly roomId: string;
  readonly view: RoomLiveView;
  /** Null for rooms without a YouTube player (Spotify rooms). */
  readonly video: RoomVideoView | null;
  readonly voice: VoiceController;
  /** Screen sharing for this room (Phase 8). */
  readonly screen: ScreenController;
}

/**
 * Something in the room page is covering the page. While it is, the room's YouTube video cannot
 * sit under it: YouTube only allows its player while it is visible and uncovered.
 * - theatre: the shared screen fills the browser window (the video floats ABOVE it).
 * - fullscreen: the browser's own full screen, which shows nothing but the shared screen (the video is paused).
 */
export interface ScreenCover {
  readonly theatre: boolean;
  readonly fullscreen: boolean;
}
export const NO_COVER: ScreenCover = { theatre: false, fullscreen: false };

/**
 * Remembers which room the person is in, for the whole signed-in area. The room
 * PAGE comes and goes as they move around; this does not. It holds no React
 * state of its own: the live connection, the YouTube player and the voice
 * controller run in the app shell (ActiveRoom) and publish what the page needs
 * here. See docs/PHASE7_VOICE_CHAT.md, "Keeping the room going".
 */
export class RoomSessionStore {
  private entry: RoomSessionEntry | null = null;
  private published: PublishedSession | null = null;
  private slot: HTMLElement | null = null;
  private cover: ScreenCover = NO_COVER;
  private notifier: ((title: string, description?: string) => void) | null = null;
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getEntry = (): RoomSessionEntry | null => this.entry;
  readonly getPublished = (): PublishedSession | null => this.published;
  readonly getSlot = (): HTMLElement | null => this.slot;
  readonly getCover = (): ScreenCover => this.cover;

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }

  /** How the store says things to the person (a toast). Set once by the provider. */
  setNotifier(notifier: ((title: string, description?: string) => void) | null): void {
    this.notifier = notifier;
  }

  /** The room page opened. Returns what happened, for tests. */
  enter(next: RoomSessionEntry): "start" | "same" | "switch" {
    const decision = decideEnter(this.entry?.roomId ?? null, next.roomId);
    if (decision === "same") {
      // Coming back to the page: the room may have moved on while it was out of sight.
      void this.published?.view.refetch();
      return decision;
    }
    if (decision === "switch") {
      const was = this.published;
      const wasInUse = was ? this.inUse() : false;
      this.entry = next;
      this.published = null;
      if (wasInUse && was) {
        this.notifier?.(`Now in ${next.initial.room.name}`, `Voice and video in ${was.view.snapshot.room.name} stopped. You can be in one room at a time.`);
      }
    } else {
      this.entry = next;
    }
    this.emit();
    return decision;
  }

  /** Leaves the room for good: voice, video and the live connection all stop. */
  end(): void {
    if (this.entry === null && this.published === null) return;
    this.entry = null;
    this.published = null;
    this.cover = NO_COVER;
    this.emit();
  }

  /** Called by the shell component whenever what it publishes changes. */
  publish(next: PublishedSession): void {
    if (this.entry?.roomId !== next.roomId) return; // a room that has since been replaced
    this.published = next;
    this.emit();
  }

  /** Called when the shell component for a room goes away. Never clears a newer room's data. */
  unpublish(roomId: string): void {
    if (this.published?.roomId !== roomId) return;
    this.published = null;
    this.cover = NO_COVER;
    this.emit();
  }

  /** The room page says its shared-screen view now covers (or no longer covers) the page. */
  setCover(patch: Partial<ScreenCover>): void {
    const next = { ...this.cover, ...patch };
    if (next.theatre === this.cover.theatre && next.fullscreen === this.cover.fullscreen) return;
    this.cover = next;
    this.emit();
  }

  /** The page registers (or, with null, removes) the empty box the video sits over. */
  readonly registerSlot = (element: HTMLElement | null): void => {
    if (this.slot === element) return;
    this.slot = element;
    this.emit();
  };

  /** Whether the person would lose something if the session ended now. */
  inUse(): boolean {
    const published = this.published;
    if (!published) return false;
    const screen = published.screen.getSnapshot().screen;
    return sessionInUse({
      voicePhase: published.voice.getSnapshot().voice.phase,
      hasVideo: published.video?.state.hasVideo ?? false,
      screenActive: screen.presenter.phase !== "idle" || screen.viewer.wanted,
    });
  }

  /**
   * Another part of the app is about to play something of its own (a song from
   * the library), and only one thing plays at a time: close the room's video.
   * Voice is not touched; it is a conversation, not a sound source.
   */
  stopVideo(reason: string): boolean {
    const video = this.published?.video;
    if (!video?.state.hasVideo) return false;
    video.actions.close();
    this.notifier?.("Room video stopped", reason);
    return true;
  }
}
