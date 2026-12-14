"use client";

import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { COVER_ACCEPT, CoverImageError, prepareCoverBlob } from "@/lib/rooms/cover-client";
import type { ActionResult } from "@/types/result";

/** "Change cover" and "Remove" for your own profile. The picture is shrunk and re-saved in the browser first, then checked again by the server. */
export function CoverControls({ hasCover }: { hasCover: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);

  const finish = (result: ActionResult<unknown>, done: string) => {
    if (result.ok) {
      toast({ title: done, tone: "success" });
      router.refresh();
    } else {
      toast({ title: "The cover was not changed", description: result.error.message, tone: "warning" });
    }
  };

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setBusy("upload");
    try {
      const blob = await prepareCoverBlob(file);
      const form = new FormData();
      form.set("file", blob, "cover");
      const response = await fetch("/api/v1/profiles/me/cover", { method: "POST", body: form });
      finish((await response.json()) as ActionResult<unknown>, "Cover updated");
    } catch (error) {
      toast({
        title: "The cover was not changed",
        description: error instanceof CoverImageError ? error.message : "SONORA could not reach its server. Check your connection and try again.",
        tone: "warning",
      });
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  };

  const remove = async () => {
    setBusy("remove");
    try {
      const response = await fetch("/api/v1/profiles/me/cover", { method: "DELETE" });
      finish((await response.json()) as ActionResult<unknown>, "Cover removed");
    } catch {
      toast({ title: "The cover was not changed", description: "SONORA could not reach its server. Check your connection and try again.", tone: "warning" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input ref={input} type="file" accept={COVER_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose a cover picture" onChange={(event) => void choose(event.target.files?.[0])} />
      <Button size="sm" variant="secondary" disabled={busy !== null} onClick={() => input.current?.click()}>
        {busy === "upload" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <ImagePlus className="size-4" aria-hidden="true" />}
        {hasCover ? "Change cover" : "Add a cover"}
      </Button>
      {hasCover ? (
        <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void remove()}>
          {busy === "remove" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Trash2 className="size-4" aria-hidden="true" />} Remove
        </Button>
      ) : null}
    </div>
  );
}
