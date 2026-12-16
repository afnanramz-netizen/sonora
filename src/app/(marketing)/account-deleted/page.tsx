import type { Metadata } from "next";
import Link from "next/link";

import { Container } from "@/components/layout/container";
import { buttonClasses } from "@/components/ui/button";
import { ClearDeviceData } from "@/features/account/components/clear-device-data";
import { publicPage } from "@/lib/seo/metadata";

export const metadata: Metadata = publicPage({ title: "Account deleted", path: "/account-deleted", listed: false });

/** Where a person lands after deleting their account. Public on purpose: they are signed out by now. */
export default function AccountDeletedPage() {
  return (
    <Container className="py-24 sm:py-32">
      <ClearDeviceData />
      <div className="max-w-xl">
        <h1 className="font-display text-4xl leading-tight text-ink sm:text-5xl">Your account has been deleted</h1>
        <p className="mt-6 text-base leading-7 text-ink-muted">
          Your profile, library, messages, files and rooms are gone, and you have been signed out. The saved play queue and recent
          searches on this device were cleared too. Thank you for trying SONORA.
        </p>
        <p className="mt-4 text-base leading-7 text-ink-muted">
          If something is missing from what you expected, or you did not mean to do this, there is nothing we can restore, but you can write to us from the{" "}
          <Link href="/contact" className="font-semibold text-accent-text underline underline-offset-2">contact page</Link>.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/" className={buttonClasses({ size: "lg" })}>
            Back to the home page
          </Link>
          <Link href="/signup" className={buttonClasses({ variant: "secondary", size: "lg" })}>
            Create a new account
          </Link>
        </div>
      </div>
    </Container>
  );
}
