"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";

const HEADLINE = ["Every room", "is a world."] as const;
const EASE = [0.2, 0.7, 0.2, 1] as const;

/**
 * The hero's text, centred above the universe. The headline rises out of a mask, then the lines and buttons
 * follow. With reduced motion everything appears at once. The server and the browser must start from the same
 * styles (only the browser knows the visitor's wish), so that wish changes how long it takes, not where it
 * starts. The buttons arrive from the server (they differ
 * for someone who is signed in), and nothing here is made up: no sample people, no counts.
 */
export function HeroCopy({ actions }: { actions: ReactNode }) {
  const reduce = useReducedMotion();

  const fade = (delay: number) => ({
    "data-fade-in": "",
    initial: { opacity: 0, y: 16 },
    animate: { opacity: 1, y: 0 },
    transition: reduce ? { duration: 0 } : { duration: 0.8, delay, ease: EASE },
  });

  return (
    <div className="mx-auto flex max-w-4xl flex-col items-center">
      <motion.div {...fade(0)} className="[@media(min-width:768px)_and_(max-height:760px)]:hidden">
        <Badge tone="accent">Early access</Badge>
      </motion.div>

      <h1 id="hero-heading" className="mt-3 font-display text-[clamp(2.75rem,5vw,4.5rem)] leading-[1.02] [@media(min-width:768px)_and_(max-height:760px)]:mt-1 [@media(min-width:768px)_and_(max-height:760px)]:text-[3.25rem]">
        {HEADLINE.map((line, index) => (
          <span key={line} className="inline-block overflow-hidden pb-[0.1em] align-bottom">
            <motion.span
              data-fade-in=""
              className="text-chrome inline-block"
              initial={{ y: "108%", opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={reduce ? { duration: 0 } : { duration: 1, delay: 0.15 + index * 0.16, ease: EASE }}
            >
              {line}
              {index === 0 ? "\u00a0" : null}
            </motion.span>
          </span>
        ))}
      </h1>

      <motion.p {...fade(0.55)} className="mt-1 font-display text-xl text-ink md:text-[1.35rem]">
        Every room has a story. Every song brings us together.
      </motion.p>
      <motion.p {...fade(0.65)} className="mt-2 max-w-xl text-sm leading-6 text-ink-muted md:sr-only">
        Open a room with your friends, queue songs from YouTube or Spotify, talk, share your screen and message each other.
      </motion.p>

      <motion.div {...fade(0.75)} className="mt-4 flex flex-wrap items-center justify-center gap-3">
        {actions}
      </motion.div>
    </div>
  );
}
