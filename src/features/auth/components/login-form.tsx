"use client";

import { Mail } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { firstErrors, loginFormSchema } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

import { PasswordField } from "./password-field";
import { SocialButtons } from "./social-buttons";

/**
 * Sign-in form. It validates what you type, then opens the demo dashboard.
 * Nothing is sent anywhere and no account is checked; real sign-in is Phase 4.
 */
export function LoginForm() {
  const router = useRouter();
  const toast = useToast();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const result = parseInput(loginFormSchema, {
      email: form.get("email"),
      password: form.get("password"),
      remember: form.get("remember") === "on",
    });

    if (!result.ok) {
      const found = firstErrors(result.error.fieldErrors);
      setErrors(found);
      // Move focus to the first field with a problem, so keyboard and screen-reader users land on it.
      const first = Object.keys(found)[0];
      const field = first ? element.elements.namedItem(first) : null;
      if (field instanceof HTMLElement) field.focus();
      return;
    }

    setErrors({});
    setSubmitting(true);
    toast({
      title: "Demo sign-in",
      description: "No account was checked. Opening the demo dashboard.",
      tone: "info",
    });
    router.push("/dashboard");
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <TextField
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        placeholder="you@example.com"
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
          <input type="checkbox" name="remember" className="sn-check" />
          Remember me
        </label>
        <button
          type="button"
          onClick={() =>
            toast({
              title: "Password reset is not built yet",
              description: "It arrives with real accounts in Phase 4.",
              tone: "info",
            })
          }
          className="min-h-11 text-sm font-semibold text-accent-text underline-offset-4 hover:underline"
        >
          Forgot password?
        </button>
      </div>

      <Button type="submit" fullWidth size="lg" disabled={submitting}>
        {submitting ? "Opening demo…" : "Sign in"}
      </Button>

      <SocialButtons />
    </form>
  );
}
