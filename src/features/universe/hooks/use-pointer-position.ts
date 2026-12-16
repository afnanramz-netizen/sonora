"use client";

import { useEffect, useRef, type RefObject } from "react";

export interface PointerPosition {
  x: number;
  y: number;
  /** false once the mouse has left the window. */
  present: boolean;
  target: EventTarget | null;
}

/** Where the mouse is, kept in a ref (no re-renders). `onMove` runs for every mouse movement. */
export function usePointerPosition(enabled: boolean, onMove?: (position: PointerPosition) => void): RefObject<PointerPosition> {
  const position = useRef<PointerPosition>({ x: 0, y: 0, present: false, target: null });
  const listener = useRef(onMove);
  useEffect(() => {
    listener.current = onMove;
  });

  useEffect(() => {
    if (!enabled) return;
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      position.current = { x: event.clientX, y: event.clientY, present: true, target: event.target };
      listener.current?.(position.current);
    };
    const leave = () => {
      position.current = { ...position.current, present: false };
      listener.current?.(position.current);
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    window.addEventListener("blur", leave);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      window.removeEventListener("blur", leave);
    };
  }, [enabled]);

  return position;
}
