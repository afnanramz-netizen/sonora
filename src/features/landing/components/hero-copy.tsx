"use client";

import { motion, useReducedMotion } from "motion/react";

import { CreateRoomButton } from "@/components/rooms/create-room-button";
import { AvatarGroup } from "@/components/ui/avatar-group";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { demoUsers } from "@/lib/mock-data/users";

const HEADLINE = ["Listen together.", "Stay connected."] as const;
const EASE = [0.2, 0.7, 0.2, 1] as const;

const sampleListeners = demoUsers.filter((user) =>
  ["u-sarah", "u-mike", "u-emma", "u-david", "u-lisa"].includes(user.id),
);

/**
 * The hero's text. The two headline lines rise out of a mask one after the
 * other, then the paragraph, buttons and proof line follow. With reduced motion
 * everything is simply there.
 */
export function HeroCopy() {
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
        <Badge tone="demo">Design preview · demo content</Badge>
      </motion.div>

      <h1 className="mt-6 font-display text-[clamp(2.9rem,6.4vw,5.75rem)] leading-[1.02]">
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

      <motion.p
        {...fade(0.55)}
        className="mt-6 max-w-md text-lg leading-8 text-ink-muted"
      >
        Create rooms, share music, and vibe with your people in a whole new way.
      </motion.p>

      <motion.div {...fade(0.7)} className="mt-9 flex flex-wrap items-center gap-3">
        <CreateRoomButton>Create a Room</CreateRoomButton>
        <Button href="/discover" variant="secondary" size="lg">
          Explore Music
        </Button>
      </motion.div>

      <motion.div {...fade(0.85)} className="mt-9 flex items-center gap-4">
        <AvatarGroup users={sampleListeners} max={5} size="md" />
        <p className="max-w-[15rem] text-sm leading-5 text-ink-muted">
          Sample listeners for the preview. They are not real people.
        </p>
      </motion.div>
    </div>
  );
}
