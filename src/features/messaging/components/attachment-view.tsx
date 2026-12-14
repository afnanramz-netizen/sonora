"use client";

import { Download, FileText, ImageOff, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { extensionOf, fileKindFor, formatFileSize, type FileKind } from "@/lib/messaging/files";
import type { ChatAttachment } from "@/lib/messaging/types";
import { cn } from "@/lib/utils/cn";

import { useChat } from "../chat-provider";
import type { FileLink } from "../file-links";

type LinkState = { status: "idle" | "loading" } | { status: "ready"; link: FileLink } | { status: "failed"; message: string };

/**
 * Gets a short-lived link for a file, but only once the file is on screen (a chat
 * with fifty pictures does not ask for fifty links at once). `retry` fetches a
 * fresh one, e.g. after the old one expired.
 */
function useFileLink(attachmentId: string) {
  const { fileLinks } = useChat();
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [state, setState] = useState<LinkState>({ status: "idle" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const element = ref.current;
    if (!element || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      // No way to tell what is on screen: load it.
      const timer = setTimeout(() => setSeen(true), 0);
      return () => clearTimeout(timer);
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen]);

  useEffect(() => {
    if (!seen) return;
    let cancelled = false;
    void fileLinks.get(attachmentId).then(
      (link) => {
        if (!cancelled) setState({ status: "ready", link });
      },
      (error: unknown) => {
        if (!cancelled) setState({ status: "failed", message: error instanceof Error ? error.message : "The file could not be opened." });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [seen, attempt, attachmentId, fileLinks]);

  const retry = () => {
    fileLinks.forget(attachmentId);
    setState({ status: "loading" });
    setAttempt((value) => value + 1);
  };
  return { ref, state, retry };
}

/** One file in a message: pictures, video and audio play in place; other files download. */
export function AttachmentView({ attachment, mine }: { attachment: ChatAttachment; mine: boolean }) {
  const kind: FileKind | null = fileKindFor(attachment.mimeType, extensionOf(attachment.fileName));
  const { ref, state, retry } = useFileLink(attachment.id);
  const size = formatFileSize(attachment.sizeBytes);

  if (state.status === "failed") {
    return (
      <div ref={ref} className="flex items-center gap-3 rounded-control border border-border bg-ink/5 px-3 py-2 text-sm text-ink-muted">
        <ImageOff className="size-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{attachment.fileName} is not available</span>
        <button type="button" onClick={retry} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold text-accent-text hover:bg-ink/10">
          <RotateCcw className="size-3" aria-hidden="true" /> Retry
        </button>
      </div>
    );
  }

  const link = state.status === "ready" ? state.link : null;

  if (kind === "image") {
    return (
      <div ref={ref} className={cn("overflow-hidden rounded-control border border-border bg-ink/5", !link && "h-40 w-56 animate-pulse")}>
        {link ? (
          <a href={link.url} target="_blank" rel="noopener noreferrer" className="block" aria-label={`Open ${attachment.fileName}`}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed address, not something Next's image optimizer should fetch */}
            <img src={link.url} alt={attachment.fileName} loading="lazy" onError={retry} className="max-h-72 w-auto max-w-full object-cover" />
          </a>
        ) : null}
      </div>
    );
  }
  if (kind === "video") {
    return (
      <div ref={ref} className={cn("overflow-hidden rounded-control border border-border bg-black/40", !link && "h-40 w-56 animate-pulse")}>
        {link ? <video src={link.url} controls preload="metadata" onError={retry} className="max-h-72 w-full" aria-label={attachment.fileName} /> : null}
      </div>
    );
  }
  if (kind === "audio") {
    return (
      <div ref={ref} className="min-w-56 rounded-control border border-border bg-ink/5 p-2">
        <p className="mb-1 truncate px-1 text-xs font-medium text-ink-muted">
          {attachment.fileName} · {size}
        </p>
        {link ? <audio src={link.url} controls preload="none" onError={retry} className="w-full" aria-label={attachment.fileName} /> : <div className="h-10 animate-pulse rounded-full bg-ink/10" />}
      </div>
    );
  }
  return (
    <div ref={ref} className={cn("flex min-w-56 items-center gap-3 rounded-control border px-3 py-2.5", mine ? "border-accent/40 bg-accent/10" : "border-border bg-ink/5")}>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-ink/10 text-accent-text">
        <FileText className="size-5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-ink">{attachment.fileName}</span>
        <span className="block text-xs text-ink-muted">{size}</span>
      </span>
      {link ? (
        <a href={link.url} download={attachment.fileName} className="inline-flex size-9 items-center justify-center rounded-full text-ink-muted hover:bg-ink/10 hover:text-ink" aria-label={`Download ${attachment.fileName}`}>
          <Download className="size-4" aria-hidden="true" />
        </a>
      ) : (
        <span className="size-9 animate-pulse rounded-full bg-ink/10" aria-hidden="true" />
      )}
    </div>
  );
}
