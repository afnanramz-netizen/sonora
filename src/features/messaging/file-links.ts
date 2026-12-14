/**
 * Short-lived links to chat files. A link comes from the server only after it has
 * checked that the person may see the file, and lasts five minutes. They are kept
 * in memory (never stored) and renewed shortly before they run out; two parts of
 * the screen asking for the same file at once share one request.
 */
import { FILE_LINK_MARGIN_MS } from "@/lib/messaging/limits";
import type { FileKind } from "@/lib/messaging/files";

import { callRoute } from "./engine/rpc";

export interface FileLink {
  readonly url: string;
  readonly expiresAt: number;
  readonly fileName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly kind: FileKind;
}

export class FileLinkCache {
  private readonly links = new Map<string, FileLink>();
  private readonly inFlight = new Map<string, Promise<FileLink>>();

  constructor(
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** A link that is good for at least another half minute. */
  get(attachmentId: string): Promise<FileLink> {
    const known = this.links.get(attachmentId);
    if (known && known.expiresAt - this.now() > FILE_LINK_MARGIN_MS) return Promise.resolve(known);
    const running = this.inFlight.get(attachmentId);
    if (running) return running;
    const request = callRoute<FileLink>(this.fetcher, `/api/v1/chat/attachments/${attachmentId}`, { method: "GET" })
      .then((link) => {
        this.links.set(attachmentId, link);
        return link;
      })
      .finally(() => {
        this.inFlight.delete(attachmentId);
      });
    this.inFlight.set(attachmentId, request);
    return request;
  }

  /** Forget a link (the file was deleted, or the address stopped working). */
  forget(attachmentId: string): void {
    this.links.delete(attachmentId);
  }
}
