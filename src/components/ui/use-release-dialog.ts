"use client";

import { useEffect, type RefObject } from "react";

/**
 * Guarantees a native modal <dialog> is closed whenever its component stops being
 * live: when it unmounts, and when Next.js hides the whole page because you
 * navigated somewhere else.
 *
 * Why this exists: with `cacheComponents`, Next.js keeps the page you left mounted
 * but hidden (so Back is instant), and React switches that hidden page's effects
 * OFF. A dialog that was still open, or still waiting for its delayed "close after
 * the exit animation" timer, was then left open as a modal in the browser's top
 * layer, inside a page nobody can see. A modal dialog makes everything else on the
 * document unclickable, so the NEXT page appeared to freeze: you could see it but
 * could not tap anything. This was found on the phone menu: Menu, then "Get started".
 *
 * Closing a dialog that is already closed does nothing, so this is always safe.
 */
export function useReleaseDialog(ref: RefObject<HTMLDialogElement | null>) {
  useEffect(() => {
    const dialog = ref.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, [ref]);
}
