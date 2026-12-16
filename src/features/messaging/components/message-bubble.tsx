"use client";

import { Check, CheckCheck, Flag, Link2, Paperclip, Pencil, Pin, PinOff, Reply, RotateCcw, Trash2, X } from "lucide-react";
import { memo, useId, useRef, useState } from "react";

import { Avatar } from "@/components/ui/avatar";
import { MESSAGE_MAX_LENGTH } from "@/lib/messaging/limits";
import { hueFromId, avatarPublicUrl } from "@/lib/profiles/profile";
import { REACTION_LABEL } from "@/lib/messaging/reactions";
import { reactedByMe, timeLabel, type Delivery, type OutboxItem } from "@/lib/messaging/thread-state";
import type { ChatMessage } from "@/lib/messaging/types";
import { cn } from "@/lib/utils/cn";

import { gifImageUrl, gifPageUrl } from "@/lib/messaging/gifs";

import { AttachmentView } from "./attachment-view";
import { MessageText } from "./message-text";
import { ReactionPicker } from "./reaction-picker";
import { StickerArt } from "./sticker-art";

/** Everything a message can do. One stable object, so a long list does not redraw for nothing. */
export interface MessageActions {
  reply(message: ChatMessage): void;
  startEdit(messageId: string): void;
  saveEdit(messageId: string, text: string): Promise<{ ok: boolean; reason?: string }>;
  cancelEdit(): void;
  askDelete(message: ChatMessage): void;
  report(message: ChatMessage): void;
  react(messageId: string, emoji: string): void;
  pin(messageId: string, pinned: boolean): void;
  copyLink(message: ChatMessage): void;
  jumpTo(seq: number): void;
  retry(clientId: string): void;
  discardUnsent(clientId: string): void;
}

const tool = "inline-flex size-8 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-ink/10 hover:text-ink focus-visible:bg-ink/10 disabled:pointer-events-none disabled:opacity-40";

function ToolButton({ label, onClick, children, disabled }: { label: string; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className={tool}>
      {children}
    </button>
  );
}

/**
 * A GIF from GIPHY: a small copy shown at its own shape (so the list does not jump while it loads), a link to
 * its page on GIPHY, and the "GIF" and "via GIPHY" marks. The picture address is built here from the GIPHY id the
 * message carries; the browser is told not to send this page's address along (it names the room).
 */
export function GifView({ gif }: { gif: { id: string; width: number; height: number; title: string | null } }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <p className="rounded-control border border-border bg-ink/5 px-3 py-2 text-xs text-ink-muted">This GIF could not be loaded.</p>;
  }
  return (
    <figure className="m-0 w-[min(14rem,100%)]">
      <a href={gifPageUrl(gif.id)} target="_blank" rel="noopener noreferrer" aria-label={`Open this GIF on GIPHY${gif.title ? `: ${gif.title}` : ""}`} className="relative block overflow-hidden rounded-xl bg-ink/10">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small GIF hosted by GIPHY, which Next's image optimizer should not copy */}
        <img src={gifImageUrl(gif.id)} alt={gif.title ?? "GIF"} width={gif.width} height={gif.height} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="block h-auto w-full" style={{ aspectRatio: `${gif.width} / ${gif.height}` }} />
        <span className="absolute top-1.5 left-1.5 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white">GIF</span>
      </a>
      <figcaption className="mt-1 px-0.5 text-[10px] text-ink-faint">via GIPHY</figcaption>
    </figure>
  );
}

function EditBox({ message, actions }: { message: ChatMessage; actions: MessageActions }) {
  const [text, setText] = useState(message.body);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hintId = useId();
  const ref = useRef<HTMLTextAreaElement>(null);

  const save = async () => {
    setBusy(true);
    const outcome = await actions.saveEdit(message.id, text);
    setBusy(false);
    if (!outcome.ok) setError(outcome.reason ?? "That edit could not be saved.");
  };

  return (
    <div className="min-w-60">
      <textarea
        ref={ref}
        autoFocus
        value={text}
        maxLength={MESSAGE_MAX_LENGTH + 200}
        aria-label="Edit your message"
        aria-describedby={hintId}
        onChange={(event) => {
          setText(event.target.value);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") actions.cancelEdit();
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void save();
          }
        }}
        className="field-sizing-content block max-h-48 min-h-10 w-full resize-none rounded-control border border-border-strong bg-canvas/40 px-3 py-2 text-[15px] leading-6 text-ink outline-none focus:border-accent focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_25%,transparent)]"
      />
      <div id={hintId} className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        <span>Enter to save · Esc to cancel</span>
        <span className="ml-auto flex gap-1.5">
          <button type="button" onClick={actions.cancelEdit} className="rounded-full px-2.5 py-1 font-semibold hover:bg-ink/10">
            Cancel
          </button>
          <button type="button" onClick={() => void save()} disabled={busy} className="rounded-full bg-accent/20 px-2.5 py-1 font-semibold text-accent-text hover:bg-accent/30 disabled:opacity-50">
            {busy ? "Saving…" : "Save"}
          </button>
        </span>
      </div>
      {error ? (
        <p role="alert" className="mt-1 text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export interface MessageBubbleProps {
  message: ChatMessage;
  viewerId: string;
  viewerUsername: string;
  /** Show the author's picture and name (the first message of a run). */
  showHeader: boolean;
  /** "room": names shown for everyone else. "direct": a private conversation. */
  variant: "room" | "direct";
  /** Sent or read, for my own messages in private conversations. */
  delivery: Delivery | null;
  canPin: boolean;
  canModerate: boolean;
  /** Reacting, replying and editing are off (a closed room, or no longer friends). */
  frozen: boolean;
  editing: boolean;
  highlighted: boolean;
  supabaseUrl: string;
  actions: MessageActions;
}

export const MessageBubble = memo(function MessageBubble({ message, viewerId, viewerUsername, showHeader, variant, delivery, canPin, canModerate, frozen, editing, highlighted, supabaseUrl, actions }: MessageBubbleProps) {
  // On a touch screen there is no hover: tapping a message shows its actions, tapping again hides them.
  const [tapped, setTapped] = useState(false);
  const mine = message.sender.id === viewerId;
  const deleted = message.deletedAt !== null;
  const sticker = message.kind === "sticker" && message.sticker !== null && message.deletedAt === null;
  const gifMessage = message.kind === "gif" && message.gif !== null && message.deletedAt === null;
  const pinned = message.pinnedAt !== null;
  const name = message.sender.displayName;
  const avatar = (
    <Avatar name={name} hue={hueFromId(message.sender.id)} src={avatarPublicUrl(supabaseUrl, message.sender.avatarPath)} size="sm" />
  );

  return (
    <div
      id={`msg-${message.id}`}
      data-message-id={message.id}
      onClick={(event) => {
        // Only a tap on the message itself (not on a link, button, picture or player inside it).
        if (!(event.target as HTMLElement).closest("a, button, video, audio, textarea, input")) setTapped((value) => !value);
      }}
      className={cn("group relative flex gap-2.5 px-1 py-0.5", mine && "flex-row-reverse", highlighted && "sn-flash rounded-card")}
    >
      <div className="w-8 shrink-0 pt-0.5">{showHeader && !mine ? avatar : null}</div>

      <div className={cn("flex min-w-0 max-w-[85%] flex-col", mine ? "items-end" : "items-start")}>
        {showHeader && !mine ? (
          <p className="mb-0.5 flex items-center gap-1.5 px-1 text-xs">
            <span className="font-semibold text-ink">{name}</span>
            <span className="text-ink-faint">@{message.sender.username}</span>
          </p>
        ) : null}

        <div
          className={cn(
            "relative rounded-2xl border",
            // A sticker stands on its own, with no bubble behind it; a GIF sits in a snug bubble.
            sticker ? "border-transparent px-0.5 py-0.5" : gifMessage ? "p-1.5" : "px-3.5 py-2",
            !sticker && (mine ? "rounded-tr-md border-accent/40 bg-accent/15 text-ink" : "rounded-tl-md border-border bg-ink/[0.06] text-ink"),
            deleted && "border-dashed bg-transparent px-3.5 py-2",
          )}
        >
          {pinned && !deleted ? (
            <p className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-accent-text">
              <Pin className="size-3" aria-hidden="true" /> Pinned
            </p>
          ) : null}

          {message.replyTo && !deleted ? (
            <button
              type="button"
              onClick={() => actions.jumpTo(message.replyTo!.seq)}
              aria-label={`Go to the message from ${message.replyTo.senderName} that this replies to`}
              className="mb-1.5 block w-full rounded-lg border-l-2 border-accent/60 bg-ink/5 px-2.5 py-1 text-left hover:bg-ink/10"
            >
              <span className="block text-[11px] font-semibold text-accent-text">{message.replyTo.senderName}</span>
              <span className={cn("block truncate text-xs", message.replyTo.deleted ? "text-ink-faint italic" : "text-ink-muted")}>
                {message.replyTo.deleted ? "Original message deleted" : message.replyTo.preview || "Attachment"}
              </span>
            </button>
          ) : null}

          {deleted ? (
            <p className="flex items-center gap-1.5 text-sm text-ink-faint italic">
              <Trash2 className="size-3.5" aria-hidden="true" /> Message deleted
            </p>
          ) : editing ? (
            <EditBox message={message} actions={actions} />
          ) : (
            <>
              {sticker ? <StickerArt id={message.sticker!} size={136} /> : null}
              {gifMessage ? <GifView gif={message.gif!} /> : null}
              {message.body ? <MessageText body={message.body} mentions={message.mentions} viewerUsername={viewerUsername} /> : null}
              {message.attachments.length > 0 ? (
                <div className={cn("flex flex-col gap-2", message.body && "mt-2")}>
                  {message.attachments.map((attachment) => (
                    <AttachmentView key={attachment.id} attachment={attachment} mine={mine} />
                  ))}
                </div>
              ) : null}
            </>
          )}

          {!deleted && !editing ? (
            <p className={cn("mt-1 flex items-center gap-1.5 text-[11px] text-ink-faint", mine && "justify-end")}>
              <time dateTime={message.createdAt} title={new Date(message.createdAt).toLocaleString()}>
                {timeLabel(message.createdAt)}
              </time>
              {message.editedAt ? <span>edited</span> : null}
              {mine && variant === "direct" && delivery ? (
                <span className={cn("inline-flex items-center gap-0.5", delivery === "read" && "text-accent-text")}>
                  {delivery === "read" ? <CheckCheck className="size-3.5" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />}
                  <span className="sr-only">{delivery === "read" ? "Read" : "Sent"}</span>
                </span>
              ) : null}
            </p>
          ) : null}
        </div>

        {message.reactions.length > 0 && !deleted ? (
          <ul className={cn("mt-1 flex flex-wrap gap-1", mine && "justify-end")} aria-label="Reactions">
            {message.reactions.map((reaction) => {
              const own = reactedByMe(reaction, viewerId);
              const label = REACTION_LABEL[reaction.emoji as keyof typeof REACTION_LABEL] ?? "reaction";
              return (
                <li key={reaction.emoji}>
                  <button
                    type="button"
                    disabled={frozen}
                    aria-pressed={own}
                    aria-label={`${label}, ${reaction.userIds.length} ${reaction.userIds.length === 1 ? "person" : "people"}${own ? ", including you" : ""}. ${own ? "Remove your reaction" : "React too"}`}
                    onClick={() => actions.react(message.id, reaction.emoji)}
                    className={cn(
                      "inline-flex h-7 items-center gap-1 rounded-full border px-2 text-xs font-semibold transition-colors disabled:pointer-events-none",
                      own ? "border-accent/60 bg-accent/20 text-ink" : "border-border bg-ink/5 text-ink-muted hover:border-accent/40 hover:text-ink",
                    )}
                  >
                    <span aria-hidden="true">{reaction.emoji}</span>
                    <span>{reaction.userIds.length}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>

      {!deleted && !editing ? (
        <div className={cn(
            "glass-strong absolute -top-3 z-20 flex items-center rounded-full px-1 py-0.5 transition-opacity",
            // Hidden until: the pointer is over the message, a button inside has keyboard focus, or it was tapped.
            tapped ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0 group-focus-within:pointer-events-auto group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:pointer-events-auto [@media(hover:hover)]:group-hover:opacity-100",
            mine ? "left-1" : "right-1",
          )} role="toolbar" aria-label="Message actions">
          {!frozen ? <ReactionPicker onPick={(emoji) => actions.react(message.id, emoji)} /> : null}
          {!frozen ? (
            <ToolButton label="Reply" onClick={() => actions.reply(message)}>
              <Reply className="size-4" aria-hidden="true" />
            </ToolButton>
          ) : null}
          <ToolButton label="Copy link to this message" onClick={() => actions.copyLink(message)}>
            <Link2 className="size-4" aria-hidden="true" />
          </ToolButton>
          {mine && !frozen && message.kind === "text" ? (
            <ToolButton label="Edit message" onClick={() => actions.startEdit(message.id)}>
              <Pencil className="size-4" aria-hidden="true" />
            </ToolButton>
          ) : null}
          {canPin && variant === "room" && !frozen ? (
            <ToolButton label={pinned ? "Unpin message" : "Pin message"} onClick={() => actions.pin(message.id, !pinned)}>
              {pinned ? <PinOff className="size-4" aria-hidden="true" /> : <Pin className="size-4" aria-hidden="true" />}
            </ToolButton>
          ) : null}
          {!mine ? (
            <ToolButton label="Report message" onClick={() => actions.report(message)}>
              <Flag className="size-4" aria-hidden="true" />
            </ToolButton>
          ) : null}
          {mine || canModerate ? (
            <ToolButton label={mine ? "Delete message" : "Delete message (moderator)"} onClick={() => actions.askDelete(message)}>
              <Trash2 className="size-4" aria-hidden="true" />
            </ToolButton>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

/** A message I wrote that has not arrived yet, or did not: shown in its place so nothing is silently lost. */
export function OutboxBubble({ item, actions }: { item: OutboxItem; actions: MessageActions }) {
  const failed = item.status === "failed";
  return (
    <div className="flex flex-row-reverse gap-2.5 px-1 py-0.5" data-outbox-id={item.clientId}>
      <div className="w-8 shrink-0" />
      <div className="flex max-w-[85%] min-w-0 flex-col items-end">
        <div className={cn("rounded-2xl rounded-tr-md border px-3.5 py-2", failed ? "border-danger/50 bg-danger/10" : "border-accent/30 bg-accent/10 opacity-80")}>
          {item.replyTo ? (
            <p className="mb-1.5 truncate rounded-lg border-l-2 border-accent/60 bg-ink/5 px-2.5 py-1 text-xs text-ink-muted">
              <span className="font-semibold text-accent-text">{item.replyTo.senderName}</span> {item.replyTo.preview}
            </p>
          ) : null}
          {item.media?.kind === "sticker" ? <StickerArt id={item.media.stickerId} size={112} /> : null}
          {item.media?.kind === "gif" ? <GifView gif={item.media.gif} /> : null}
          {item.body ? <p className="text-[15px] leading-6 break-words whitespace-pre-wrap text-ink">{item.body}</p> : null}
          {item.attachments.length > 0 ? (
            <ul className="mt-1 space-y-0.5 text-xs text-ink-muted">
              {item.attachments.map((file) => (
                <li key={file.id} className="flex items-center gap-1.5">
                  <Paperclip className="size-3" aria-hidden="true" /> <span className="truncate">{file.fileName}</span>
                </li>
              ))}
            </ul>
          ) : null}
          <p className="mt-1 text-right text-[11px] text-ink-faint" role={failed ? undefined : "status"}>
            {failed ? "Not sent" : "Sending…"}
          </p>
        </div>
        {failed ? (
          <div className="mt-1 flex flex-wrap items-center justify-end gap-2 text-xs" role="alert">
            <span className="text-danger">{item.error ?? "This message was not sent."}</span>
            <button type="button" onClick={() => actions.retry(item.clientId)} className="inline-flex items-center gap-1 rounded-full bg-ink/10 px-2.5 py-1 font-semibold text-ink hover:bg-ink/20">
              <RotateCcw className="size-3" aria-hidden="true" /> Retry
            </button>
            <button type="button" onClick={() => actions.discardUnsent(item.clientId)} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold text-ink-muted hover:bg-ink/10 hover:text-ink">
              <X className="size-3" aria-hidden="true" /> Remove
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
