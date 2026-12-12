import type { ReactNode } from "react";

/**
 * Sign-in and sign-up pages. They have no site header, so nothing competes
 * with the form. The pages are a design preview: there are no accounts yet.
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main id="main" className="clip-x min-h-dvh">
      {children}
    </main>
  );
}
