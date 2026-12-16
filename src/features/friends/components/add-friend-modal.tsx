"use client";

import { AtSign } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { sendFriendRequestAction } from "@/features/friends/actions";
import { addFriendFormSchema, firstErrors } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";
import { attempt } from "@/lib/actions/attempt";

/** "Add friend": a real request, asked for by username. The other person answers it. */
export function AddFriendModal({
  open,
  onClose,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  /** Called after the request went through, with what happened. */
  onSent: (username: string, outcome: "requested" | "accepted") => void;
}) {
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [pending, startTransition] = useTransition();

  function close() {
    setError(undefined);
    onClose();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const checked = parseInput(addFriendFormSchema, { username: username.replace(/^@/, "") });
    if (!checked.ok) {
      setError(firstErrors(checked.error.fieldErrors).username);
      return;
    }
    setError(undefined);
    startTransition(async () => {
      const result = await attempt(() => sendFriendRequestAction({ username: checked.data.username }));
      if (!result.ok) {
        setError(result.error.fieldErrors?.username?.[0] ?? result.error.message);
        return;
      }
      setUsername("");
      onSent(checked.data.username, result.data.outcome);
      onClose();
    });
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Add a friend"
      description="Type their SONORA username. They get a request and choose whether to accept."
      size="sm"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <TextField
          label="Username"
          name="username"
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          placeholder="miketorres"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          icon={<AtSign className="size-[18px]" />}
          error={error}
          hint="Usernames use letters, numbers and underscores. Not sure of it? Ask them to open their profile."
        />
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || username.trim() === ""}>
            {pending ? "Sending…" : "Send request"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
