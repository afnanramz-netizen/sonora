"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

/**
 * Fades and lifts content in as it scrolls into view (once). For visitors who
 * prefer reduced motion it is shown at once, without waiting to be scrolled to.
 * The server and the browser must start from the same styles (only the browser
 * knows that wish), so the wish changes what happens next, not the start. The
 * `data-fade-in` attribute lets the <noscript> rule in the root layout show the
 * content when JavaScript is off.
 */
export function Reveal({
  children,
  delay = 0,
  y = 22,
  className,
  as = "div",
}: {
  children: ReactNode;
  delay?: number;
  y?: number;
  className?: string;
  as?: "div" | "section" | "li" | "article";
}) {
  const reduceMotion = useReducedMotion();
  const Component = motion[as];

  return (
    <Component
      data-fade-in=""
      className={className}
      initial={{ opacity: 0, y }}
      animate={reduceMotion ? { opacity: 1, y: 0 } : undefined}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -8% 0px" }}
      transition={reduceMotion ? { duration: 0 } : { duration: 0.7, delay, ease: [0.2, 0.7, 0.2, 1] }}
    >
      {children}
    </Component>
  );
}
