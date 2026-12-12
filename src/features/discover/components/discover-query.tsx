"use client";

import { useSearchParams } from "next/navigation";

import { DiscoverView } from "./discover-view";

/** Reads `?q=` from the address and hands it to the page as the starting search. */
export function DiscoverQuery() {
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  return <DiscoverView key={q} initialQuery={q.slice(0, 80)} />;
}
