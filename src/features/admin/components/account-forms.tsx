"use client";

import { useActionState, useRef } from "react";

import type { FormState } from "@/features/auth/form-state";

import { adminChangeEmailAction, adminChangePasswordAction } from "../actions";
import { AdminButton, AdminCard, AdminInput } from "./primitives";

function Note({ state }: { state: FormState | null }) {
  if (!state) return null;
  const good = state.status === "success";
  return (
    <p role={good ? "status" : "alert"} className={`rounded-lg border px-3 py-2.5 text-sm leading-6 ${good ? "border-[rgb(82_199_143/0.4)] text-[var(--cr-ok)]" : "border-[rgb(242_121_130/0.4)] text-[var(--cr-bad)]"}`}>
      {state.message}
    </p>
  );
}

export function AdminEmailForm({ currentEmail }: { currentEmail: string }) {
  const [state, action, pending] = useActionState<FormState | null, FormData>(adminChangeEmailAction, null);
  const errors = state?.status === "error" ? (state.fieldErrors ?? {}) : {};
  return (
    <AdminCard title="Email address">
      <form action={action} noValidate className="space-y-4">
        <p className="text-sm text-[var(--cr-muted)]">
          You sign in with <span className="font-semibold text-[var(--cr-text)]">{currentEmail}</span>. Your administrator role stays with your account when the address changes.
        </p>
        <Note state={state} />
        <AdminInput label="New email address" name="email" type="email" autoComplete="email" required error={errors.email} />
        <AdminInput label="Current password" name="currentPassword" type="password" autoComplete="current-password" required error={errors.currentPassword} />
        <AdminButton type="submit" tone="primary" disabled={pending}>
          {pending ? "Sending…" : "Change email"}
        </AdminButton>
      </form>
    </AdminCard>
  );
}

export function AdminPasswordForm() {
  const form = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState<FormState | null, FormData>(adminChangePasswordAction, null);
  const errors = state?.status === "error" ? (state.fieldErrors ?? {}) : {};
  return (
    <AdminCard title="Password">
      <form ref={form} action={action} noValidate className="space-y-4">
        <p className="text-sm text-[var(--cr-muted)]">This is your SONORA password too: there is one account. Other devices are signed out when it changes.</p>
        <Note state={state} />
        <AdminInput label="Current password" name="currentPassword" type="password" autoComplete="current-password" required error={errors.currentPassword} />
        <AdminInput label="New password" name="password" type="password" autoComplete="new-password" required error={errors.password} hint="At least 8 characters. Use one you use nowhere else." />
        <AdminInput label="New password again" name="confirmPassword" type="password" autoComplete="new-password" required error={errors.confirmPassword} />
        <AdminButton type="submit" tone="primary" disabled={pending}>
          {pending ? "Saving…" : "Change password"}
        </AdminButton>
      </form>
    </AdminCard>
  );
}
