"use client";

import { Bookmark, BookmarkCheck, UserCheck, UserPlus } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { catalogKey, type CatalogKind } from "@/lib/library/catalog-ref";
import { cn } from "@/lib/utils/cn";

import { useCatalogMarks } from "../catalog-marks-provider";

/**
 * "Save album" and "Follow artist". Filled means it is in the member's own
 * Library. The state is shared with every other button for the same item, shows
 * at once, and goes back (with a message) if saving fails. Only the Spotify id
 * is saved, in SONORA's own list: it does not change the member's Spotify account.
 */
export function CatalogMarkButton({
  kind,
  id,
  name,
  variant = "icon",
  className,
}: {
  kind: CatalogKind;
  id: string;
  name: string;
  /** "icon": a round icon button for rows. "labelled": a button with words, for the page header. */
  variant?: "icon" | "labelled";
  className?: string;
}) {
  const marks = useCatalogMarks();
  const { ensure } = marks;

  useEffect(() => {
    ensure(kind, [id]);
  }, [ensure, kind, id]);

  const marked = marks.isMarked(kind, id) === true;
  const pending = marks.isPending(kind, id);

  const words =
    kind === "album"
      ? { on: "Saved", off: "Save album", labelOn: `Remove ${name} from your albums`, labelOff: `Save ${name} to your albums` }
      : { on: "Following", off: "Follow", labelOn: `Unfollow ${name}`, labelOff: `Follow ${name}` };
  const Icon = kind === "album" ? (marked ? BookmarkCheck : Bookmark) : marked ? UserCheck : UserPlus;

  if (variant === "labelled") {
    return (
      <Button
        key={catalogKey(kind, id)}
        variant={marked ? "secondary" : "primary"}
        size="sm"
        aria-pressed={marked}
        aria-busy={pending}
        aria-label={marked ? words.labelOn : words.labelOff}
        disabled={pending}
        onClick={() => marks.toggle(kind, id, name)}
        className={className}
      >
        <Icon className={cn("size-4", marked && kind === "album" && "fill-current")} aria-hidden="true" /> {marked ? words.on : words.off}
      </Button>
    );
  }

  return (
    <button
      type="button"
      key={catalogKey(kind, id)}
      aria-pressed={marked}
      aria-busy={pending}
      aria-label={marked ? words.labelOn : words.labelOff}
      title={marked ? words.labelOn : words.labelOff}
      disabled={pending}
      onClick={() => marks.toggle(kind, id, name)}
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-colors disabled:opacity-60",
        marked ? "text-accent-text" : "text-ink-faint hover:text-ink",
        className,
      )}
    >
      <Icon className={cn("size-[20px]", marked && kind === "album" && "fill-current")} aria-hidden="true" />
    </button>
  );
}
