import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

type AlertTone = "danger" | "success" | "info";

const toneClasses: Record<AlertTone, string> = {
  danger: "border-danger/45 bg-danger/10",
  success: "border-success/40 bg-success/10",
  info: "border-accent/40 bg-accent/10",
};

const iconClasses: Record<AlertTone, string> = {
  danger: "text-danger",
  success: "text-success",
  info: "text-accent-text",
};

const icons = { danger: AlertCircle, success: CheckCircle2, info: Info } as const;

/**
 * A message box for a whole form: something failed, worked, or needs a heads-up.
 * Errors are announced immediately (role="alert"); the others politely (role="status").
 * Colour is never the only signal: every tone has its own icon and the text says what happened.
 */
export function FormAlert({
  tone,
  children,
  className,
  id,
}: {
  tone: AlertTone;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  const Icon = icons[tone];
  return (
    <div
      id={id}
      role={tone === "danger" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-3 rounded-control border px-4 py-3 text-sm leading-6 text-ink",
        toneClasses[tone],
        className,
      )}
    >
      <Icon className={cn("mt-0.5 size-[18px] shrink-0", iconClasses[tone])} aria-hidden="true" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
