"use client";

import { Download } from "lucide-react";
import { useRef, useState } from "react";

import { AdminButton } from "../../components/primitives";
import { formatNumber } from "../../overview/format";
import { userFiltersQuery, type UserFilters } from "../filters";

const EXPORT_CAP = 5000;

/**
 * "Export CSV": asks the server for the people the filters match (the same filters as the list), as a file. It is a POST,
 * so another website cannot make an administrator's browser trigger an export, and the server writes the audit entry.
 * The file never contains a password, a token or anything from signing in.
 */
export function ExportButton({ filters, total }: { filters: UserFilters; total: number }) {
  const [state, setState] = useState<"idle" | "working" | "done" | "failed">("idle");
  const [message, setMessage] = useState("");
  const controller = useRef<AbortController | null>(null);

  const run = async () => {
    setState("working");
    setMessage("");
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    const timer = window.setTimeout(() => abort.abort(), 30_000);
    try {
      // The page's own filters, as form fields (the server checks them again).
      const body = new URLSearchParams(userFiltersQuery(filters, { page: 1, size: 25 }));
      const response = await fetch("/api/v1/admin/users/export", { method: "POST", body, signal: abort.signal, cache: "no-store" });
      if (!response.ok) {
        const failure = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        throw new Error(failure?.error?.message ?? "The export could not be made.");
      }
      const rows = Number(response.headers.get("X-Export-Rows") ?? "0");
      const capped = response.headers.get("X-Export-Capped") === "true";
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "sonora-members.csv";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setState("done");
      setMessage(`${formatNumber(rows)} ${rows === 1 ? "person" : "people"} exported${capped ? ` (the first ${formatNumber(EXPORT_CAP)}; narrow the filters for the rest)` : ""}.`);
    } catch (error) {
      setState("failed");
      setMessage(abort.signal.aborted ? "The export took too long. Try again, or narrow the filters." : error instanceof Error ? error.message : "The export could not be made.");
    } finally {
      window.clearTimeout(timer);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1.5">
      <AdminButton tone="secondary" onClick={() => void run()} disabled={state === "working" || total === 0} title="Exports the people the filters match, as a CSV file. The export is recorded in the audit log.">
        <Download className="size-4" aria-hidden="true" /> {state === "working" ? "Preparing…" : "Export CSV"}
      </AdminButton>
      <p className="max-w-64 text-right text-xs text-[var(--cr-faint)]" role="status">
        {message || (total > EXPORT_CAP ? `Only the first ${formatNumber(EXPORT_CAP)} of ${formatNumber(total)} can be exported at once.` : "Follows the filters below. Recorded in the audit log.")}
      </p>
    </div>
  );
}
