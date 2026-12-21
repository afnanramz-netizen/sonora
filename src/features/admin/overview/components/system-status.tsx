"use client";

import { RefreshCw } from "lucide-react";

import { cn } from "@/lib/utils/cn";

import { AdminBadge, AdminButton, AdminCard, type BadgeTone } from "../../components/primitives";
import type { HealthReport, Loaded, ServiceHealth, ServiceState } from "../types";
import type { PulseStatus } from "../use-admin-pulse";

const WORDS: Record<ServiceState, string> = {
  operational: "Operational",
  degraded: "Degraded",
  disconnected: "Disconnected",
  not_configured: "Not configured",
  checking: "Checking…",
  unknown: "Unknown",
};
const TONE: Record<ServiceState, BadgeTone> = { operational: "ok", degraded: "warn", disconnected: "bad", not_configured: "neutral", checking: "neutral", unknown: "neutral" };
const DOT: Record<ServiceState, string> = { operational: "ok", degraded: "warn", disconnected: "bad", not_configured: "", checking: "", unknown: "" };

const ORDER: ServiceHealth["id"][] = ["supabase", "database", "auth", "storage", "realtime", "youtube", "spotify"];
const NAMES: Record<ServiceHealth["id"], string> = { supabase: "Supabase", database: "Database", auth: "Authentication", storage: "Storage", realtime: "Realtime", youtube: "YouTube", spotify: "Spotify" };

/** The page's own Realtime connection is a real test of Realtime: it is "operational" only while the channel is joined. */
export function realtimeService(pulse: PulseStatus): ServiceHealth {
  if (pulse === "live") return { id: "realtime", name: NAMES.realtime, state: "operational", detail: "This page has joined its live channel and receives updates as they happen.", latencyMs: null };
  if (pulse === "connecting") return { id: "realtime", name: NAMES.realtime, state: "checking", detail: "Joining the live channel…", latencyMs: null };
  return { id: "realtime", name: NAMES.realtime, state: "disconnected", detail: "This page could not join the live channel. It asks for new numbers every 30 seconds instead.", latencyMs: null };
}

/** The services as they were last verified. A service is shown as operational only if a real request to it just succeeded. */
export function mergeServices(report: HealthReport | null, pulse: PulseStatus): ServiceHealth[] {
  const byId = new Map<ServiceHealth["id"], ServiceHealth>(report?.services.map((s) => [s.id, s]) ?? []);
  byId.set("realtime", realtimeService(pulse));
  return ORDER.map((id) => byId.get(id) ?? { id, name: NAMES[id], state: "checking" as const, detail: "Checking…", latencyMs: null });
}

export function SystemStatus({ result, checking, pulse, onRecheck }: { result: Loaded<HealthReport> | null; checking: boolean; pulse: PulseStatus; onRecheck: () => void }) {
  const report = result?.ok ? result.data : null;
  const services = mergeServices(report, pulse);
  const waiting = services.filter((s) => s.state === "checking").length;
  const trouble = services.filter((s) => s.state === "degraded" || s.state === "disconnected").length;
  const summary =
    result && !result.ok
      ? "The service checks could not be run."
      : waiting > 0
        ? "Checking the services…"
        : trouble > 0
          ? `${trouble} ${trouble === 1 ? "service needs" : "services need"} attention`
          : services.every((s) => s.state === "operational" || s.state === "not_configured")
            ? "Every configured service is operational"
            : "Status unknown";
  return (
    <AdminCard
      title="System Status"
      className="min-w-0"
      action={
        <AdminButton tone="ghost" data-size="sm" onClick={onRecheck} disabled={checking} aria-label="Check the services again">
          <RefreshCw className={cn("size-3.5", checking && "cr-spin")} aria-hidden="true" /> Re-check
        </AdminButton>
      }
    >
      <p className="mb-3 flex items-center gap-2 text-sm text-[var(--cr-muted)]" role="status">
        <span className="cr-dot" data-tone={trouble > 0 ? "warn" : waiting > 0 ? "" : "ok"} aria-hidden="true" />
        {summary}
        {report ? (
          <span className="ml-auto text-xs text-[var(--cr-faint)]">
            Checked <time dateTime={report.checkedAt}>{new Date(report.checkedAt).toISOString().slice(11, 19)} UTC</time>
          </span>
        ) : null}
      </p>
      {result && !result.ok ? <p className="mb-3 text-xs text-[var(--cr-warn)]">{result.reason}</p> : null}
      <ul className="divide-y divide-[var(--cr-line)]">
        {services.map((service) => (
          <li key={service.id} className="flex items-start justify-between gap-3 py-2.5">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="cr-dot mt-1.5" data-tone={DOT[service.state]} aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-medium">
                  {service.name}
                  {service.latencyMs !== null ? <span className="cr-num ml-2 text-xs font-normal text-[var(--cr-faint)]">{service.latencyMs} ms</span> : null}
                </p>
                <p className="text-xs leading-5 text-[var(--cr-faint)]">{service.state === "checking" && !checking && waiting > 0 && result === null ? "Checking…" : service.detail}</p>
              </div>
            </div>
            <AdminBadge tone={TONE[service.state]}>{WORDS[service.state]}</AdminBadge>
          </li>
        ))}
      </ul>
    </AdminCard>
  );
}
