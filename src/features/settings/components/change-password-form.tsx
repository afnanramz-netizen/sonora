"use client";

import { useActionState, useState, type FormEvent } from "react";

import { FormAlert } from "@/components/ui/form-alert";
import { SubmitButton } from "@/components/ui/submit-button";
import { changePasswordAction } from "@/features/auth/actions";
import { PasswordField } from "@/features/auth/components/password-field";
import { fieldText, focusFirstError } from "@/features/auth/form-utils";
import { changePasswordFormSchema, firstErrors } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

/**
 * Change your password while signed in. It asks for the current password too,
 * so someone who finds your unlocked computer cannot quietly take over the
 * account. Other devices are signed out when it succeeds.
 */
export function ChangePasswordForm() {
  const [state, formAction, pending] = useActionState(changePasswordAction, null);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const errors = Object.keys(clientErrors).length > 0 ? clientErrors : (state?.fieldErrors ?? {});

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending) {
      event.preventDefault();
      return;
    }
    const form = new FormData(event.currentTarget);
    const result = parseInput(changePasswordFormSchema, {
      currentPassword: fieldText(form, "currentPassword"),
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

  return (
    <form action={formAction} onSubmit={handleSubmit} noValidate className="space-y-5">
      {state?.status === "success" ? <FormAlert tone="success">{state.message}</FormAlert> : null}
      {state?.status === "error" && state.message && Object.keys(errors).length === 0 ? (
        <FormAlert tone="danger">{state.message}</FormAlert>
      ) : null}
      <PasswordField
        label="Current password"
        name="currentPassword"
        autoComplete="current-password"
        error={errors.currentPassword}
      />
      <PasswordField
        label="New password"
        name="password"
        autoComplete="new-password"
        hint="At least 8 characters, with a letter and a number."
        error={errors.password}
      />
      <PasswordField
        label="Confirm new password"
        name="confirmPassword"
        autoComplete="new-password"
        error={errors.confirmPassword}
      />
      <SubmitButton pendingLabel="Updating…">Update password</SubmitButton>
    </form>
  );
}
