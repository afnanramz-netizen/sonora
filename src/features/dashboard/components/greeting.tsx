"use client";

import { useSyncExternalStore } from "react";

import { useViewer } from "@/components/providers/auth-provider";
import { greetingForHour } from "@/lib/format";

const noopSubscribe = () => () => {};

/**
 * "Good evening, Alex". The time of day is the visitor's own clock, so it is
 * only known in the browser; the server sends a neutral "Welcome back" first.
 */
export function Greeting() {
  const greeting = useSyncExternalStore(
    noopSubscribe,
    () => greetingForHour(new Date().getHours()),
    () => "Welcome back",
  );
  const { viewer } = useViewer();
  const name = viewer.profile.displayName;
  const firstName = name.split(" ")[0] ?? name;

  return (
    <>
      {greeting}, <span className="text-chrome pr-1">{firstName}</span>
    </>
  );
}
