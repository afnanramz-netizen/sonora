"use client";

import { Mail, User } from "lucide-react";
import Link from "next/link";
import { useActionState, useState, type FormEvent } from "react";

import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import { legalFacts } from "@/config/legal";
import { signUpAction } from "@/features/auth/actions";
import { fieldText, focusFirstError } from "@/features/auth/form-utils";
import { firstErrors, signupFormSchema } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

import { PasswordField } from "./password-field";
import { SocialButtons } from "./social-buttons";
import { VerificationPending } from "./verification-pending";

/**
 * Sign-up form. Creating the account sends a confirmation email; the account
 * cannot be used until the link in it is opened, so success shows a
 * "check your email" screen, never the dashboard.
 */
export function SignupForm({ configured }: { configured: boolean }) {
  const [state, formAction, pending] = useActionState(signUpAction, null);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  // Which result the person dismissed with "Use a different email".
  const [dismissed, setDismissed] = useState<unknown>(null);

  const errors = Object.keys(clientErrors).length > 0 ? clientErrors : (state?.fieldErrors ?? {});
  const sentTo = state?.outcome?.kind === "verification_sent" ? state.outcome.email : null;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending) {
      event.preventDefault();
      return;
    }
    const form = new FormData(event.currentTarget);
    const result = parseInput(signupFormSchema, {
      name: fieldText(form, "name"),
      email: fieldText(form, "email"),
      password: fieldText(form, "password"),
      confirmPassword: fieldText(form, "confirmPassword"),
      acceptTerms: form.get("acceptTerms") === "on",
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

  if (sentTo && dismissed !== state) {
    return <VerificationPending email={sentTo} onBack={() => setDismissed(state)} />;
  }

  return (
    <form action={formAction} onSubmit={handleSubmit} noValidate className="space-y-5">
      {!configured ? (
        <FormAlert tone="info">
          Accounts are not set up on this server yet, so sign-up is switched off. See
          docs/SUPABASE_SETUP.md.
        </FormAlert>
      ) : null}
      {state?.status === "error" && state.message && Object.keys(errors).length === 0 ? (
        <FormAlert tone="danger">{state.message}</FormAlert>
      ) : null}

      <TextField
        label="Full name"
        name="name"
        autoComplete="name"
        placeholder="Alex Rivera"
        defaultValue={state?.values?.name ?? ""}
        maxLength={40}
        icon={<User className="size-[18px]" />}
        error={errors.name}
      />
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
      <PasswordField
        label="Password"
        name="password"
        autoComplete="new-password"
        placeholder="At least 8 characters"
        hint="At least 8 characters, with a letter and a number."
        error={errors.password}
      />
      <PasswordField
        label="Confirm password"
        name="confirmPassword"
        autoComplete="new-password"
        placeholder="Repeat your password"
        error={errors.confirmPassword}
      />

      <div>
        <label className="flex cursor-pointer items-start gap-3 py-1 text-sm leading-6 text-ink-muted">
          <input
            type="checkbox"
            name="acceptTerms"
            className="sn-check mt-1"
            aria-invalid={errors.acceptTerms ? true : undefined}
            aria-describedby={errors.acceptTerms ? "terms-error" : undefined}
          />
          <span>
            I agree to the{" "}
            <Link href="/terms" target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-text underline underline-offset-2">
              Terms of Service
            </Link>{" "}
            and the{" "}
            <Link href="/privacy" target="_blank" rel="noopener noreferrer" className="font-semibold text-accent-text underline underline-offset-2">
              Privacy Policy
            </Link>
            .
            {legalFacts.review === "draft" ? (
              <span className="block text-ink-faint">These documents are drafts until they have been reviewed, before launch.</span>
            ) : null}
          </span>
        </label>
        {errors.acceptTerms ? (
          <p id="terms-error" role="alert" className="mt-1 text-sm font-medium text-danger">
            {errors.acceptTerms}
          </p>
        ) : null}
      </div>

      <SubmitButton fullWidth size="lg" pendingLabel="Creating account…" disabled={!configured}>
        Create account
      </SubmitButton>

      <SocialButtons />
    </form>
  );
}
