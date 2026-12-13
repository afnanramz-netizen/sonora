"use client";

import { Inbox } from "lucide-react";

import { Button } from "@/components/ui/button";

import { ResendVerification } from "./resend-verification";

/**
 * Shown after sign-up. The account is NOT usable yet: the address has to be
 * confirmed through the emailed link first. The wording is the same whether the
 * address is new or already registered, so it never reveals who has an account.
 */
export function VerificationPending({ email, onBack }: { email: string; onBack: () => void }) {
  return (
    <div className="space-y-6" aria-live="polite">
      <div className="flex size-14 items-center justify-center rounded-full border border-accent/40 bg-accent/10 text-accent-text">
        <Inbox className="size-6" aria-hidden="true" />
      </div>
      <div className="space-y-3">
        <h2 className="text-xl font-bold text-ink">Check your email</h2>
        <p className="text-base leading-7 text-ink-muted">
          If <span className="font-semibold break-all text-ink">{email}</span> can be used for a new
          account, we have sent a confirmation link to it. Open the link to finish setting up
          SONORA, then sign in.
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm leading-6 text-ink-muted">
          <li>It can take a minute or two to arrive. Look in spam or junk too.</li>
          <li>The link works once and expires after a while.</li>
          <li>Already confirmed? You can sign in now.</li>
        </ul>
      </div>
      <ResendVerification email={email} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button href="/login" fullWidth>
          Go to sign in
        </Button>
        <Button variant="ghost" fullWidth onClick={onBack}>
          Use a different email
        </Button>
      </div>
    </div>
  );
}
