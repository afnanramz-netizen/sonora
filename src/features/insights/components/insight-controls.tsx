"use client";

import { Globe, Loader2, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils/cn";
import { PRESET_LABEL, rangeSearch } from "@/lib/insights/ranges";
import { RANGE_PRESETS, type InsightsRange } from "@/lib/insights/types";

import { clearListeningHistoryAction, setTimeZoneAction } from "../actions";
import { attempt } from "@/lib/actions/attempt";

/** The range choices as plain links (they work without scripts), plus a custom pair of dates. */
export function RangePicker({ range, today }: { range: InsightsRange; today: string }) {
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <nav aria-label="Time range" className="glass flex w-fit max-w-full flex-wrap gap-1 rounded-3xl p-1">
        {RANGE_PRESETS.map((preset) => {
          const selected = range.preset === preset;
          return (
            <Link
              key={preset}
              href={`/insights?range=${preset}`}
              aria-current={selected ? "true" : undefined}
              className={cn("rounded-full px-4 py-2 text-sm font-semibold transition-colors", selected ? "bg-ink/12 text-ink shadow-[inset_0_1px_0_var(--glass-highlight)]" : "text-ink-muted hover:bg-ink/5 hover:text-ink")}
            >
              {PRESET_LABEL[preset]}
            </Link>
          );
        })}
      </nav>
      <form action="/insights" method="get" className="flex flex-wrap items-end gap-2" aria-label="Choose your own dates">
        <label className="text-xs font-semibold text-ink-faint">
          From
          <input type="date" name="from" defaultValue={range.from} max={today} required className="mt-1 block rounded-control border border-control-edge bg-ink/5 px-3 py-2 text-sm text-ink" />
        </label>
        <label className="text-xs font-semibold text-ink-faint">
          To
          <input type="date" name="to" defaultValue={range.to} max={today} required className="mt-1 block rounded-control border border-control-edge bg-ink/5 px-3 py-2 text-sm text-ink" />
        </label>
        <Button type="submit" size="sm" variant={range.preset === "custom" ? "primary" : "secondary"}>
          Show
        </Button>
      </form>
    </div>
  );
}

/**
 * Days, streaks and "night" are counted in your own time zone. The first visit
 * saves this device's zone for you (a display preference, nothing private); after
 * that it only offers to switch if this device is somewhere else.
 */
export function TimeZoneNote({ storedZone, effectiveZone }: { storedZone: string | null; effectiveZone: string }) {
  const router = useRouter();
  const toast = useToast();
  const savedOnce = useRef(false);
  const [busy, setBusy] = useState(false);
  const [device, setDevice] = useState<string | null>(null);

  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone) return;
    const timer = window.setTimeout(() => {
      setDevice(zone);
      if (storedZone === null && !savedOnce.current) {
        savedOnce.current = true;
        void setTimeZoneAction({ zone }).then((result) => {
          if (result.ok) router.refresh();
        });
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [storedZone, router]);

  const differs = device !== null && storedZone !== null && device !== storedZone;
  const use = async () => {
    if (!device) return;
    setBusy(true);
    const result = await attempt(() => setTimeZoneAction({ zone: device }));
    setBusy(false);
    if (!result.ok) {
      toast({ title: "Your time zone was not changed", description: result.error.message, tone: "warning" });
      return;
    }
    toast({ title: "Time zone updated", tone: "success" });
    router.refresh();
  };

  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-ink-faint">
      <Globe className="size-3.5" aria-hidden="true" /> Days are counted in {effectiveZone.replace(/_/g, " ")}.
      {differs ? (
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void use()}>
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null} Use this device&apos;s zone ({device})
        </Button>
      ) : null}
    </p>
  );
}

/** Erases your own listening record, after asking. */
export function ClearHistory({ hasHistory }: { hasHistory: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const clear = async () => {
    setBusy(true);
    const result = await attempt(() => clearListeningHistoryAction());
    setBusy(false);
    setOpen(false);
    if (!result.ok) {
      toast({ title: "Your history was not cleared", description: result.error.message, tone: "warning" });
      return;
    }
    toast({ title: "Listening history cleared", description: "Counting starts again from your next listen.", tone: "success" });
    router.refresh();
  };

  return (
    <>
      <Button size="sm" variant="ghost" disabled={!hasHistory} onClick={() => setOpen(true)} className="text-ink-faint hover:text-danger">
        <Trash2 className="size-4" aria-hidden="true" /> Clear my listening history
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Clear your listening history?"
        description="This erases every listening session, day, song and companion SONORA has counted for you. Nobody else's record changes. It cannot be undone, and counting starts again from your next listen."
        confirmLabel="Clear it"
        busyLabel="Clearing…"
        busy={busy}
        onConfirm={() => void clear()}
      />
    </>
  );
}

export { rangeSearch };
