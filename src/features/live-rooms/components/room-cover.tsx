import { Radio } from "lucide-react";

import { hueFromId } from "@/lib/profiles/profile";
import { cn } from "@/lib/utils/cn";

/**
 * A room's cover: the host's picture when there is one, otherwise a generated
 * gradient drawn from the room's id (the same room always looks the same). The
 * picture is decorative, so it has no alt text; the room's name is always beside it.
 */
export function RoomCover({
  roomId,
  coverUrl,
  className,
  iconClassName,
}: {
  roomId: string;
  coverUrl: string | null;
  className?: string;
  iconClassName?: string;
}) {
  const hue = hueFromId(roomId);
  // The picture fills the frame, so the frame must be a positioned box (unless the caller already made it one).
  const positioned = /(^|\s)(absolute|relative|fixed|sticky)(\s|$)/.test(className ?? "");
  return (
    <div
      aria-hidden="true"
      className={cn("overflow-hidden bg-surface", !positioned && "relative", className)}
      style={{
        background: `radial-gradient(circle at 24% 20%, oklch(0.74 0.12 ${hue}) 0%, transparent 42%), radial-gradient(circle at 80% 90%, oklch(0.5 0.14 ${(hue + 70) % 360}) 0%, transparent 55%), linear-gradient(150deg, oklch(0.42 0.11 ${hue}), oklch(0.24 0.08 ${(hue + 40) % 360}))`,
      }}
    >
      {coverUrl ? (
        // A plain <img>: covers live on the project's own storage address, which
        // next/image would need configured. They are resized when uploaded.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={coverUrl} alt="" width={1280} height={720} decoding="async" loading="lazy" referrerPolicy="no-referrer" className="absolute inset-0 size-full object-cover" />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center text-white/55">
          <Radio className={cn("size-8", iconClassName)} />
        </span>
      )}
    </div>
  );
}
