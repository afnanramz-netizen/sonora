"use client";

import { Mail } from "lucide-react";
import Link from "next/link";
import { useActionState, useState, type FormEvent } from "react";

import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import { signInAction } from "@/features/auth/actions";
import { fieldText, focusFirstError } from "@/features/auth/form-utils";
import { firstErrors, loginFormSchema } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

import { PasswordField } from "./password-field";
import { ResendVerification } from "./resend-verification";
import { SocialButtons } from "./social-buttons";

/**
 * Sign-in form. The browser checks the fields first for quick feedback; the real
 * sign-in then runs in a Server Action, which checks everything again, because
 * only the server can be trusted.
 */
export function LoginForm({
  next,
  notice,
  configured,
}: {
  /** Where to go after signing in (already checked as a same-site path). */
  next?: string;
  notice?: "link_expired";
  configured: boolean;
}) {
  const [state, formAction, pending] = useActionState(signInAction, null);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});

  const errors = Object.keys(clientErrors).length > 0 ? clientErrors : (state?.fieldErrors ?? {});
  const unverifiedEmail = state?.outcome?.kind === "unverified" ? state.outcome.email : null;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending) {
      event.preventDefault();
      return;
    }
    const form = new FormData(event.currentTarget);
    const result = parseInput(loginFormSchema, {
      email: fieldText(form, "email"),
      password: fieldText(form, "password"),
      remember: form.get("remember") === "on",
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

  return (
    <div className="space-y-5">
      {unverifiedEmail ? (
        <div className="space-y-4">
          <FormAlert tone="danger">{state?.message}</FormAlert>
          <div className="rounded-control border border-border p-4">
            <p className="mb-3 text-sm leading-6 text-ink-muted">
              We sent a confirmation link to{" "}
              <span className="font-semibold break-all text-ink">{unverifiedEmail}</span>. If it did
              not arrive, send it again, then come back and sign in.
            </p>
            <ResendVerification email={unverifiedEmail} />
          </div>
        </div>
      ) : null}

      <form action={formAction} onSubmit={handleSubmit} noValidate className="space-y-5">
        {next ? <input type="hidden" name="next" value={next} /> : null}

        {!configured ? (
          <FormAlert tone="info">
            Accounts are not set up on this server yet, so sign-in is switched off. See
            docs/SUPABASE_SETUP.md.
          </FormAlert>
        ) : null}
        {notice === "link_expired" && !state ? (
          <FormAlert tone="danger">
            That confirmation link has expired or was already used. Sign in to continue; if your
            address is still unconfirmed you can ask for a new link.
          </FormAlert>
        ) : null}
        {state?.status === "error" && state.message && !unverifiedEmail && Object.keys(errors).length === 0 ? (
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
        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          placeholder="Your password"
          error={errors.password}
        />

        <div className="flex items-center justify-between gap-4">
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-ink-muted">
            <input type="checkbox" name="remember" defaultChecked className="sn-check" />
            Remember me
          </label>
          <Link
            href="/forgot-password"
            className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-text underline-offset-4 hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        <p className="-mt-3 text-xs leading-5 text-ink-faint">
          Untick &ldquo;Remember me&rdquo; on a shared computer: you will be signed out when the
          browser closes.
        </p>

        <SubmitButton fullWidth size="lg" pendingLabel="Signing in…" disabled={!configured}>
          Sign in
        </SubmitButton>

        <SocialButtons />
      </form>
    </div>
  );
}
