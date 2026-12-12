import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

const sizes = {
  /** Reading width: documents, status pages. */
  narrow: "max-w-5xl",
  /** Marketing pages. */
  wide: "max-w-[80rem]",
} as const;

/** Centres content and keeps a comfortable width on every screen size. */
export function Container({
  children,
  className,
  size = "narrow",
}: {
  children: ReactNode;
  className?: string;
  size?: keyof typeof sizes;
}) {
  return (
    <div className={cn("mx-auto w-full px-5 sm:px-8", sizes[size], className)}>
      {children}
    </div>
  );
}
