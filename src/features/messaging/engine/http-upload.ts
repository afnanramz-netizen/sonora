/**
 * Sending a file: ask SONORA's server to approve it, send the bytes straight to
 * Storage with the short-lived ticket (so progress and cancelling work, and a big
 * file never passes through a server function), then ask the server to check it.
 *
 * Bytes go to Storage with XMLHttpRequest because only that reports upload
 * progress. If that request cannot be made at all (a network or browser quirk,
 * status 0), the same ticket is used through Supabase's own upload call, which has
 * no progress bar but works wherever Supabase's library does.
 */
import { ChatRequestError } from "@/lib/messaging/errors";
import { attachmentSchema, type ChatAttachment, type ThreadScope } from "@/lib/messaging/types";
import type { FileKind } from "@/lib/messaging/files";

import type { ChatHub } from "./hub";
import { callRoute } from "./rpc";
import type { UploadTicket, UploadTransport } from "./types";

interface PrepareResult {
  attachmentId: string;
  path: string;
  uploadUrl: string;
  fileName: string;
  mimeType: string;
  kind: FileKind;
}

export interface HttpUploadOptions {
  readonly publishableKey: string;
  readonly hub?: ChatHub;
  readonly fetcher?: typeof fetch;
  readonly createRequest?: () => XMLHttpRequest;
}

function abortError(): Error {
  const error = new Error("Upload cancelled");
  error.name = "AbortError";
  return error;
}

export class HttpUploadTransport implements UploadTransport {
  private readonly fetcher: typeof fetch;
  private readonly createRequest: () => XMLHttpRequest;

  constructor(private readonly options: HttpUploadOptions) {
    this.fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
    this.createRequest = options.createRequest ?? (() => new XMLHttpRequest());
  }

  async prepare(scope: ThreadScope, file: { name: string; size: number }): Promise<UploadTicket> {
    const data = await callRoute<PrepareResult>(this.fetcher, "/api/v1/chat/attachments", {
      method: "POST",
      body: {
        roomId: scope.kind === "room" ? scope.roomId : undefined,
        conversationId: scope.kind === "conversation" ? scope.conversationId : undefined,
        fileName: file.name,
        size: file.size,
      },
    });
    return { attachmentId: data.attachmentId, path: data.path, uploadUrl: data.uploadUrl, fileName: data.fileName, mimeType: data.mimeType, kind: data.kind };
  }

  async put(ticket: UploadTicket, file: File, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<void> {
    if (signal.aborted) throw abortError();
    try {
      await this.putWithProgress(ticket, file, onProgress, signal);
    } catch (error) {
      if (error instanceof ChatRequestError && error.status === 0 && this.options.hub && !signal.aborted) {
        await this.putWithLibrary(ticket, file);
        onProgress(1);
        return;
      }
      throw error;
    }
  }

  private putWithProgress(ticket: UploadTicket, file: File, onProgress: (fraction: number) => void, signal: AbortSignal): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const request = this.createRequest();
      const onAbort = () => request.abort();
      signal.addEventListener("abort", onAbort, { once: true });
      const done = () => signal.removeEventListener("abort", onAbort);

      request.open("PUT", ticket.uploadUrl);
      // The same headers Supabase's own upload sends.
      request.setRequestHeader("apikey", this.options.publishableKey);
      request.setRequestHeader("x-upsert", "false");
      request.setRequestHeader("cache-control", "max-age=3600");
      request.setRequestHeader("content-type", ticket.mimeType);
      request.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
      };
      request.onload = () => {
        done();
        if (request.status >= 200 && request.status < 300) {
          onProgress(1);
          resolve();
        } else {
          reject(new ChatRequestError(uploadRefusal(request.status), request.status));
        }
      };
      request.onerror = () => {
        done();
        reject(new ChatRequestError("The upload could not be sent. Check your connection and try again.", 0));
      };
      request.ontimeout = request.onerror;
      request.onabort = () => {
        done();
        reject(abortError());
      };
      request.send(new Blob([file], { type: ticket.mimeType }));
    });
  }

  private async putWithLibrary(ticket: UploadTicket, file: File): Promise<void> {
    const hub = this.options.hub!;
    const token = new URL(ticket.uploadUrl).searchParams.get("token");
    if (!token) throw new ChatRequestError("The upload could not be sent. Try again.", 500);
    const connection = await hub.acquire();
    try {
      const { error } = await connection.client.storage.from("chat-media").uploadToSignedUrl(ticket.path, token, file, { contentType: ticket.mimeType, upsert: false });
      if (error) throw new ChatRequestError("The upload could not be sent. Try again.", 500);
    } finally {
      hub.release();
    }
  }

  async complete(attachmentId: string): Promise<ChatAttachment> {
    const data = await callRoute<unknown>(this.fetcher, `/api/v1/chat/attachments/${attachmentId}`, { method: "POST" });
    const parsed = attachmentSchema.safeParse(data);
    if (!parsed.success) throw new ChatRequestError("The server sent something unexpected. Try again in a moment.", 500);
    return parsed.data;
  }

  async discard(attachmentId: string): Promise<void> {
    try {
      await callRoute(this.fetcher, `/api/v1/chat/attachments/${attachmentId}`, { method: "DELETE" });
    } catch {
      // Clean-up is best effort; an abandoned file is removed the next time this person uploads.
    }
  }
}

function uploadRefusal(status: number): string {
  if (status === 413) return "That file is too large.";
  if (status === 401 || status === 403) return "The upload was refused. Try attaching the file again.";
  if (status === 409) return "That file was already uploaded. Attach it again.";
  return "The upload could not be completed. Try again.";
}
