"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { DeleteAccountDialog } from "./delete-account-dialog";
import { DownloadDataButton } from "./download-data-button";

/** Settings, Account: "Your data" (download) and the danger zone (delete). */
export function YourDataPanel() {
  return (
    <div className="space-y-3">
      <p className="text-sm leading-6 text-ink-muted">
        One file with everything SONORA holds about you: your account, profile, library, rooms, messages, listening record,
        notifications and the reports you made. Other people appear only by username, and what they wrote is not included.
        You can download it three times an hour. See the <Link href="/privacy" className="font-semibold text-accent-text underline underline-offset-2">Privacy Policy</Link>.
      </p>
      <DownloadDataButton />
    </div>
  );
}

export function DeleteAccountPanel({ username }: { username: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-3">
      <p className="text-sm leading-6 text-ink-muted">
        Deleting your account is permanent. It removes your profile, library, friends, messages and files, every room you host, and
        your direct conversations for both people. You will be asked for your password.
      </p>
      <Button variant="danger" onClick={() => setOpen(true)}>
        <Trash2 className="size-4" aria-hidden="true" /> Delete account…
      </Button>
      <DeleteAccountDialog open={open} onClose={() => setOpen(false)} username={username} />
    </div>
  );
}
