/**
 * YouTube's official IFrame Player API, loaded straight from YouTube
 * (https://developers.google.com/youtube/iframe_api_reference). SONORA never
 * downloads, proxies or alters a video: it only asks the member's own visible
 * YouTube player to play, pause or seek, using the documented methods.
 */
import type { PlayerStatus } from "@/lib/music/sources/follow";

export interface YouTubePlayer {
  loadVideoById(options: { videoId: string; startSeconds?: number }): void;
  cueVideoById(options: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  /** 0 to 100. */
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  destroy(): void;
}

export interface YouTubePlayerOptions {
  width?: string | number;
  height?: string | number;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: () => void;
    onStateChange?: (event: { data: number }) => void;
    onError?: (event: { data: number }) => void;
    onAutoplayBlocked?: () => void;
  };
}

export interface YouTubeNamespace {
  Player: new (element: HTMLElement, options: YouTubePlayerOptions) => YouTubePlayer;
}

declare global {
  interface Window {
    YT?: YouTubeNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let loading: Promise<YouTubeNamespace> | null = null;

/** Loads the API once per page. Rejects after 15 s (an ad blocker or no network can stop it). */
export function loadYouTubeApi(): Promise<YouTubeNamespace> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (loading) return loading;

  loading = new Promise<YouTubeNamespace>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      loading = null;
      reject(new Error("YouTube's player did not load."));
    }, 15_000);

    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      window.clearTimeout(timeout);
      if (window.YT?.Player) resolve(window.YT);
      else {
        loading = null;
        reject(new Error("YouTube's player did not load."));
      }
    };

    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = () => {
      window.clearTimeout(timeout);
      loading = null;
      reject(new Error("YouTube's player could not be reached."));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** YouTube's player state numbers, as the shape src/lib/music/sources/follow.ts uses. */
export function playerStatusFromCode(code: number): PlayerStatus {
  switch (code) {
    case 1:
      return "playing";
    case 3:
      return "buffering";
    case 0:
      return "ended";
    case -1:
      return "unstarted";
    default:
      return "paused"; // 2 = paused, 5 = cued
  }
}

/** What an error code from the player means, in words a member can act on. */
export function youtubeErrorMessage(code: number): string {
  switch (code) {
    case 2:
      return "YouTube did not accept this video link.";
    case 5:
      return "YouTube's player ran into a problem with this video.";
    case 100:
      return "This video was removed or is private.";
    case 101:
    case 150:
      return "The owner of this video does not allow it to be played outside YouTube.";
    case 153:
      return "YouTube could not tell which site is playing the video. Reload the page and try again.";
    default:
      return "This video could not be played.";
  }
}
