"use client";

import { AlertCircle, FileText, Loader2, Paperclip, RotateCcw, SendHorizontal, Smile, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react";

import { Avatar } from "@/components/ui/avatar";
import type { DraftFile } from "@/features/messaging/engine/types";
import type { ThreadController, ThreadSnapshot } from "@/features/messaging/engine/thread-controller";
import { insertAtCaret } from "@/lib/messaging/emoji-data";
import { FILE_ACCEPT, formatFileSize } from "@/lib/messaging/files";
import type { GifRef } from "@/lib/messaging/gifs";
import { MESSAGE_MAX_LENGTH } from "@/lib/messaging/limits";
import { activeMentionQuery, insertMention } from "@/lib/messaging/text";
import { messageSummary } from "@/lib/messaging/thread-state";
import { avatarPublicUrl, hueFromId } from "@/lib/profiles/profile";
import { cn } from "@/lib/utils/cn";

import { ComposerPicker } from "./composer-picker";

export interface MentionCandidate {
  readonly id: string;
  readonly username: string;
  readonly displayName: string;
  readonly avatarPath?: string | null;
  readonly avatarUrl?: string | null;
}

function DraftChip({ draft, onRemove, onRetry }: { draft: DraftFile; onRemove: () => void; onRetry: () => void }) {
  const working = draft.status === "preparing" || draft.status === "uploading" || draft.status === "verifying";
  const percent = Math.round(draft.progress * 100);
  return (
    <li className={cn("relative flex w-52 items-center gap-2 overflow-hidden rounded-control border px-2 py-1.5 text-xs", draft.status === "failed" ? "border-danger/50 bg-danger/10" : "border-border bg-ink/5")}>
      {draft.previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- a local preview of a file the person just chose
        <img src={draft.previewUrl} alt="" className="size-9 shrink-0 rounded-md object-cover" />
      ) : (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-ink/10 text-accent-text">
          <FileText className="size-4" aria-hidden="true" />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-ink">{draft.name}</span>
        <span className={cn("block truncate", draft.status === "failed" ? "text-danger" : "text-ink-muted")}>
          {draft.status === "failed"
            ? draft.error
            : draft.status === "ready"
              ? `Ready · ${formatFileSize(draft.size)}`
              : draft.status === "verifying"
                ? "Checking…"
                : draft.status === "preparing"
                  ? "Starting…"
                  : `Uploading ${percent}%`}
        </span>
      </span>
      {draft.status === "failed" ? (
        <button type="button" onClick={onRetry} aria-label={`Try ${draft.name} again`} className="inline-flex size-7 items-center justify-center rounded-full text-ink-muted hover:bg-ink/10 hover:text-ink">
          <RotateCcw className="size-3.5" aria-hidden="true" />
        </button>
      ) : null}
      <button type="button" onClick={onRemove} aria-label={working ? `Cancel the upload of ${draft.name}` : `Remove ${draft.name}`} className="inline-flex size-7 items-center justify-center rounded-full text-ink-muted hover:bg-ink/10 hover:text-ink">
        <X className="size-3.5" aria-hidden="true" />
      </button>
      {working ? (
        <span className="absolute inset-x-0 bottom-0 h-0.5 bg-ink/10" role="progressbar" aria-label={`Uploading ${draft.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span className="block h-full bg-accent transition-[width] duration-200" style={{ width: `${draft.status === "uploading" ? percent : 100}%` }} />
        </span>
      ) : null}
    </li>
  );
}

/**
 * The box a message is written in: text (Enter sends, Shift+Enter adds a line), files
 * (the paperclip, drag and drop, or paste), @mention suggestions, the reply being
 * answered, and files on their way. It never decides what is allowed: it shows what
 * the controller (and behind it the server) says.
 */
export function Composer({
  controller,
  snapshot,
  candidates,
  disabledReason,
  supabaseUrl,
  placeholder = "Write a message",
}: {
  controller: ThreadController;
  snapshot: ThreadSnapshot;
  /** People who can be @mentioned (room chats). */
  candidates: readonly MentionCandidate[];
  /** When set, the box is replaced by this explanation (a closed room, or no longer friends). */
  disabledReason: string | null;
  supabaseUrl: string;
  placeholder?: string;
}) {
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const pickerButtonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const hintId = useId();

  // The picker closes when you press outside the box that holds it.
  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setPickerOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [pickerOpen]);

  const busyFiles = snapshot.drafts.some((draft) => draft.status === "preparing" || draft.status === "uploading" || draft.status === "verifying");
  const anyFile = snapshot.drafts.length > 0;
  const canSend = (text.trim() !== "" || snapshot.drafts.some((draft) => draft.status === "ready")) && !busyFiles && snapshot.status === "ready";
  const suggestions = mention
    ? candidates
        .filter((person) => person.username.startsWith(mention.query) || person.displayName.toLowerCase().startsWith(mention.query))
        .slice(0, 5)
    : [];

  if (disabledReason) {
    return (
      <p className="rounded-control border border-border bg-ink/5 px-4 py-3 text-center text-sm text-ink-muted" role="status">
        {disabledReason}
      </p>
    );
  }

  const send = () => {
    const outcome = controller.send(text);
    if (outcome.ok) {
      setText("");
      setProblem(null);
      setMention(null);
    } else {
      setProblem(outcome.reason ?? "That message could not be sent.");
    }
  };

  const updateMention = (value: string, caret: number) => {
    const found = candidates.length > 0 ? activeMentionQuery(value, caret) : null;
    setMention(found);
    setMentionIndex(0);
  };

  const choose = (person: MentionCandidate) => {
    const field = fieldRef.current;
    if (!mention || !field) return;
    const next = insertMention(text, field.selectionStart, mention.start, person.username);
    setText(next.text);
    setMention(null);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(next.caret, next.caret);
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (suggestions.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setMentionIndex((index) => (index + (event.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        choose(suggestions[mentionIndex] ?? suggestions[0]!);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setMention(null);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (canSend) send();
      else if (busyFiles) setProblem("Wait for the files to finish uploading.");
    }
  };

  const takeFiles = (files: FileList | File[] | null) => {
    const list = files ? Array.from(files) : [];
    if (list.length > 0) {
      setProblem(null);
      controller.addFiles(list);
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    takeFiles(event.dataTransfer.files);
  };
  const onPaste = (event: ClipboardEvent) => {
    if (event.clipboardData.files.length > 0) {
      event.preventDefault();
      takeFiles(event.clipboardData.files);
    }
  };

  // An emoji goes into the text where the caret is (the picker stays open for more).
  const addEmoji = (emoji: string) => {
    const field = fieldRef.current;
    const start = field?.selectionStart ?? text.length;
    const end = field?.selectionEnd ?? start;
    const next = insertAtCaret(text, start, end, emoji);
    setText(next.text);
    setProblem(null);
    controller.noteTyping(true);
    requestAnimationFrame(() => field?.setSelectionRange(next.caret, next.caret));
  };
  // A sticker or a GIF is a message of its own: it goes at once, and the box (and anything typed in it) stays as it was.
  const closePicker = () => {
    setPickerOpen(false);
    fieldRef.current?.focus();
  };
  const sendSticker = (stickerId: string) => {
    controller.sendMedia({ kind: "sticker", stickerId });
    closePicker();
  };
  const sendGif = (gif: GifRef) => {
    controller.sendMedia({ kind: "gif", gif: { id: gif.id, width: gif.width, height: gif.height, title: gif.title } });
    closePicker();
  };

  const used = text.length;
  const replyTo = snapshot.replyTo;

  return (
    <div
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
      ref={rootRef}
      className={cn("relative rounded-card border bg-ink/[0.04] p-2 transition-colors", dragging ? "border-accent bg-accent/10" : "border-control-edge")}
    >
      {pickerOpen ? <ComposerPicker onEmoji={addEmoji} onSticker={sendSticker} onGif={sendGif} onClose={() => { setPickerOpen(false); pickerButtonRef.current?.focus(); }} mediaDisabled={snapshot.status !== "ready"} /> : null}
      {dragging ? <p className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-card bg-canvas/70 text-sm font-semibold text-ink">Drop files to attach them</p> : null}

      {replyTo ? (
        <div className="mb-2 flex items-start gap-2 rounded-control border-l-2 border-accent/60 bg-ink/5 px-3 py-1.5 text-xs">
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-accent-text">Replying to {replyTo.sender.displayName}</span>
            <span className="block truncate text-ink-muted">{messageSummary(replyTo)}</span>
          </span>
          <button type="button" onClick={() => controller.setReplyTo(null)} aria-label="Cancel reply" className="inline-flex size-6 items-center justify-center rounded-full text-ink-muted hover:bg-ink/10 hover:text-ink">
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {anyFile ? (
        <ul className="mb-2 flex flex-wrap gap-2" aria-label="Files to send">
          {snapshot.drafts.map((draft) => (
            <DraftChip key={draft.id} draft={draft} onRemove={() => controller.removeDraft(draft.id)} onRetry={() => controller.retryDraft(draft.id)} />
          ))}
        </ul>
      ) : null}

      <div className="relative flex items-end gap-1.5">
        <input ref={fileRef} type="file" multiple accept={FILE_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => {
          takeFiles(event.target.files);
          event.target.value = "";
        }} />
        <button type="button" onClick={() => fileRef.current?.click()} aria-label="Attach files" title="Attach files" className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-ink/10 hover:text-ink">
          <Paperclip className="size-5" aria-hidden="true" />
        </button>

        <button ref={pickerButtonRef} type="button" onClick={() => setPickerOpen((open) => !open)} aria-label="Emoji, stickers and GIFs" aria-expanded={pickerOpen} title="Emoji, stickers and GIFs" className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-ink/10 hover:text-ink", pickerOpen ? "bg-accent/20 text-accent-text" : "text-ink-muted")}>
          <Smile className="size-5" aria-hidden="true" />
        </button>

        <div className="relative min-w-0 flex-1">
          {suggestions.length > 0 ? (
            <ul id={listId} role="listbox" aria-label="People to mention" className="glass-strong absolute bottom-full left-0 z-30 mb-2 w-64 max-w-full animate-rise overflow-hidden rounded-card p-1">
              {suggestions.map((person, index) => (
                <li key={person.id} role="presentation">
                  <button
                    type="button"
                    role="option"
                    aria-selected={index === mentionIndex}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(person)}
                    className={cn("flex w-full items-center gap-2 rounded-control px-2 py-1.5 text-left", index === mentionIndex ? "bg-accent/20" : "hover:bg-ink/10")}
                  >
                    <Avatar name={person.displayName} hue={hueFromId(person.id)} src={person.avatarUrl ?? avatarPublicUrl(supabaseUrl, person.avatarPath ?? null)} size="xs" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-ink">{person.displayName}</span>
                      <span className="block truncate text-xs text-ink-muted">@{person.username}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <textarea
            ref={fieldRef}
            value={text}
            rows={1}
            placeholder={placeholder}
            aria-label="Message"
            aria-describedby={problem ? hintId : undefined}
            aria-autocomplete={candidates.length > 0 ? "list" : undefined}
            aria-controls={suggestions.length > 0 ? listId : undefined}
            onChange={(event) => {
              setText(event.target.value);
              setProblem(null);
              updateMention(event.target.value, event.target.selectionStart);
              controller.noteTyping(event.target.value.trim() !== "");
            }}
            onKeyDown={onKeyDown}
            onKeyUp={(event) => {
              if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) updateMention(text, event.currentTarget.selectionStart);
            }}
            onClick={(event) => updateMention(text, event.currentTarget.selectionStart)}
            onPaste={onPaste}
            onBlur={() => setMention(null)}
            className="field-sizing-content block max-h-40 min-h-10 w-full resize-none bg-transparent px-2 py-2 text-[15px] leading-6 text-ink outline-none placeholder:text-ink-faint"
          />
        </div>

        <button
          type="button"
          onClick={send}
          disabled={!canSend}
          aria-label={busyFiles ? "Send (waiting for files to upload)" : "Send message"}
          title="Send (Enter)"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-[image:var(--btn-bg)] text-[color:var(--btn-ink)] shadow-[var(--btn-shadow)] transition-[opacity,transform] hover:bg-[image:var(--btn-bg-hover)] active:scale-95 disabled:pointer-events-none disabled:opacity-40"
        >
          {busyFiles ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <SendHorizontal className="size-5" aria-hidden="true" />}
        </button>
      </div>

      <div className="mt-1 flex min-h-5 items-center gap-2 px-2 text-xs">
        {problem ? (
          <p id={hintId} role="alert" className="flex items-center gap-1 font-medium text-danger">
            <AlertCircle className="size-3.5" aria-hidden="true" /> {problem}
          </p>
        ) : (
          <p className="text-ink-faint">Enter to send · Shift+Enter for a new line</p>
        )}
        {used > MESSAGE_MAX_LENGTH - 500 ? (
          <span className={cn("ml-auto tabular-nums", used > MESSAGE_MAX_LENGTH ? "font-semibold text-danger" : "text-ink-muted")} aria-live="polite">
            {used.toLocaleString()} / {MESSAGE_MAX_LENGTH.toLocaleString()}
          </span>
        ) : null}
      </div>
    </div>
  );
}
