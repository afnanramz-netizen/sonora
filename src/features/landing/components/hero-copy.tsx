"use client";

import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";

const HEADLINE = ["Listen together.", "Stay connected."] as const;
const EASE = [0.2, 0.7, 0.2, 1] as const;

/**
 * The hero's text. The two headline lines rise out of a mask one after the
 * other, then the paragraph, buttons and a short honest note follow. With reduced
 * motion everything is simply there. The buttons arrive from the server (they differ
 * for someone who is signed in), and nothing here is made up: no sample people, no counts.
 */
export function HeroCopy({ actions }: { actions: ReactNode }) {
  const reduce = useReducedMotion();

  const fade = (delay: number) => ({
    "data-fade-in": "",
    initial: reduce ? false : { opacity: 0, y: 16 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.8, delay, ease: EASE },
  });

  return (
    <div>
      <motion.div {...fade(0)}>
        <Badge tone="accent">Early access</Badge>
      </motion.div>

      <h1 id="hero-heading" className="mt-6 font-display text-[clamp(2.9rem,6.4vw,5.75rem)] leading-[1.02]">
        {HEADLINE.map((line, index) => (
          <span key={line} className="block overflow-hidden pb-[0.12em]">
            <motion.span
              data-fade-in=""
              className="text-chrome block"
              initial={reduce ? false : { y: "108%", opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={{ duration: 1, delay: 0.15 + index * 0.16, ease: EASE }}
            >
              {line}
            </motion.span>
          </span>
        ))}
      </h1>

      <motion.p {...fade(0.55)} className="mt-6 max-w-lg text-lg leading-8 text-ink-muted">
        Open a room with your friends, queue songs from YouTube or Spotify, talk, share your screen and message each other.
      </motion.p>

      <motion.div {...fade(0.7)} className="mt-9 flex flex-wrap items-center gap-3">
        {actions}
      </motion.div>

      <motion.p {...fade(0.85)} className="mt-6 max-w-md text-sm leading-6 text-ink-faint">
        No ads and no tracking. Runs in your browser. Music plays through YouTube and Spotify, not through SONORA.
      </motion.p>
    </div>
  );
}
