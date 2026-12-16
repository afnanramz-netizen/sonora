import type { Metadata } from "next";
import Link from "next/link";

import { isSupabaseConfigured } from "@/config/env.public";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { SignupForm } from "@/features/auth/components/signup-form";
import { publicPage } from "@/lib/seo/metadata";

export const metadata: Metadata = publicPage({
  title: "Create your account",
  path: "/signup",
  description: "Create a SONORA account to open listening rooms with friends, queue music from YouTube and Spotify, talk and message each other.",
});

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
