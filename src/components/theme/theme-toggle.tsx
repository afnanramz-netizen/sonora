"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Moon, Sun } from "lucide-react";

import { useTheme } from "@/components/providers/theme-provider";
import { THEME_LABELS, oppositeTheme } from "@/lib/theme/theme";
import { cn } from "@/lib/utils/cn";

/**
 * Flips between Arctic Night and Arctic Pearl. The choice is saved in this
 * browser, so it is still there on the next visit.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const reduceMotion = useReducedMotion();
  const target = oppositeTheme(theme);
  const Icon = theme === "dark" ? Moon : Sun;

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={`Switch to ${THEME_LABELS[target].name} (${THEME_LABELS[target].mode.toLowerCase()})`}
      title={`Switch to ${THEME_LABELS[target].name}`}
      className={cn(
        "glass flex size-11 items-center justify-center overflow-hidden rounded-full text-ink transition-[border-color,transform] duration-200 hover:border-accent/60 active:scale-95",
        className,
      )}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={theme}
          initial={reduceMotion ? false : { rotate: -70, opacity: 0, scale: 0.6 }}
          animate={{ rotate: 0, opacity: 1, scale: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { rotate: 70, opacity: 0, scale: 0.6 }}
          transition={{ duration: 0.22 }}
          className="flex"
        >
          <Icon className="size-[18px]" aria-hidden="true" />
        </motion.span>
      </AnimatePresence>
    </button>
  );
}
