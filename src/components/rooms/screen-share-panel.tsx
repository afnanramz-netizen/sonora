import { MonitorOff, MonitorUp } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";

/**
 * The room's screen-share area. In Phase 2 it is a drawn mock-up: starting a
 * "share" shows a made-up window and captures nothing from your screen.
 * Real screen sharing (browser capture + LiveKit) comes in a later phase.
 */
export function ScreenSharePanel({
  sharing,
  onStart,
  onStop,
}: {
  sharing: boolean;
  onStart: () => void;
  onStop: () => void;
}) {
  return (
    <GlassCard as="section" aria-labelledby="share-heading" padded>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="share-heading" className="text-lg font-bold text-ink">
            Screen share
          </h2>
          <p className="mt-0.5 text-sm text-ink-muted">
            {sharing ? "You are sharing a sample window." : "Nobody is sharing right now."}
          </p>
        </div>
        <Badge tone="demo">Demo · nothing is captured</Badge>
      </div>

      <div className="mt-5 overflow-hidden rounded-[1.1rem] border border-border bg-canvas-2">
        {sharing ? (
          <div className="aspect-video p-3 sm:p-4" role="img" aria-label="A drawn sample of a shared screen, not your real screen">
            <div className="flex size-full flex-col overflow-hidden rounded-xl border border-border-strong bg-surface">
              <div className="flex items-center gap-1.5 border-b border-border px-3 py-2">
                <span className="size-2 rounded-full bg-danger/70" />
                <span className="size-2 rounded-full bg-warning/70" />
                <span className="size-2 rounded-full bg-success/70" />
                <span className="ml-3 h-2 w-24 rounded-full bg-ink/10" />
              </div>
              <div className="grid flex-1 grid-cols-[28%_1fr] gap-3 p-3">
                <div className="space-y-2">
                  {[70, 55, 80, 45, 62].map((width, index) => (
                    <div key={index} className="h-2.5 rounded-full bg-ink/10" style={{ width: `${width}%` }} />
                  ))}
                </div>
                <div className="space-y-3">
                  <div className="h-[42%] rounded-lg bg-[image:var(--btn-bg)] opacity-60" />
                  <div className="grid grid-cols-3 gap-2">
                    <div className="h-10 rounded-md bg-ink/10" />
                    <div className="h-10 rounded-md bg-ink/10" />
                    <div className="h-10 rounded-md bg-ink/10" />
                  </div>
                  <div className="h-2.5 w-4/5 rounded-full bg-ink/10" />
                  <div className="h-2.5 w-3/5 rounded-full bg-ink/10" />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex aspect-video flex-col items-center justify-center gap-3 px-6 text-center">
            <span className="flex size-12 items-center justify-center rounded-full border border-border-strong bg-ink/5 text-accent-text" aria-hidden="true">
              <MonitorUp className="size-5" />
            </span>
            <p className="max-w-xs text-sm text-ink-muted">
              When someone shares their screen, it appears here for everyone in the room.
            </p>
          </div>
        )}
      </div>

      <div className="mt-4 flex justify-end">
        {sharing ? (
          <Button variant="danger" size="sm" onClick={onStop}>
            <MonitorOff className="size-4" aria-hidden="true" /> Stop demo share
          </Button>
        ) : (
          <Button variant="secondary" size="sm" onClick={onStart}>
            <MonitorUp className="size-4" aria-hidden="true" /> Start a demo share
          </Button>
        )}
      </div>
    </GlassCard>
  );
}
