import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { isSupabaseConfigured } from "@/config/env.public";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { FormSkeleton } from "@/features/auth/components/form-skeleton";
import { LoginForm } from "@/features/auth/components/login-form";
import { safeNextPath } from "@/lib/auth/redirect";
import { publicPage } from "@/lib/seo/metadata";

export const metadata: Metadata = publicPage({ title: "Sign in", path: "/login", listed: false });

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Reads ?next= and ?error= (request-specific, so it sits inside Suspense). */
async function LoginFormWithParams({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const rawNext = first(params.next);
  // Only a same-site path is accepted; anything else is dropped.
  const next = rawNext ? safeNextPath(rawNext, "") || undefined : undefined;
  return (
    <LoginForm
      next={next}
      notice={first(params.error) === "link_expired" ? "link_expired" : undefined}
      configured={isSupabaseConfigured()}
    />
  );
}

export default function LoginPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to pick up where you left off."
      scene="headphones"
      footer={
        <>
          New to SONORA?{" "}
          <Link href="/signup" className="font-semibold text-accent-text underline-offset-4 hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <Suspense fallback={<FormSkeleton />}>
        <LoginFormWithParams searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}
