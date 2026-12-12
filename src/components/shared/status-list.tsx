import { Check, Clock } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { PendingEntry, StatusEntry } from "@/config/foundation-status";

export function ReadyList({ entries }: { entries: readonly StatusEntry[] }) {
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {entries.map((entry) => (
        <li
          key={entry.id}
          className="flex gap-3 rounded-card border border-border bg-surface p-4 shadow-card"
        >
          <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-success/15 text-success">
            <Check className="size-3.5" aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-sm font-semibold">
              {entry.title}
              <span className="sr-only"> (ready)</span>
            </h3>
            <p className="mt-1 text-sm leading-6 text-ink-muted">
              {entry.description}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function PendingList({ entries }: { entries: readonly PendingEntry[] }) {
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-card border border-border bg-surface">
      {entries.map((entry) => (
        <li
          key={entry.id}
          className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex gap-3">
            <Clock
              className="mt-0.5 size-4 shrink-0 text-ink-faint"
              aria-hidden="true"
            />
            <div>
              <h3 className="text-sm font-medium">{entry.title}</h3>
              <p className="mt-0.5 text-sm text-ink-muted">{entry.description}</p>
            </div>
          </div>
          <Badge tone="pending" className="self-start sm:self-center">
            Phase {entry.phase} · Not started
          </Badge>
        </li>
      ))}
    </ul>
  );
}
