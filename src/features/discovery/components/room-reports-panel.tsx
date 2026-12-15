"use client";

import { Flag } from "lucide-react";
import { useEffect, useState } from "react";

import { REPORT_REASONS } from "@/lib/rooms/settings";

import { listRoomReportsAction, type RoomReports } from "../actions";
import { RelativeTime } from "@/components/ui/relative-time";

const REASON_LABEL = Object.fromEntries(REPORT_REASONS.map((r) => [r.value, r.label]));

/**
 * What people reported about this room (its host reads it here). It shows the reason,
 * their words and when, never who sent it. Loaded when the settings open.
 */
export function RoomReportsPanel({ roomId }: { roomId: string }) {
  const [state, setState] = useState<{ phase: "loading" } | { phase: "ready"; reports: RoomReports } | { phase: "failed"; message: string }>({ phase: "loading" });

  useEffect(() => {
    let disposed = false;
    void listRoomReportsAction({ roomId }).then((result) => {
      if (disposed) return;
      setState(result.ok ? { phase: "ready", reports: result.data } : { phase: "failed", message: result.error.message });
    });
    return () => {
      disposed = true;
    };
  }, [roomId]);

  return (
    <section aria-labelledby="reports-heading" className="glass rounded-control p-4">
      <h3 id="reports-heading" className="flex items-center gap-2 text-sm font-semibold text-ink">
        <Flag className="size-4" aria-hidden="true" /> Reports about this room
      </h3>
      {state.phase === "loading" ? <p className="mt-2 text-xs text-ink-muted">Loading…</p> : null}
      {state.phase === "failed" ? <p className="mt-2 text-xs text-ink-muted">{state.message}</p> : null}
      {state.phase === "ready" ? (
        state.reports.items.length === 0 ? (
          <p className="mt-2 text-xs leading-5 text-ink-muted">Nobody has reported this room.</p>
        ) : (
          <>
            <p className="mt-2 text-xs leading-5 text-ink-muted">
              {state.reports.openCount} open. You see why and when, never who.
            </p>
            <ul className="mt-3 space-y-2">
              {state.reports.items.map((item) => (
                <li key={item.id} className="rounded-xl border border-border px-3 py-2 text-xs text-ink-muted">
                  <p className="font-semibold text-ink">
                    {REASON_LABEL[item.reason] ?? item.reason}
                    {item.status !== "open" ? <span className="ml-2 font-normal text-ink-faint">({item.status})</span> : null}
                  </p>
                  {item.details ? <p className="mt-1 leading-5 whitespace-pre-wrap">{item.details}</p> : null}
                  <p className="mt-1 text-ink-faint">
                    <RelativeTime iso={item.createdAt} />
                  </p>
                </li>
              ))}
            </ul>
          </>
        )
      ) : null}
    </section>
  );
}
