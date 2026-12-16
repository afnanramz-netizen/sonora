import type { Metadata } from "next";
import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { FormSkeleton } from "@/features/auth/components/form-skeleton";
import { ResetPasswordForm } from "@/features/auth/components/reset-password-form";
import { getAuthUser } from "@/lib/auth/session";
import { publicPage } from "@/lib/seo/metadata";

export const metadata: Metadata = publicPage({ title: "Choose a new password", path: "/reset-password", listed: false });

/**
 * The new-password form is shown only if the SERVER finds a valid session,
 * which exists only after the emailed reset link was verified (src/app/auth/confirm).
 * Nothing in the address bar or browser storage can unlock it.
 */
async function ResetGate() {
  const user = await getAuthUser();
  if (!user) {
    return (
      <div className="space-y-5">
        <FormAlert tone="danger">
          This reset link has expired, was already used, or was not opened in a valid way. Reset
          links work once and expire after a while.
        </FormAlert>
        <Button href="/forgot-password" fullWidth size="lg">
          Get a new reset link
        </Button>
      </div>
    );
  }
  return <ResetPasswordForm />;
}

export default function ResetPasswordPage() {
  return (
    <AuthShell
      title="Choose a new password"
      subtitle="Pick something you do not use anywhere else."
      scene="ribbon"
      footer={<>Your old password stops working as soon as you save.</>}
    >
      <Suspense fallback={<FormSkeleton />}>
        <ResetGate />
      </Suspense>
    </AuthShell>
  );
}
