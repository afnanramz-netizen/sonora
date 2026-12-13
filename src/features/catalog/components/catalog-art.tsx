import { Disc3, User } from "lucide-react";
import Image from "next/image";

import type { CatalogKind } from "@/lib/library/catalog-ref";
import { cn } from "@/lib/utils/cn";

/**
 * A cover or an artist's picture, exactly as Spotify gave it: not cropped,
 * recoloured, overlaid or turned into a circle (Spotify's design guidelines), with
 * only the small rounded corners they allow (4 px small, 8 px large). The
 * provider's own URL is used as it is, not run through SONORA's image optimiser.
 * Nothing is ever drawn on top of it.
 */
export function CatalogArt({
  url,
  kind,
  large = false,
  className,
}: {
  url: string | null;
  kind: CatalogKind;
  large?: boolean;
  /** Size classes, e.g. "size-16". The box stays square. */
  className?: string;
}) {
  const Fallback = kind === "artist" ? User : Disc3;
  return (
    <div className={cn("relative shrink-0 overflow-hidden bg-ink/10", large ? "rounded-[8px]" : "rounded-[4px]", className)}>
      {url ? (
        <Image
          src={url}
          alt=""
          fill
          sizes={large ? "(max-width: 640px) 60vw, 240px" : "96px"}
          unoptimized
          className="object-contain"
          referrerPolicy="no-referrer"
        />
      ) : (
        <span className="flex size-full items-center justify-center text-ink-faint" aria-hidden="true">
          <Fallback className={large ? "size-12" : "size-6"} />
        </span>
      )}
    </div>
  );
}
