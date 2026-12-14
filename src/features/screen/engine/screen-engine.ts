/**
 * Screen sharing for one room, for one person: they may present, and they may
 * watch. The engine owns the captured screen, the connections and the timers; it
 * reports honest state and never claims something works that has not been shown
 * to. See docs/PHASE8_SCREEN_SHARING.md.
 *
 * As PRESENTER: the browser's own picker gives a screen (only after the person
 * pressed Share), the database says "this person is presenting", and each viewer
 * who asks to watch gets one connection that sends the picture (PresenterLink).
 * As VIEWER: after pressing Watch, one connection to the presenter (ViewerLink),
 * rebuilt with backoff if it fails.
 *
 * Neither role touches voice, music or the YouTube player.
 */
import { canAcceptViewer } from "@/lib/screen/bitrate";
import { classifyCaptureError, describeCaptureProblem } from "@/lib/screen/capture-errors";
import { CAPTURE_MAX_FRAME_RATE, CAPTURE_MAX_HEIGHT, CAPTURE_MAX_WIDTH, SCREEN_HEARTBEAT_MS, SCREEN_MAX_VIEWERS, SCREEN_RECHECK_MIN_GAP_MS, SCREEN_REFRESH_MS } from "@/lib/screen/constants";
import { describeScreenError } from "@/lib/screen/errors";
import type { IncomingScreenSignal } from "@/lib/screen/signals";
import { surfaceFromSettings } from "@/lib/screen/surface";
import { FALLBACK_STUN_URLS } from "@/lib/voice/constants";
import { reconnectDelay, type PeerStatus } from "@/lib/voice/mesh-plan";

import { PresenterLink, ViewerLink } from "./screen-link";
import type { PresenterViewerView, ScreenEngineDeps, ScreenShareRow, ScreenShareView, ScreenSnapshot } from "./types";

/** Why a share ended on this side. */
export type StopReason = "manual" | "browser" | "replaced" | "page" | "error";

/** What is asked of the browser's picker. Extra keys the browser does not know are ignored by it. */
const CAPTURE_OPTIONS = {
  video: { frameRate: { ideal: CAPTURE_MAX_FRAME_RATE, max: CAPTURE_MAX_FRAME_RATE }, width: { max: CAPTURE_MAX_WIDTH }, height: { max: CAPTURE_MAX_HEIGHT }, cursor: "always" },
  // The music is already played by each person's own player; sharing system audio would play it twice and echo.
  audio: false,
  // Sharing SONORA's own tab would show the picture inside itself.
  selfBrowserSurface: "exclude",
  surfaceSwitching: "include",
  systemAudio: "exclude",
} as unknown as DisplayMediaStreamOptions;

export class ScreenEngine {
  private snapshot: ScreenSnapshot;
  private readonly listeners = new Set<() => void>();
  private disposed = false;
  private activating: Promise<void> | null = null;
  private share: ScreenShareView | null = null;
  private refreshTimer: ReturnType<typeof setInterval> | undefined;
  private readonly unsubscribers: (() => void)[] = [];
  /** While the server has no screen sharing yet: what wakes us to look again (see watchForSetup). */
  private setupWatchers: (() => void)[] = [];
  private rechecking = false;
  private lastProbeAt = 0;

  // presenter
  private session: string | null = null;
  private stream: MediaStream | null = null;
  private track: MediaStreamTrack | null = null;
  private readonly links = new Map<string, PresenterLink>();
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  private readonly onTrackEnded = () => void this.stopSharing("browser");

  // viewer
  private wanted = false;
  private pageVisible = true;
  private viewerLink: ViewerLink | null = null;
  private viewerAttempts = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly deps: ScreenEngineDeps) {
    this.snapshot = {
      ready: false,
      notSetUp: false,
      capture: deps.capture,
      share: null,
      presenter: { phase: "idle", surface: "unknown", viewers: [] },
      viewer: { phase: "idle", wanted: false, attempts: 0, stream: null, endedUserId: null },
      problem: null,
      notice: null,
      relayAvailable: false,
    };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly getSnapshot = (): ScreenSnapshot => this.snapshot;

  private update(patch: Partial<ScreenSnapshot>): void {
    if (this.disposed) return;
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  private newId(): string {
    return (this.deps.newId ?? (() => crypto.randomUUID()))();
  }

  /* ================================================================ start up */

  /** Opens the live channels and reads who is presenting. Safe to call twice. */
  activate(): Promise<void> {
    this.activating ??= this.doActivate();
    return this.activating;
  }

  private async doActivate(): Promise<void> {
    const outcome = await this.tryConnect();
    if (this.disposed) return;
    if (outcome === "not_set_up") {
      this.update({ notSetUp: true });
      this.watchForSetup();
      return;
    }
    if (outcome === "error") return;
    await this.finishActivation();
  }

  /**
   * Opens the live channels. "not_set_up" means the database part (migration 10) is not on this
   * server. It is NOT permanent: it may be added while a page is already open, so see recheck().
   */
  private async tryConnect(): Promise<"ok" | "not_set_up" | "error"> {
    this.lastProbeAt = (this.deps.now ?? Date.now)();
    try {
      await this.deps.backend.connect({
        onSignal: (signal) => this.route(signal),
        onShareChanged: () => void this.refreshShare(),
        onReconnected: () => {
          void this.refreshShare();
          void this.beat();
        },
      });
      return "ok";
    } catch (error) {
      this.deps.backend.close(); // a half-opened connection must not be left behind
      const failure = describeScreenError(error);
      if (this.disposed) return "error";
      if (failure.kind === "not_set_up") return "not_set_up";
      this.update({ problem: { kind: failure.kind, title: failure.message, hint: null } });
      return "error";
    }
  }

  /** Everything that follows a successful connection. */
  private async finishActivation(): Promise<void> {
    await this.refreshShare();
    if (this.disposed) return;
    this.update({ ready: true });
    this.refreshTimer = setInterval(() => void this.refreshShare(), SCREEN_REFRESH_MS);
    const online = this.deps.onOnline?.(() => {
      void this.refreshShare();
      this.retryViewerNow();
    });
    if (online) this.unsubscribers.push(online);
    const hide = this.deps.onPageHide?.(() => this.onPageHide());
    if (hide) this.unsubscribers.push(hide);
  }

  /* ================================================================ the server gaining screen sharing */

  /**
   * A page opened before the database update was run is told "not available". That must not stick:
   * the update can arrive while the page is open. So, while it is missing, the page looks again
   * whenever the person comes back to it (the tab is shown, or the network returns), and on request
   * (the "Check again" button). It never looks on a timer, so a server without it is not hammered.
   */
  private watchForSetup(): void {
    this.clearSetupWatchers();
    const again = () => void this.recheck();
    const visible = this.deps.onVisible?.(again);
    if (visible) this.setupWatchers.push(visible);
    const online = this.deps.onOnline?.(again);
    if (online) this.setupWatchers.push(online);
  }

  private clearSetupWatchers(): void {
    for (const stop of this.setupWatchers.splice(0)) stop();
  }

  /**
   * Asks the server again whether screen sharing exists. Does nothing unless the last answer was "no",
   * and never more than once every few seconds. If it exists now, the engine starts as it would have.
   */
  async recheck(): Promise<void> {
    if (!this.snapshot.notSetUp || this.disposed || this.rechecking) return;
    if ((this.deps.now ?? Date.now)() - this.lastProbeAt < SCREEN_RECHECK_MIN_GAP_MS) return;
    this.rechecking = true;
    try {
      const outcome = await this.tryConnect();
      if (this.disposed) return;
      if (outcome === "ok") {
        this.clearSetupWatchers();
        this.update({ notSetUp: false });
        await this.finishActivation();
      }
      // "not_set_up" again: still waiting, say nothing. "error": the problem is already shown.
    } finally {
      this.rechecking = false;
    }
  }

  /** Reads who is presenting. A failed read changes nothing: the next one catches up. */
  private async refreshShare(): Promise<void> {
    let row: ScreenShareRow | null;
    try {
      row = await this.deps.backend.get();
    } catch {
      return;
    }
    if (this.disposed) return;
    this.applyShare(row);
  }

  private applyShare(row: ScreenShareRow | null): void {
    const previous = this.share;
    const next: ScreenShareView | null = row ? { ...row, isMe: row.userId === this.deps.userId } : null;
    if (sameShare(previous, next)) return;
    this.share = next;

    // I was presenting and the database no longer agrees: another tab took over, or a moderator ended it.
    if (this.session !== null && (next === null || next.userId !== this.deps.userId || next.sessionId !== this.session)) {
      void this.stopSharing("replaced");
    }

    // A viewer: the presenter changed or stopped.
    if (previous && !previous.isMe && this.viewerLink && (next === null || next.userId !== previous.userId || next.sessionId !== previous.sessionId)) {
      this.closeViewerLink(true);
      if (next === null && this.wanted) {
        this.wanted = false;
        this.setViewer({ phase: "ended", wanted: false, attempts: 0, stream: null, endedUserId: previous.userId });
      }
    }
    this.update({ share: next });
    this.syncViewer();
  }

  /* ================================================================ presenting */

  /**
   * Starts sharing. MUST be called straight from the click that asked for it: the
   * browser's picker only opens in answer to a click, and every `await` before it
   * would spend that click. So the picker comes first, then the database.
   */
  async startSharing(): Promise<void> {
    if (this.snapshot.presenter.phase !== "idle") return;
    const capture = this.deps.capture;
    if (!capture.supported) {
      this.update({ problem: { kind: capture.reason, title: capture.message.title, hint: capture.message.hint } });
      return;
    }
    if (this.snapshot.notSetUp) {
      this.update({ problem: { kind: "not_set_up", title: "Screen sharing is not available yet on this server.", hint: null } });
      return;
    }
    if (this.share && !this.share.isMe) {
      this.update({ problem: { kind: "someone_presenting", title: "Someone else is sharing right now.", hint: "You can share as soon as they stop." } });
      return;
    }
    this.update({ problem: null, notice: null, presenter: { ...this.snapshot.presenter, phase: "starting" } });

    let stream: MediaStream;
    try {
      stream = await this.deps.getDisplayMedia(CAPTURE_OPTIONS);
    } catch (error) {
      const message = describeCaptureProblem(classifyCaptureError(error, this.deps.secureContext ?? true));
      this.update({
        presenter: { ...this.snapshot.presenter, phase: "idle" },
        problem: message ? { kind: "capture", title: message.title, hint: message.hint } : null, // a cancelled picker says nothing
      });
      return;
    }
    const track = stream.getVideoTracks()[0];
    if (!track) {
      stopStream(stream);
      this.update({ presenter: { ...this.snapshot.presenter, phase: "idle" }, problem: { kind: "capture", title: "There was nothing to share", hint: "Open the window or tab you want to share and try again." } });
      return;
    }
    if (this.disposed) {
      stopStream(stream);
      return;
    }

    // Sharpness before smoothness: this is mostly slides, documents and code.
    try {
      track.contentHint = "detail";
    } catch {
      // not every browser has contentHint
    }
    const surface = surfaceFromSettings(track.getSettings?.());
    const session = this.newId();
    try {
      await this.activating; // the live channels must be open before the database is asked
      await this.deps.backend.start(session, surface);
    } catch (error) {
      stopStream(stream);
      const failure = describeScreenError(error);
      this.update({
        presenter: { ...this.snapshot.presenter, phase: "idle" },
        problem: { kind: failure.kind, title: failure.message, hint: null },
      });
      if (failure.kind === "someone_presenting") void this.refreshShare();
      return;
    }

    this.stream = stream;
    this.track = track;
    this.session = session;
    track.addEventListener("ended", this.onTrackEnded);
    this.heartbeatTimer = setInterval(() => void this.beat(), SCREEN_HEARTBEAT_MS);
    this.update({ presenter: { phase: "sharing", surface, viewers: [] } });
    void this.refreshShare();
  }

  /** The presenter's own Stop button. */
  async stopSharing(reason: StopReason = "manual"): Promise<void> {
    const session = this.session;
    if (session === null && this.stream === null) return;
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
    this.session = null;
    for (const link of this.links.values()) link.close("ended", true);
    this.links.clear();
    this.track?.removeEventListener("ended", this.onTrackEnded);
    if (this.stream) stopStream(this.stream);
    this.stream = null;
    this.track = null;
    const notices: Partial<Record<StopReason, string>> = {
      browser: "Screen sharing stopped.",
      replaced: "Your screen sharing was ended. A moderator ended it, or you started sharing in another tab.",
      error: "Screen sharing stopped because of a problem.",
    };
    this.update({ presenter: { phase: "idle", surface: "unknown", viewers: [] }, notice: notices[reason] ?? this.snapshot.notice });
    if (session && reason !== "replaced") {
      try {
        await this.deps.backend.stop(session);
      } catch {
        // the share is dropped by the database within 20 seconds anyway
      }
    }
    if (!this.disposed) void this.refreshShare();
  }

  /** A host or moderator ends whoever is presenting. */
  async endSharing(): Promise<void> {
    try {
      await this.deps.backend.endShare();
    } catch (error) {
      const failure = describeScreenError(error);
      // For this action the database's "not allowed" means "not a host or moderator".
      const title = failure.kind === "not_member" ? "Only the host or a moderator can end someone else's share." : failure.message;
      if (!failure.benign) this.update({ problem: { kind: failure.kind, title, hint: null } });
    }
    void this.refreshShare();
  }

  private async beat(): Promise<void> {
    const session = this.session;
    if (session === null) return;
    let alive: boolean;
    try {
      alive = await this.deps.backend.heartbeat(session);
    } catch {
      return; // offline for a moment: the next beat tries again
    }
    if (session !== this.session) return;
    if (!alive) void this.stopSharing("replaced");
  }

  private onPageHide(): void {
    if (this.session) this.deps.backend.stopOnUnload(this.session);
    // The tracks stop with the page; nothing else to do.
  }

  /* ================================================================ signals */

  private route(signal: IncomingScreenSignal): void {
    if (this.disposed) return;
    // As the presenter: only messages meant for the share that is running now.
    if (this.session !== null && signal.presenterSession === this.session) {
      void this.presenterSignal(signal);
      return;
    }
    // As a viewer: only from the presenter I am connected to, for that same share.
    const link = this.viewerLink;
    if (link && signal.from === link.presenterUserId && signal.presenterSession === link.presenterSession) {
      this.viewerSignal(link, signal);
    }
    // Anything else is for an older share or not for me: dropped.
  }

  private async presenterSignal(signal: IncomingScreenSignal): Promise<void> {
    const viewerId = signal.from;
    if (viewerId === this.deps.userId) return;
    switch (signal.kind) {
      case "watch": {
        const existing = this.links.get(viewerId);
        if (existing) {
          // The viewer is trying again: the old connection is replaced.
          existing.close("rebuild", false);
          this.links.delete(viewerId);
        } else if (!canAcceptViewer(this.links.size)) {
          void this.deps.backend.sendSignal(viewerId, { kind: "hangup", data: { link: signal.data.link, reason: "full" } }).catch(() => {});
          return;
        }
        await this.openPresenterLink(viewerId, signal.data.link);
        return;
      }
      case "unwatch":
      case "hangup": {
        const link = this.links.get(viewerId);
        if (link && link.linkId === signal.data.link) this.dropPresenterLink(viewerId, link, false);
        return;
      }
      case "answer":
      case "candidates": {
        const link = this.links.get(viewerId);
        if (link) await link.handleSignal(signal);
        return;
      }
      default:
        return; // an offer addressed to the presenter makes no sense: ignored
    }
  }

  private async openPresenterLink(viewerId: string, linkId: string): Promise<void> {
    const track = this.track;
    const stream = this.stream;
    const session = this.session;
    if (!track || !stream || session === null) return;
    const ice = await this.iceServers();
    if (this.session !== session || this.disposed) return;
    const link = new PresenterLink({
      createPeerConnection: this.deps.createPeerConnection,
      rtcConfig: { iceServers: ice },
      linkId,
      track,
      stream,
      viewerCount: () => this.links.size,
      send: (signal) => this.deps.backend.sendSignal(viewerId, signal),
      onStatus: (status) => this.onPresenterLinkStatus(viewerId, link, status),
    });
    this.links.set(viewerId, link);
    this.publishViewers();
    this.rebalance();
    await link.start();
  }

  private onPresenterLinkStatus(viewerId: string, link: PresenterLink, status: PeerStatus): void {
    if (this.links.get(viewerId) !== link) return;
    if (status === "failed") {
      // The viewer's own side fails too and asks again; this one is simply let go.
      this.dropPresenterLink(viewerId, link, true);
      return;
    }
    this.publishViewers();
  }

  private dropPresenterLink(viewerId: string, link: PresenterLink, notify: boolean): void {
    if (this.links.get(viewerId) === link) this.links.delete(viewerId);
    link.close(notify ? "failed" : "leaving", notify);
    this.publishViewers();
    this.rebalance();
  }

  private publishViewers(): void {
    const viewers: PresenterViewerView[] = [...this.links.entries()].map(([userId, link]) => ({ userId, status: link.getStatus() }));
    this.update({ presenter: { ...this.snapshot.presenter, viewers } });
  }

  /** More or fewer viewers means a lighter or sharper picture for each. */
  private rebalance(): void {
    for (const link of this.links.values()) void link.applyEncoding();
  }

  private viewerSignal(link: ViewerLink, signal: IncomingScreenSignal): void {
    if (signal.kind === "offer" || signal.kind === "candidates") {
      void link.handleSignal(signal);
      return;
    }
    if (signal.kind === "hangup" && signal.data.link === link.linkId) {
      if (signal.data.reason === "full") {
        this.closeViewerLink(false);
        this.viewerAttempts = 0;
        this.setViewer({
          phase: "failed",
          attempts: 0,
          stream: null,
          endedUserId: null,
        });
        this.update({
          problem: { kind: "full", title: `The presenter's connection is full (${SCREEN_MAX_VIEWERS} are already watching).`, hint: "Try again in a moment, or ask someone to stop watching." },
        });
        return;
      }
      if (signal.data.reason === "ended") {
        void this.refreshShare();
        return;
      }
      this.onViewerStatus(link, "failed");
    }
  }

  /* ================================================================ watching */

  /** The person pressed Watch. */
  watch(): void {
    if (this.wanted) return;
    this.wanted = true;
    this.viewerAttempts = 0;
    this.update({ problem: null });
    this.setViewer({ wanted: true, attempts: 0, endedUserId: null, phase: this.snapshot.viewer.phase === "ended" ? "idle" : this.snapshot.viewer.phase });
    this.syncViewer();
  }

  /** The person pressed Stop watching. */
  unwatch(): void {
    this.wanted = false;
    this.closeViewerLink(true);
    this.clearRetry();
    this.viewerAttempts = 0;
    this.setViewer({ phase: "idle", wanted: false, attempts: 0, stream: null, endedUserId: null });
  }

  /** Whether the room's page is showing. Watching pauses when it is not and resumes when it is. */
  setPageVisible(visible: boolean): void {
    if (this.pageVisible === visible) return;
    this.pageVisible = visible;
    if (!visible) {
      this.closeViewerLink(true);
      this.clearRetry();
      if (this.wanted) this.setViewer({ phase: "idle", stream: null });
    } else {
      this.viewerAttempts = 0;
      this.syncViewer();
    }
  }

  /** "Try again" after the picture could not be made. */
  retryWatching(): void {
    if (!this.wanted) {
      this.watch();
      return;
    }
    this.viewerAttempts = 0;
    this.closeViewerLink(true);
    this.clearRetry();
    this.update({ problem: null });
    this.syncViewer();
  }

  private retryViewerNow(): void {
    if (this.wanted && this.snapshot.viewer.phase === "reconnecting") {
      this.clearRetry();
      this.closeViewerLink(true);
      this.syncViewer();
    }
  }

  /** Makes the viewer's connection match what the person wants and what the room has. */
  private syncViewer(): void {
    const share = this.share;
    const should = this.wanted && this.pageVisible && share !== null && !share.isMe;
    if (!should) {
      if (this.viewerLink) this.closeViewerLink(true);
      return;
    }
    const link = this.viewerLink;
    if (link && link.presenterUserId === share.userId && link.presenterSession === share.sessionId) return; // already on it
    if (this.retryTimer !== undefined) return; // a retry is already scheduled
    this.closeViewerLink(true);
    void this.openViewerLink(share);
  }

  private async openViewerLink(share: ScreenShareView): Promise<void> {
    this.setViewer({ phase: this.viewerAttempts > 0 ? "reconnecting" : "connecting", wanted: true, attempts: this.viewerAttempts, stream: null, endedUserId: null });
    const ice = await this.iceServers();
    if (this.disposed || !this.wanted || !this.pageVisible || this.share?.sessionId !== share.sessionId) return;
    if (this.viewerLink) return; // another call got there first
    const link: ViewerLink = new ViewerLink({
      createPeerConnection: this.deps.createPeerConnection,
      rtcConfig: { iceServers: ice },
      presenterUserId: share.userId,
      presenterSession: share.sessionId,
      send: (signal) => this.deps.backend.sendSignal(share.userId, signal),
      onStatus: (status) => this.onViewerStatus(link, status),
      onStream: (stream) => {
        if (this.viewerLink === link) this.setViewer({ stream });
      },
    });
    this.viewerLink = link;
    try {
      await this.deps.backend.sendSignal(share.userId, { kind: "watch", data: { link: link.linkId } });
    } catch (error) {
      if (this.viewerLink !== link) return;
      const failure = describeScreenError(error);
      this.closeViewerLink(false);
      if (failure.benign) {
        void this.refreshShare();
        return;
      }
      this.scheduleViewerRetry(failure.message);
    }
  }

  private onViewerStatus(link: ViewerLink, status: PeerStatus): void {
    if (this.viewerLink !== link) return;
    if (status === "connected") {
      this.viewerAttempts = 0;
      this.setViewer({ phase: "connected", attempts: 0 });
      this.update({ problem: null });
    } else if (status === "reconnecting") {
      this.setViewer({ phase: "reconnecting" });
    } else if (status === "failed") {
      this.closeViewerLink(true);
      this.scheduleViewerRetry(null);
    }
  }

  private scheduleViewerRetry(reason: string | null): void {
    const delay = reconnectDelay(this.viewerAttempts);
    if (delay === null || !this.wanted) {
      this.setViewer({ phase: "failed", stream: null });
      this.update({ problem: { kind: "viewer", title: reason ?? "Could not connect to the shared screen.", hint: "The presenter's network or yours may be blocking it. Try again, or ask them to try sharing again." } });
      return;
    }
    this.viewerAttempts += 1;
    this.setViewer({ phase: "reconnecting", attempts: this.viewerAttempts, stream: null });
    this.clearRetry();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      this.syncViewer();
    }, delay);
  }

  /** Cancels a scheduled retry AND forgets it, so the next attempt is not mistaken for one already waiting. */
  private clearRetry(): void {
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  private closeViewerLink(notify: boolean): void {
    const link = this.viewerLink;
    this.viewerLink = null;
    if (!link) return;
    if (notify) void this.deps.backend.sendSignal(link.presenterUserId, { kind: "unwatch", data: { link: link.linkId } }).catch(() => {});
    link.close("leaving", false);
  }

  private setViewer(patch: Partial<ScreenSnapshot["viewer"]>): void {
    this.update({ viewer: { ...this.snapshot.viewer, ...patch } });
  }

  /* ================================================================ misc */

  private async iceServers(): Promise<RTCIceServer[]> {
    try {
      const result = await this.deps.getIceServers();
      this.update({ relayAvailable: result.relayAvailable });
      return result.iceServers;
    } catch {
      return [{ urls: [...FALLBACK_STUN_URLS] }];
    }
  }

  dismissProblem(): void {
    if (this.snapshot.problem) this.update({ problem: null });
  }

  dismissNotice(): void {
    if (this.snapshot.notice) this.update({ notice: null });
  }

  /** Ends everything: a share in progress is stopped, watching stops, the channels close. */
  dispose(): void {
    if (this.disposed) return;
    const session = this.session;
    clearInterval(this.refreshTimer);
    clearInterval(this.heartbeatTimer);
    this.clearRetry();
    for (const stop of this.unsubscribers.splice(0)) stop();
    this.clearSetupWatchers();
    for (const link of this.links.values()) link.close("ended", true);
    this.links.clear();
    this.closeViewerLink(true);
    this.track?.removeEventListener("ended", this.onTrackEnded);
    if (this.stream) stopStream(this.stream);
    this.stream = null;
    this.track = null;
    this.session = null;
    const backend = this.deps.backend;
    if (session) void backend.stop(session).catch(() => {}).finally(() => backend.close());
    else backend.close();
    this.disposed = true;
    this.listeners.clear();
  }
}

function stopStream(stream: MediaStream): void {
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // already stopped
    }
  }
}

function sameShare(a: ScreenShareView | null, b: ScreenShareView | null): boolean {
  if (a === null || b === null) return a === b;
  return a.userId === b.userId && a.sessionId === b.sessionId && a.surface === b.surface && a.startedAt === b.startedAt;
}

