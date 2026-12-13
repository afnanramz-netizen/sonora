import type { ReactNode } from "react";

/**
 * Sign-in, sign-up and password pages. They have no site header, so nothing
 * competes with the form. Signed-in visitors are redirected away from the
 * sign-in and sign-up pages by src/proxy.ts.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main id="main" className="clip-x min-h-dvh">
      {children}
    </main>
  );
}
