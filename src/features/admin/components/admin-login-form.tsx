"use client";

import { useActionState } from "react";

import type { FormState } from "@/features/auth/form-state";

import { adminSignInAction } from "../actions";
import { AdminButton, AdminInput } from "./primitives";

export function AdminLoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<FormState | null, FormData>(adminSignInAction, null);
  const errors = state?.status === "error" ? (state.fieldErrors ?? {}) : {};
  return (
    <form action={action} noValidate className="space-y-4">
      {state?.status === "error" ? (
        <p role="alert" className="rounded-lg border border-[rgb(242_121_130/0.4)] px-3 py-2.5 text-sm leading-6 text-[var(--cr-bad)]">
          {state.message}
        </p>
      ) : null}
      <input type="hidden" name="next" value={next} />
      <AdminInput label="Email" name="email" type="email" autoComplete="username" required defaultValue={state?.status === "error" ? state.values?.email : undefined} error={errors.email} />
      <AdminInput label="Password" name="password" type="password" autoComplete="current-password" required error={errors.password} />
      <label className="flex min-h-10 items-center gap-2.5 text-sm text-[var(--cr-muted)]">
        <input type="checkbox" name="remember" defaultChecked className="size-4 accent-[var(--cr-accent)]" /> Keep me signed in on this device
      </label>
      <AdminButton type="submit" tone="primary" disabled={pending} className="w-full">
        {pending ? "Signing in…" : "Sign in to the Control Room"}
      </AdminButton>
      <p className="text-xs leading-5 text-[var(--cr-faint)]">For SONORA administrators. It uses your SONORA account.</p>
    </form>
  );
}
