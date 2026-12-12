import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

/** Centres content and keeps a comfortable reading width on every screen size. */
export function Container({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto w-full max-w-5xl px-5 sm:px-8", className)}>
      {children}
    </div>
  );
}
