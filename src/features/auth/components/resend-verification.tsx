"use client";

import { MailCheck } from "lucide-react";
import { useActionState, useEffect, useState } from "react";

import type { FormState } from "@/features/auth/form-state";

import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { resendVerificationAction } from "@/features/auth/actions";

const COOLDOWN_SECONDS = 60;

/**
 * "Send the confirmation email again", with a one-minute pause between sends so
 * nobody floods an inbox (Supabase limits email sending as well). Used on the
 * sign-in page (for an unconfirmed account) and on the check-your-email screen.
 */
export function ResendVerification({ email }: { email: string }) {
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [state, formAction] = useActionState(
    async (previous: FormState | null, formData: FormData) => {
      const result = await resendVerificationAction(previous, formData);
      // Start the pause after each successful send.
      if (result.status === "success") setSecondsLeft(COOLDOWN_SECONDS);
      return result;
    },
    null,
  );

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = window.setTimeout(() => setSecondsLeft((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [secondsLeft]);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="email" value={email} />
      {state?.status === "success" ? <FormAlert tone="success">{state.message}</FormAlert> : null}
      {state?.status === "error" ? <FormAlert tone="danger">{state.message}</FormAlert> : null}
      {secondsLeft > 0 ? (
        <Button variant="secondary" fullWidth disabled>
          <MailCheck className="size-4" aria-hidden="true" />
          Send again in {secondsLeft}s
        </Button>
      ) : (
        <SubmitButton variant="secondary" fullWidth pendingLabel="Sending…">
          <MailCheck className="size-4" aria-hidden="true" />
          Send the email again
        </SubmitButton>
      )}
    </form>
  );
}
