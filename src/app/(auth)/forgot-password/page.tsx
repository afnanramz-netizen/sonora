import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { isSupabaseConfigured } from "@/config/env.public";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { ForgotPasswordForm } from "@/features/auth/components/forgot-password-form";
import { FormSkeleton } from "@/features/auth/components/form-skeleton";
import { publicPage } from "@/lib/seo/metadata";

export const metadata: Metadata = publicPage({ title: "Reset your password", path: "/forgot-password", listed: false });

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function ForgotPasswordWithParams({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const error = Array.isArray(params.error) ? params.error[0] : params.error;
  return (
    <ForgotPasswordForm
      configured={isSupabaseConfigured()}
      notice={error === "link_expired" ? "link_expired" : undefined}
    />
  );
}

export default function ForgotPasswordPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <AuthShell
      title="Forgot your password?"
      subtitle="Enter the email you signed up with and we will send you a link to choose a new one."
      scene="headphones"
      footer={
        <>
          Remembered it?{" "}
          <Link href="/login" className="font-semibold text-accent-text underline-offset-4 hover:underline">
            Back to sign in
          </Link>
        </>
      }
    >
      <Suspense fallback={<FormSkeleton fields={1} />}>
        <ForgotPasswordWithParams searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
