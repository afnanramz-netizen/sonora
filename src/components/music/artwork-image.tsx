"use client";

import Image from "next/image";
import { useState, type ReactNode } from "react";

/**
 * A provider's cover picture, shown exactly as the provider sent it (Spotify and YouTube forbid editing their
 * artwork, so it is not run through SONORA's image optimiser). If the address no longer works, the fallback is
 * shown instead of the browser's broken-picture mark. Give it `key={src}` where a row can be reused for another item.
 */
export function ArtworkImage({ src, sizes, fallback, className = "object-contain" }: { src: string; sizes: string; fallback: ReactNode; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (broken) return fallback;
  return <Image src={src} alt="" fill sizes={sizes} unoptimized className={className} referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
}
