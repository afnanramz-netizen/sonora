"use client";

import { Trash2 } from "lucide-react";
import { useActionState, useState, type FormEvent } from "react";

import { FormAlert } from "@/components/ui/form-alert";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import { PasswordField } from "@/features/auth/components/password-field";
import { fieldText, focusFirstError } from "@/features/auth/form-utils";
import { DELETION_CONSEQUENCES, deleteAccountFormSchema } from "@/lib/account/schemas";
import { firstErrors } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

import { deleteAccountAction } from "../actions";

/**
 * "Delete my account". A permanent step, so: the consequences are listed in plain words, the person must give their
 * password and type their own username, and must tick that they understand. Nothing is removed until the server has
 * checked all three (src/features/account/actions.ts).
 */
export function DeleteAccountDialog({ open, onClose, username }: { open: boolean; onClose: () => void; username: string }) {
  const [state, formAction, pending] = useActionState(deleteAccountAction, null);
  const [clientErrors, setClientErrors] = useState<Record<string, string>>({});
  const errors = Object.keys(clientErrors).length > 0 ? clientErrors : (state?.fieldErrors ?? {});

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (pending) {
      event.preventDefault();
      return;
    }
    const form = new FormData(event.currentTarget);
    const result = parseInput(deleteAccountFormSchema, {
      currentPassword: fieldText(form, "currentPassword"),
      confirmUsername: fieldText(form, "confirmUsername"),
      acknowledge: form.get("acknowledge") === "on",
    });
    if (!result.ok) {
      event.preventDefault();
      const found = firstErrors(result.error.fieldErrors);
      setClientErrors(found);
      focusFirstError(event.currentTarget, found);
      return;
    }
    setClientErrors({});
  }

  function close() {
    if (pending) return;
    setClientErrors({});
    onClose();
  }

  return (
    <Modal open={open} onClose={close} title="Delete your account" description="This is permanent. It cannot be undone, and nobody at SONORA can bring it back." size="md">
      <form action={formAction} onSubmit={handleSubmit} noValidate className="space-y-5">
        <div>
          <p className="text-sm font-semibold text-ink">This permanently deletes:</p>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-ink-muted marker:text-ink-faint">
            {DELETION_CONSEQUENCES.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="mt-3 text-sm leading-6 text-ink-muted">
            Want a copy first? Close this and choose <strong className="text-ink">Download my data</strong>.
          </p>
        </div>

        {state?.status === "error" && state.message && Object.keys(errors).length === 0 ? <FormAlert tone="danger">{state.message}</FormAlert> : null}

        <PasswordField label="Your password" name="currentPassword" autoComplete="current-password" error={errors.currentPassword} />
        <TextField
          label={`Type your username, @${username}, to confirm`}
          name="confirmUsername"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          error={errors.confirmUsername}
        />
        <div>
          <label className="flex cursor-pointer items-start gap-3 py-1 text-sm leading-6 text-ink-muted">
            <input type="checkbox" name="acknowledge" className="sn-check mt-1" aria-invalid={errors.acknowledge ? true : undefined} aria-describedby={errors.acknowledge ? "acknowledge-error" : undefined} />
            <span>I understand that deleting my account is permanent.</span>
          </label>
          {errors.acknowledge ? (
            <p id="acknowledge-error" role="alert" className="mt-1 text-sm font-medium text-danger">
              {errors.acknowledge}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={close} disabled={pending}>
            Cancel
          </Button>
          <SubmitButton variant="danger" pendingLabel="Deleting…">
            <Trash2 className="size-4" aria-hidden="true" /> Delete my account
          </SubmitButton>
        </div>
      </form>
    </Modal>
  );
}
