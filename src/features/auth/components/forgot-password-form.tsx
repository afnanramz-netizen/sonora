"use client";

import { Inbox, Mail } from "lucide-react";
import Link from "next/link";
import { useActionState, useState, type FormEvent } from "react";

import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import { requestPasswordResetAction } from "@/features/auth/actions";
import { fieldText, focusFirstError } from "@/features/auth/form-utils";
import { firstErrors, forgotPasswordFormSchema } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

/** Asks for an email address and sends a reset link. The answer is the same whether or not an account exists. */
export function ForgotPasswordForm({
  configured,
  notice,
}: {
  configured: boolean;
  notice?: "link_expired";
}) {
  const [state, formAction, pending] = useActionState(requestPasswordResetAction, null);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const errors = Object.keys(clientErrors).length > 0 ? clientErrors : (state?.fieldErrors ?? {});

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending) {
      event.preventDefault();
      return;
    }
    const result = parseInput(forgotPasswordFormSchema, {
      email: fieldText(new FormData(event.currentTarget), "email"),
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

  if (state?.status === "success") {
    return (
      <div className="space-y-6" aria-live="polite">
        <div className="flex size-14 items-center justify-center rounded-full border border-accent/40 bg-accent/10 text-accent-text">
          <Inbox className="size-6" aria-hidden="true" />
        </div>
        <div className="space-y-3">
          <h2 className="text-xl font-bold text-ink">Check your email</h2>
          <p className="text-base leading-7 text-ink-muted">{state.message}</p>
          <p className="text-sm leading-6 text-ink-faint">
            Nothing arrived after a few minutes? Check spam, or try again with the address you
            signed up with.
          </p>
        </div>
        <Link
          href="/login"
          className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-text underline-offset-4 hover:underline"
        >
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} onSubmit={handleSubmit} noValidate className="space-y-5">
      {!configured ? (
        <FormAlert tone="info">
          Accounts are not set up on this server yet, so password reset is switched off. See
          docs/SUPABASE_SETUP.md.
        </FormAlert>
      ) : null}
      {notice === "link_expired" && !state ? (
        <FormAlert tone="danger">
          That reset link has expired or was already used. Enter your email to get a new one.
        </FormAlert>
      ) : null}
      {state?.status === "error" && state.message && Object.keys(errors).length === 0 ? (
        <FormAlert tone="danger">{state.message}</FormAlert>
      ) : null}

      <TextField
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        placeholder="you@example.com"
        defaultValue={state?.values?.email ?? ""}
        icon={<Mail className="size-[18px]" />}
        error={errors.email}
      />

      <SubmitButton fullWidth size="lg" pendingLabel="Sending…" disabled={!configured}>
        Send reset link
      </SubmitButton>
    </form>
  );
}
