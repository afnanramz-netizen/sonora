"use client";

import { Download } from "lucide-react";
import { useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";

/**
 * "Download my data": asks the server for the file, then saves it from this page, so an error (the
 * three-an-hour limit, a server that has not had the update yet) can be shown here instead of replacing the page.
 */
export function DownloadDataButton() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/v1/account/export", { method: "POST", credentials: "same-origin" });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(body?.error?.message ?? "Your data could not be prepared. Try again in a moment.");
        return;
      }
      const blob = await response.blob();
      const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "sonora-my-data.json";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast({ title: "Your data is ready", description: "The file was saved to your downloads.", tone: "success" });
    } catch {
      setError("Your data could not be downloaded. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <Button variant="secondary" onClick={download} disabled={busy} aria-busy={busy}>
        <Download className="size-4" aria-hidden="true" /> {busy ? "Preparing…" : "Download my data"}
      </Button>
      {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
    </div>
  );
}
