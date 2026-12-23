import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { signOutAction } from "@/features/auth/actions";
import { getRestriction } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Account restricted", robots: { index: false, follow: false } };

/** What a suspended or deactivated person sees instead of SONORA. It says what is true and offers the one thing they can do. */
async function Notice() {
  const restriction = await getRestriction();
  // Someone who is not restricted (or not signed in) has no business here.
  if (!restriction) redirect("/dashboard");
  const until = restriction.until ? new Date(restriction.until) : null;
  return (
    <main id="main" className="mx-auto grid min-h-dvh w-full max-w-lg place-items-center px-6 py-16">
      <div className="w-full rounded-3xl border border-border bg-surface p-8 shadow-sm">
        <p className="text-xs font-semibold tracking-[0.2em] uppercase text-ink-muted">SONORA</p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">{restriction.state === "suspended" ? "Your account is suspended" : "Your account is deactivated"}</h1>
        <p className="mt-3 text-sm leading-6 text-ink-muted">
          {restriction.state === "suspended" ? (
            <>
              You cannot use SONORA for now.{" "}
              {until ? (
                <>
                  The suspension ends on{" "}
                  <time dateTime={until.toISOString()} className="font-medium text-ink">
                    {until.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })} (UTC)
                  </time>
                  , and your account will work again by itself.
                </>
              ) : null}
            </>
          ) : (
            <>You cannot use SONORA. Nothing of yours has been deleted.</>
          )}{" "}
          If you think this is a mistake, write to the people who run SONORA through the contact page.
        </p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <form action={signOutAction}>
            <button type="submit" className="inline-flex min-h-11 items-center rounded-full border border-border-strong px-5 text-sm font-semibold hover:bg-surface-raised">
              Sign out
            </button>
          </form>
          <a href="/contact" className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium text-ink-muted underline underline-offset-4">
            Contact
          </a>
        </div>
      </div>
    </main>
  );
}

export default function AccountRestrictedPage() {
  return (
    <Suspense fallback={null}>
      <Notice />
    </Suspense>
  );
}
