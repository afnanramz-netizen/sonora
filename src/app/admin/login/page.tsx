import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { ADMIN_HOME, safeAdminNext } from "@/features/admin/access";
import { AdminFreshStart } from "@/features/admin/components/admin-fresh-start";
import { AdminLoginForm } from "@/features/admin/components/admin-login-form";
import { AdminLoadingState } from "@/features/admin/components/primitives";
import { getAdminVisitor } from "@/features/admin/guard";

export const metadata: Metadata = { title: "Sign in" };

async function Door({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const next = safeAdminNext(Array.isArray(query.next) ? query.next[0] : query.next);
  const { visitor, user } = await getAdminVisitor();
  if (visitor.kind === "admin") redirect(next || ADMIN_HOME);
  return (
    <>
      {visitor.kind === "not_set_up" ? (
        <p role="status" className="mb-4 rounded-lg border border-[rgb(227_177_84/0.4)] px-3 py-2.5 text-sm leading-6 text-[var(--cr-warn)]">
          The Control Room is not set up on this server yet: database migration 24 has not been run.
        </p>
      ) : null}
      {visitor.kind === "not_admin" && user ? (
        <p role="status" className="mb-4 rounded-lg border border-[rgb(227_177_84/0.4)] px-3 py-2.5 text-sm leading-6 text-[var(--cr-warn)]">
          You are signed in to SONORA as <span className="font-semibold break-all">{user.email}</span>, which is not an administrator account. Sign in
          below with your administrator account.
        </p>
      ) : null}
      <AdminLoginForm next={next} />
    </>
  );
}

export default function AdminLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <main id="main" className="grid min-h-dvh place-items-center px-4 py-10">
      {/* Drops any page of a previous administrator that this tab still holds (see the component). */}
      <AdminFreshStart />
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center leading-tight">
          <p className="text-lg font-bold tracking-[0.3em]">SONORA</p>
          <p className="mt-1 text-xs font-semibold tracking-[0.4em] text-[var(--cr-accent-text)]">CONTROL ROOM</p>
          <h1 className="sr-only">Sign in to the SONORA Control Room</h1>
        </div>
        <div className="cr-card p-6">
          <Suspense fallback={<AdminLoadingState />}>
            <Door searchParams={searchParams} />
          </Suspense>
        </div>
        <p className="mt-4 text-center text-sm">
          <Link href="/" className="text-[var(--cr-muted)] underline-offset-4 hover:text-[var(--cr-text)] hover:underline">
            Back to SONORA
          </Link>
        </p>
      </div>
    </main>
  );
}
