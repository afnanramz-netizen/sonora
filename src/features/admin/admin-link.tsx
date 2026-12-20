"use client";

import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, type ReactNode } from "react";

/**
 * The way into the Control Room from inside SONORA. It is drawn only for an
 * administrator, as decided on the server. Hiding it is tidiness, not security:
 * the Control Room checks for itself, and so does the database.
 */
const AdminContext = createContext(false);

export function AdminAccessProvider({ isAdmin, children }: { isAdmin: boolean; children: ReactNode }) {
  return <AdminContext.Provider value={isAdmin}>{children}</AdminContext.Provider>;
}

export function AdminLink({ className, onClick, iconClassName }: { className: string; iconClassName: string; onClick?: () => void }) {
  if (!useContext(AdminContext)) return null;
  return (
    <Link href="/admin/dashboard" onClick={onClick} className={className}>
      <ShieldCheck className={iconClassName} aria-hidden="true" />
      Control Room
    </Link>
  );
}
