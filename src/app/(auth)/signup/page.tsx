import type { Metadata } from "next";
import Link from "next/link";

import { isSupabaseConfigured } from "@/config/env.public";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { SignupForm } from "@/features/auth/components/signup-form";

export const metadata: Metadata = { title: "Create your account" };

export default function SignupPage() {
  return (
    <AuthShell
      title="Join SONORA"
      subtitle="Create rooms, share music and stay close to your people."
      scene="ribbon"
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-semibold text-accent-text underline-offset-4 hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <SignupForm configured={isSupabaseConfigured()} />
    </AuthShell>
  );
}
