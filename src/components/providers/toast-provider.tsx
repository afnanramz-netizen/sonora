"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils/cn";

export type ToastTone = "success" | "info" | "warning";

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
}

interface ToastItem extends ToastOptions {
  id: number;
  tone: ToastTone;
}

const ToastContext = createContext<((options: ToastOptions) => void) | null>(
  null,
);

const icons = {
  success: CircleCheck,
  info: Info,
  warning: CircleAlert,
} as const;

const toneClasses: Record<ToastTone, string> = {
  success: "text-success",
  info: "text-accent-text",
  warning: "text-warning",
};

const MAX_VISIBLE = 3;
const LIFETIME_MS = 4500;

/**
 * Toast notifications. Messages are announced politely to screen readers and
 * disappear on their own. They are used for demo feedback ("link copied",
 * "demo room created"), so they always say when something is demo only.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const reduceMotion = useReducedMotion();

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const show = useCallback(
    (options: ToastOptions) => {
      const id = nextId.current++;
      const item: ToastItem = { ...options, id, tone: options.tone ?? "info" };
      setToasts((current) => [...current.slice(-(MAX_VISIBLE - 1)), item]);
      window.setTimeout(() => dismiss(id), LIFETIME_MS);
    },
    [dismiss],
  );

  const value = useMemo(() => show, [show]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        role="region"
        aria-label="Notifications"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(6rem+var(--player-lift,0px))] z-[70] flex flex-col items-center gap-2 px-4 lg:bottom-8 lg:items-end lg:px-8"
      >
        <AnimatePresence initial={false}>
          {toasts.map((toast) => {
            const Icon = icons[toast.tone];
            return (
              <motion.div
                key={toast.id}
                layout={!reduceMotion}
                initial={reduceMotion ? false : { opacity: 0, y: 16, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.96 }}
                transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
                role="status"
                className="glass-strong pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-card p-4"
              >
                <Icon
                  className={cn("mt-0.5 size-5 shrink-0", toneClasses[toast.tone])}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink">{toast.title}</p>
                  {toast.description ? (
                    <p className="mt-0.5 text-sm leading-5 text-ink-muted">
                      {toast.description}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(toast.id)}
                  className="-m-1 flex size-8 shrink-0 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-ink/10 hover:text-ink"
                  aria-label="Dismiss notification"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): (options: ToastOptions) => void {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used inside <ToastProvider>.");
  return context;
}
