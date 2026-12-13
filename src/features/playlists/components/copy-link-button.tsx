"use client";

import { Link2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/providers/toast-provider";

/** The address of a playlist on this site. Read only when asked for, never while rendering. */
export function playlistUrl(playlistId: string): string {
  return `${window.location.origin}/playlists/${playlistId}`;
}

/** Copies a playlist's link. Whoever opens it must be signed in to SONORA. */
export function CopyLinkButton({ playlistId, label = "Copy link" }: { playlistId: string; label?: string }) {
  const toast = useToast();

  async function copy() {
    try {
      await navigator.clipboard.writeText(playlistUrl(playlistId));
      toast({ title: "Link copied", description: "Anyone signed in to SONORA who has it can open the playlist.", tone: "success" });
    } catch {
      toast({
        title: "Could not copy the link",
        description: "Open the playlist and copy the address from your browser's address bar instead.",
        tone: "warning",
      });
    }
  }

  return (
    <Button variant="secondary" size="sm" onClick={() => void copy()}>
      <Link2 className="size-4" aria-hidden="true" /> {label}
    </Button>
  );
}
