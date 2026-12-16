import { Suspense } from "react";

import { Button } from "@/components/ui/button";
import { getViewer } from "@/lib/auth/session";

/**
 * The two buttons under the hero headline and in the closing panel. A visitor sees "Create your account" and "Sign in"; someone who is
 * already signed in sees "Open SONORA" and "Your rooms". The page is built ahead of time, so it starts with the visitor's buttons and the
 * signed-in buttons replace them once the server has read the cookies (a signed-in person is never shown "Create your account" for long).
 */
function GuestActions({ first }: { first: string }) {
  return (
    <>
      <Button href="/signup" size="lg" data-magnetic="">
        {first}
      </Button>
      <Button href="/login" variant="secondary" size="lg" data-magnetic="">
        Sign in
      </Button>
    </>
  );
}

async function MemberOrGuestActions({ first }: { first: string }) {
  const viewer = await getViewer();
  if (!viewer) return <GuestActions first={first} />;
  return (
    <>
      <Button href="/dashboard" size="lg" data-magnetic="">
        Open SONORA
      </Button>
      <Button href="/rooms" variant="secondary" size="lg" data-magnetic="">
        Your rooms
      </Button>
    </>
  );
}

export function LandingActions({ first = "Create your account" }: { first?: string }) {
  return (
    <Suspense fallback={<GuestActions first={first} />}>
      <MemberOrGuestActions first={first} />
    </Suspense>
  );
}
