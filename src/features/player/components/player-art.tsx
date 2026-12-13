import { Music2 } from "lucide-react";
import Image from "next/image";

import { cn } from "@/lib/utils/cn";

/**
 * A song's artwork exactly as the provider gave it: not cropped, not recoloured,
 * nothing drawn over it (Spotify forbids all three), with the corner rounding
 * Spotify asks for (4 px on small screens, 8 px on large ones).
 */
export function PlayerArt({ url, className }: { url: string | null; className?: string }) {
  return (
    <div className={cn("relative shrink-0 overflow-hidden rounded-[4px] bg-ink/10 lg:rounded-[8px]", className)}>
      {url ? (
        <Image src={url} alt="" fill sizes="(min-width: 1024px) 18rem, 70vw" unoptimized className="object-contain" referrerPolicy="no-referrer" />
      ) : (
        <span className="flex size-full items-center justify-center text-ink-faint" aria-hidden="true">
          <Music2 className="size-1/2 max-h-8 max-w-8" />
        </span>
      )}
    </div>
  );
}
