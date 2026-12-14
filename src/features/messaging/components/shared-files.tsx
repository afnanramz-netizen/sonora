"use client";

import { Download, File as FileIcon, FileText, Film, Image as ImageIcon, Music } from "lucide-react";
import { useEffect, useState } from "react";

import { RelativeTime } from "@/components/ui/relative-time";
import { describeChatError } from "@/lib/messaging/errors";
import { extensionOf, fileKindFor, formatFileSize, type FileKind } from "@/lib/messaging/files";
import type { SharedFile, ThreadScope } from "@/lib/messaging/types";

import { useChat, useInbox } from "../chat-provider";

const icons: Record<FileKind, typeof FileText> = { image: ImageIcon, video: Film, audio: Music, document: FileText };

/** Everything shared in this room or conversation, newest first. Opening one asks the server for a short-lived link. */
export function SharedFiles({ scope, onOpenMessage }: { scope: ThreadScope; onOpenMessage: (file: SharedFile) => void }) {
  const { controller } = useInbox();
  const { fileLinks } = useChat();
  const [state, setState] = useState<{ status: "loading" | "done" | "failed"; files: SharedFile[]; hasMore: boolean; error: string | null }>({ status: "loading", files: [], hasMore: false, error: null });
  const [opening, setOpening] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = (before: number | null) => {
    setState((current) => ({ ...current, status: "loading", error: null }));
    controller.sharedFiles(scope, before).then(
      (page) => setState((current) => ({ status: "done", files: before === null ? page.files : [...current.files, ...page.files], hasMore: page.hasMore, error: null })),
      (error: unknown) => setState((current) => ({ ...current, status: "failed", error: describeChatError(error).message })),
    );
  };

  useEffect(() => {
    let cancelled = false;
    controller.sharedFiles(scope, null).then(
      (page) => {
        if (!cancelled) setState({ status: "done", files: page.files, hasMore: page.hasMore, error: null });
      },
      (error: unknown) => {
        if (!cancelled) setState({ status: "failed", files: [], hasMore: false, error: describeChatError(error).message });
      },
    );
    return () => {
      cancelled = true;
    };
    // Loads once for this chat; "Show more" and the retry button load further pages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller, scope.kind, scope.kind === "room" ? scope.roomId : scope.conversationId]);

  const open = async (file: SharedFile) => {
    setOpening(file.id);
    setProblem(null);
    try {
      const link = await fileLinks.get(file.id);
      window.open(link.url, "_blank", "noopener,noreferrer");
    } catch (error) {
      setProblem(describeChatError(error).message);
    } finally {
      setOpening(null);
    }
  };

  const last = state.files[state.files.length - 1];

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3" aria-live="polite">
      {state.status === "loading" && state.files.length === 0 ? <p className="px-3 py-6 text-center text-sm text-ink-muted">Loading files…</p> : null}
      {state.status === "failed" ? (
        <div role="alert" className="px-3 py-6 text-center text-sm text-danger">
          {state.error}{" "}
          <button type="button" onClick={() => load(null)} className="font-semibold underline">
            Try again
          </button>
        </div>
      ) : null}
      {state.status === "done" && state.files.length === 0 ? <p className="px-3 py-6 text-center text-sm text-ink-muted">No files have been shared here yet.</p> : null}
      {problem ? (
        <p role="alert" className="px-3 pb-2 text-center text-xs text-danger">
          {problem}
        </p>
      ) : null}
      <ul className="space-y-1">
        {state.files.map((file) => {
          const kind = fileKindFor(file.mimeType, extensionOf(file.fileName));
          const Icon = kind ? icons[kind] : FileIcon;
          return (
            <li key={file.id} className="flex items-center gap-2 rounded-control px-2 py-1.5 hover:bg-ink/5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-ink/10 text-accent-text">
                <Icon className="size-4" aria-hidden="true" />
              </span>
              <button type="button" onClick={() => onOpenMessage(file)} className="min-w-0 flex-1 text-left" aria-label={`Show the message with ${file.fileName}`}>
                <span className="block truncate text-sm font-semibold text-ink">{file.fileName}</span>
                <span className="block truncate text-xs text-ink-muted">
                  {formatFileSize(file.sizeBytes)} · {file.senderName || "Someone"} · <RelativeTime iso={file.createdAt} />
                </span>
              </button>
              <button type="button" onClick={() => void open(file)} disabled={opening === file.id} aria-label={`Open ${file.fileName}`} className="inline-flex size-9 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-ink/10 hover:text-ink disabled:opacity-50">
                <Download className="size-4" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {state.hasMore && last ? (
        <div className="flex justify-center pt-3">
          <button type="button" disabled={state.status === "loading"} onClick={() => load(last.seq)} className="rounded-full border border-border bg-ink/5 px-4 py-1.5 text-xs font-semibold text-ink-muted hover:bg-ink/10 hover:text-ink disabled:opacity-60">
            {state.status === "loading" ? "Loading…" : "Show more files"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
