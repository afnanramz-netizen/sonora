/**
 * Plays the other people's voices. One hidden <audio> element per person, fed by
 * that person's WebRTC stream. Per-person mute and one overall volume are local
 * to this browser. If the browser refuses to start sound until the page is touched,
 * that is reported (`onBlocked`) so the panel can show an honest "Tap to hear"
 * button instead of silently playing nothing.
 */
import type { AudioOutputPort } from "./types";

export class AudioOutput implements AudioOutputPort {
  private readonly container: HTMLElement;
  private readonly elements = new Map<string, HTMLAudioElement>();
  private readonly mutedPeople = new Set<string>();
  private volume = 1;
  private blockedPeople = new Set<string>();

  constructor(private readonly onBlocked: (blocked: boolean) => void) {
    this.container = document.createElement("div");
    this.container.hidden = true;
    this.container.setAttribute("aria-hidden", "true");
    this.container.dataset.voiceAudio = "";
    document.body.appendChild(this.container);
  }

  attach(userId: string, stream: MediaStream): void {
    let element = this.elements.get(userId);
    if (!element) {
      element = document.createElement("audio");
      element.autoplay = true;
      element.setAttribute("playsinline", "");
      this.container.appendChild(element);
      this.elements.set(userId, element);
    }
    element.srcObject = stream;
    element.volume = this.volume;
    element.muted = this.mutedPeople.has(userId);
    this.play(userId, element);
  }

  detach(userId: string): void {
    const element = this.elements.get(userId);
    if (!element) return;
    element.pause();
    element.srcObject = null;
    element.remove();
    this.elements.delete(userId);
    this.blockedPeople.delete(userId);
    this.report();
  }

  setPersonMuted(userId: string, muted: boolean): void {
    if (muted) this.mutedPeople.add(userId);
    else this.mutedPeople.delete(userId);
    const element = this.elements.get(userId);
    if (element) element.muted = muted;
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume));
    for (const element of this.elements.values()) element.volume = this.volume;
  }

  /** Called from a tap: start any audio the browser held back. */
  resumeAll(): void {
    for (const [userId, element] of this.elements) this.play(userId, element);
  }

  dispose(): void {
    for (const userId of [...this.elements.keys()]) this.detach(userId);
    this.container.remove();
    this.blockedPeople.clear();
    this.report();
  }

  private play(userId: string, element: HTMLAudioElement): void {
    const started = element.play();
    if (!started) return;
    started
      .then(() => {
        this.blockedPeople.delete(userId);
        this.report();
      })
      .catch((error: unknown) => {
        // NotAllowedError: the browser wants a tap first. Anything else (a stream that
        // just closed) is not something the person can fix.
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          this.blockedPeople.add(userId);
          this.report();
        }
      });
  }

  private report(): void {
    this.onBlocked(this.blockedPeople.size > 0);
  }
}
