"use client";

import { Mail, User } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { firstErrors, signupFormSchema } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

import { PasswordField } from "./password-field";
import { SocialButtons } from "./social-buttons";

/**
 * Sign-up form. Same idea as the sign-in form: real validation, demo outcome.
 * The password you type is never stored or sent.
 */
export function SignupForm() {
  const router = useRouter();
  const toast = useToast();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    const result = parseInput(signupFormSchema, {
      name: form.get("name"),
      email: form.get("email"),
      password: form.get("password"),
      confirmPassword: form.get("confirmPassword"),
      acceptTerms: form.get("acceptTerms") === "on",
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
      title: "Demo account created",
      description: "Nothing was saved. Opening the demo dashboard.",
      tone: "success",
    });
    router.push("/dashboard");
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <TextField
        label="Display name"
        name="name"
        autoComplete="name"
        placeholder="Alex Rivera"
        icon={<User className="size-[18px]" />}
        error={errors.name}
      />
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
        autoComplete="new-password"
        placeholder="At least 8 characters"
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
            I agree to the terms and privacy notice. <span className="text-ink-faint">(Placeholder: the real documents are written before launch.)</span>
          </span>
        </label>
        {errors.acceptTerms ? (
          <p id="terms-error" role="alert" className="mt-1 text-sm font-medium text-danger">
            {errors.acceptTerms}
          </p>
        ) : null}
      </div>

      <Button type="submit" fullWidth size="lg" disabled={submitting}>
        {submitting ? "Opening demo…" : "Create account"}
      </Button>

      <SocialButtons />
    </form>
  );
}
