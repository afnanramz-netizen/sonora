"use client";

import { Loader2 } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

/**
 * The submit button of a form that runs a Server Action. While the action is
 * running it is disabled (so a double click cannot send the form twice) and
 * shows a spinner and a "working" label. Must sit INSIDE the <form>.
 */
export function SubmitButton({
  children,
  pendingLabel,
  disabled = false,
  ...rest
}: {
  children: ReactNode;
  /** What to say while working, e.g. "Signing in…". */
  pendingLabel: string;
  /** Keeps the button off for a reason other than "working" (e.g. the service is not set up). */
  disabled?: boolean;
} & Omit<ComponentProps<typeof Button>, "type" | "href" | "children" | "disabled">) {
  const { pending } = useFormStatus();
  return (
    <Button {...(rest as object)} type="submit" disabled={pending || disabled} aria-busy={pending}>
      {pending ? (
        <>
          <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
          <span>{pendingLabel}</span>
        </>
      ) : (
        children
      )}
    </Button>
  );
}
