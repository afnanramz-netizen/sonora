"use client";

import { CheckCircle2 } from "lucide-react";
import { useActionState, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { resetPasswordAction } from "@/features/auth/actions";
import { fieldText, focusFirstError } from "@/features/auth/form-utils";
import { firstErrors, resetPasswordFormSchema } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

import { PasswordField } from "./password-field";

/** Choose a new password. Only shown when the server has confirmed a valid reset link. */
export function ResetPasswordForm() {
  const [state, formAction, pending] = useActionState(resetPasswordAction, null);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const errors = Object.keys(clientErrors).length > 0 ? clientErrors : (state?.fieldErrors ?? {});

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending) {
      event.preventDefault();
      return;
    }
    const form = new FormData(event.currentTarget);
    const result = parseInput(resetPasswordFormSchema, {
      password: fieldText(form, "password"),
      confirmPassword: fieldText(form, "confirmPassword"),
    });
    if (!result.ok) {
      event.preventDefault();
      const found = firstErrors(result.error.fieldErrors);
      setClientErrors(found);
      focusFirstError(event.currentTarget, found);
      return;
    }
    setClientErrors({});
  }

  if (state?.outcome?.kind === "password_updated") {
    return (
      <div className="space-y-6" aria-live="polite">
        <div className="flex size-14 items-center justify-center rounded-full border border-success/40 bg-success/10 text-success">
          <CheckCircle2 className="size-6" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h2 className="text-xl font-bold text-ink">Password updated</h2>
          <p className="text-base leading-7 text-ink-muted">
            Your new password is saved and you are signed in. Any other devices were signed out.
          </p>
        </div>
        <Button href="/dashboard" fullWidth size="lg">
          Continue to SONORA
        </Button>
      </div>
    );
  }

  return (
    <form action={formAction} onSubmit={handleSubmit} noValidate className="space-y-5">
      {state?.status === "error" && state.message && Object.keys(errors).length === 0 ? (
        <FormAlert tone="danger">{state.message}</FormAlert>
      ) : null}
      <PasswordField
        label="New password"
        name="password"
        autoComplete="new-password"
        placeholder="At least 8 characters"
        hint="At least 8 characters, with a letter and a number."
        error={errors.password}
      />
      <PasswordField
        label="Confirm new password"
        name="confirmPassword"
        autoComplete="new-password"
        placeholder="Repeat your new password"
        error={errors.confirmPassword}
      />
      <SubmitButton fullWidth size="lg" pendingLabel="Saving…">
        Save new password
      </SubmitButton>
    </form>
  );
}
