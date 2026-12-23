"use client";

import { useEffect } from "react";

/** The attribute the Control Room's frame carries (admin-shell.tsx), so a leftover frame can be recognised. */
export const SHELL_MARKER = "data-cr-shell";

/** True when pages of the Control Room, that somebody else was looking at, are still in this tab's document. */
export function leftoverControlRoom(doc: Pick<Document, "querySelector">): boolean {
  return doc.querySelector(`[${SHELL_MARKER}]`) !== null;
}

/**
 * The Control Room's sign-in page is where one person's time here ends and another's begins. Next.js keeps pages you have
 * left mounted but hidden (up to three of them), so after a sign-out, an expired session or a revoked one, the previous
 * administrator's pages (their name and role, member e-mail addresses, notes) would still sit in this tab's document: hidden
 * from view, but readable by anything that runs in the page and carried into whatever the next person signs in as.
 * A full page load drops them all. This asks for one only when something was left over, so a normal visit never reloads.
 */
export function AdminFreshStart() {
  useEffect(() => {
    if (leftoverControlRoom(document)) window.location.reload();
  }, []);
  return null;
}
