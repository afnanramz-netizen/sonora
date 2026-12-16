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
import type { ActionResult } from "@/types/result";

/** What each reason means, worded for the thing being reported (the shared list's own hints are written for rooms). */
export const REPORT_HINTS = {
  person: {
    spam: "Advertising, repeated junk or an attempt to trick people.",
    inappropriate: "Sexual, graphic or otherwise unsuitable.",
    harassment: "They target, threaten or insult people.",
    hate: "They attack people for who they are.",
    illegal: "Something illegal, or sharing what is not theirs to share.",
    other: "Tell us what is wrong in a few words.",
  },
  message: {
    spam: "Advertising, repeated junk or something that tries to trick people.",
    inappropriate: "Sexual, graphic or otherwise unsuitable.",
    harassment: "It targets, threatens or insults someone.",
    hate: "It attacks people for who they are.",
    illegal: "Something illegal, or sharing what is not theirs to share.",
    other: "Tell us what is wrong in a few words.",
  },
} as const satisfies Record<"person" | "message", Record<ReportReason, string>>;

/**
 * "Report a person" and "Report a message": pick why, add a few words if you like, send. A person reads every report;
 * the person reported is not told who reported them, and nothing happens to them automatically. Which one it is
 * (and what it calls) is decided by the caller through `send`.
 */
export function ReportDialog({
  open,
  onClose,
  subject,
  title,
  description,
  send,
  thanks,
}: {
  open: boolean;
  onClose: () => void;
  /** What is being reported: decides the wording of each reason. */
  subject: "person" | "message";
  title: string;
  description: string;
  /** Sends the report. The dialog adds the reason and the words. */
  send: (report: { reason: ReportReason; details: string }) => Promise<ActionResult>;
  /** What the thank-you says. */
  thanks: string;
}) {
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

  function submit() {
    if (!reason) {
      setError("Choose why you are reporting.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await send({ reason, details });
      if (!result.ok) {
        setError(result.error.fieldErrors?.details?.[0] ?? result.error.message);
        return;
      }
      toast({ title: "Report sent", description: thanks, tone: "success" });
      setReason(null);
      setDetails("");
      onClose();
    });
  }

  return (
    <Modal open={open} onClose={close} title={title} description={description} size="md">
      <div className="space-y-5">
        <RadioGroup legend="Why are you reporting?" value={reason ?? ""} onChange={(value) => setReason(value as ReportReason)} options={REPORT_REASONS.map((r) => ({ value: r.value, label: r.label, description: REPORT_HINTS[subject][r.value] }))} />
        <TextArea
          label="A few words (optional)"
          name="report-details"
          value={details}
          onChange={(event) => setDetails(event.target.value)}
          rows={3}
          maxLength={REPORT_DETAILS_MAX + 40}
          counter={{ used: details.length, limit: REPORT_DETAILS_MAX }}
          placeholder="What happened?"
        />
        {error ? <FormAlert tone="danger">{error}</FormAlert> : null}
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button variant="danger" disabled={pending} onClick={submit}>
            <Flag className="size-4" aria-hidden="true" /> {pending ? "Sending…" : "Send report"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
