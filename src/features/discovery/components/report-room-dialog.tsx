"use client";

import { Flag } from "lucide-react";
import { useState, useTransition } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { Modal } from "@/components/ui/modal";
import { RadioGroup } from "@/components/ui/radio-group";
import { TextArea } from "@/components/ui/text-area";
import { REPORT_DETAILS_MAX, REPORT_REASONS, type ReportReason } from "@/lib/rooms/settings";

import { reportRoomAction } from "../actions";
import { attempt } from "@/lib/actions/attempt";

/**
 * "Report this room": pick why, add a few words if you like, send. The host and
 * moderators see the reason and your words, never your name. You can report a room
 * once at a time. Nothing happens to the room automatically: a person reads it.
 */
export function ReportRoomDialog({ open, onClose, roomId, roomName }: { open: boolean; onClose: () => void; roomId: string; roomName: string }) {
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [error, setError] = useState<string | null>(null);

  function close() {
    if (pending) return;
    setError(null);
    onClose();
  }

  function send() {
    if (!reason) {
      setError("Choose why you are reporting this room.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await attempt(() => reportRoomAction({ roomId, reason, details }));
      if (!result.ok) {
        setError(result.error.fieldErrors?.details?.[0] ?? result.error.message);
        return;
      }
      toast({ title: "Report sent", description: "Thank you. The room's host and moderators can read it, without your name.", tone: "success" });
      setReason(null);
      setDetails("");
      onClose();
    });
  }

  return (
    <Modal open={open} onClose={close} title={`Report ${roomName}`} description="Tell us what is wrong. A person reads every report; nothing happens to the room by itself." size="md">
      <div className="space-y-5">
        <RadioGroup legend="Why are you reporting it?" value={reason ?? ""} onChange={(value) => setReason(value as ReportReason)} options={REPORT_REASONS.map((r) => ({ value: r.value, label: r.label, description: r.hint }))} />
        <TextArea
          label="A few words (optional)"
          name="report-details"
          value={details}
          onChange={(event) => setDetails(event.target.value)}
          rows={3}
          maxLength={REPORT_DETAILS_MAX + 40}
          counter={{ used: details.length, limit: REPORT_DETAILS_MAX }}
          placeholder="What did you see?"
        />
        {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button variant="danger" disabled={pending} onClick={send}>
            <Flag className="size-4" aria-hidden="true" /> {pending ? "Sending…" : "Send report"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
