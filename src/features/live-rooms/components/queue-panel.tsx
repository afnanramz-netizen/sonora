"use client";

import { ListPlus, Trash2 } from "lucide-react";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { GlassCard } from "@/components/ui/glass-card";
import { IconButton } from "@/components/ui/icon-button";
import { addQueueItemAction, removeQueueItemAction } from "@/features/live-rooms/actions";
import { getSourceCapabilities, type MusicSourceId } from "@/lib/music/sources/capabilities";
import { cn } from "@/lib/utils/cn";
import type { LiveQueueItem } from "@/lib/rooms/types";

/**
 * The room's shared queue. It lists what members have added; what each row shows
 * and offers (a YouTube title, a Spotify cover, a "Play for everyone" button) is
 * decided by the source's own panel and passed in, so this part is the same for
 * every source.
 */
export function QueuePanel({
  roomId,
  source,
  items,
  viewerId,
  canManage,
  currentItemId,
  renderItem,
  onChanged,
}: {
  roomId: string;
  source: MusicSourceId;
  items: readonly LiveQueueItem[];
  viewerId: string;
  /** Host and co-hosts can remove anyone's items. */
  canManage: boolean;
  /** The queue row the room is on, if the source keeps a shared position. */
  currentItemId: string | null;
  renderItem: (item: LiveQueueItem, index: number) => ReactNode;
  onChanged: () => void;
}) {
  const capabilities = getSourceCapabilities(source);
  const [input, setInput] = useState("");
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [removing, setRemoving] = useState<string | null>(null);

  const askLabel = capabilities.queueKeeps === "item_id_and_label";
  const placeholder =
    source === "spotify" ? "Paste a Spotify track link" : source === "youtube" ? "Paste a YouTube link" : "Not available yet";

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await addQueueItemAction({ roomId, input, label: askLabel ? label : null });
      if (!result.ok) {
        setError(result.error.fieldErrors?.input?.[0] ?? result.error.message);
        return;
      }
      setInput("");
      setLabel("");
      onChanged();
    });
  }

  async function remove(itemId: string) {
    setError(null);
    setRemoving(itemId);
    const result = await removeQueueItemAction({ roomId, itemId });
    setRemoving(null);
    if (!result.ok) setError(result.error.message);
    onChanged();
  }

  return (
    <GlassCard as="section" aria-labelledby="queue-heading" padded>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="queue-heading" className="font-display text-2xl text-ink">
          Queue <span className="text-base text-ink-muted">({items.length})</span>
        </h2>
        <p className="text-xs text-ink-muted">Shared by everyone in the room</p>
      </div>

      {capabilities.availability === "available" ? (
        <form onSubmit={add} className="mt-4 space-y-3" noValidate>
          <div className="flex flex-col gap-3 sm:flex-row">
            <label className="sr-only" htmlFor="queue-input">
              {placeholder}
            </label>
            <input
              id="queue-input"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={placeholder}
              maxLength={300}
              autoComplete="off"
              spellCheck={false}
              className="glass h-11 min-w-0 flex-1 rounded-control px-4 text-sm text-ink outline-none placeholder:text-ink-faint focus-visible:border-accent"
            />
            {askLabel ? (
              <>
                <label className="sr-only" htmlFor="queue-label">
                  Title (optional)
                </label>
                <input
                  id="queue-label"
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  placeholder="Title (optional)"
                  maxLength={80}
                  autoComplete="off"
                  className="glass h-11 min-w-0 rounded-control px-4 text-sm text-ink outline-none placeholder:text-ink-faint focus-visible:border-accent sm:w-52"
                />
              </>
            ) : null}
            <Button type="submit" size="md" disabled={pending || input.trim() === ""}>
              <ListPlus className="size-4" aria-hidden="true" /> {pending ? "Adding…" : "Add"}
            </Button>
          </div>
          {source === "youtube" ? (
            <p className="text-xs leading-5 text-ink-muted">
              SONORA does not look videos up on YouTube, so type a title if you want one shown. Without it the queue shows
              the video link.
            </p>
          ) : null}
        </form>
      ) : null}

      {error ? <FormAlert tone="danger" className="mt-4">{error}</FormAlert> : null}

      {items.length === 0 ? (
        <p className="mt-5 rounded-control border border-dashed border-border-strong p-5 text-center text-sm text-ink-muted">
          {capabilities.availability === "available" ? "Nothing queued yet. Add the first one." : "The queue opens when this source does."}
        </p>
      ) : (
        <ol className="mt-5 space-y-2.5">
          {items.map((item, index) => {
            const canRemove = canManage || item.addedBy === viewerId;
            return (
              <li
                key={item.id}
                aria-current={item.id === currentItemId ? "true" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-control border p-3",
                  item.id === currentItemId ? "border-accent/60 bg-accent/10" : "border-border bg-ink/[0.03]",
                )}
              >
                <span className="w-5 shrink-0 text-center text-xs font-semibold text-ink-faint tabular-nums">{index + 1}</span>
                <div className="min-w-0 flex-1">{renderItem(item, index)}</div>
                {canRemove ? (
                  <IconButton
                    label="Remove from queue"
                    size="sm"
                    tone="ghost"
                    disabled={removing === item.id}
                    onClick={() => void remove(item.id)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </IconButton>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
    </GlassCard>
  );
}
