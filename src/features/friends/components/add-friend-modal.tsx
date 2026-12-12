"use client";

import { AtSign } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { TextField } from "@/components/ui/text-field";
import { addFriendFormSchema, firstErrors } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

/** "Add friend" dialog: checks the username and hands it to the page. Nothing is sent. */
export function AddFriendModal({
  open,
  onClose,
  onAdd,
}: {
  open: boolean;
  onClose: () => void;
  /** Returns an error message to show, or undefined when it worked. */
  onAdd: (username: string) => string | undefined;
}) {
  const [username, setUsername] = useState("");
  const [error, setError] = useState<string | undefined>();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseInput(addFriendFormSchema, { username: username.replace(/^@/, "") });
    if (!result.ok) {
      setError(firstErrors(result.error.fieldErrors).username);
      return;
    }
    const problem = onAdd(result.data.username);
    if (problem) {
      setError(problem);
      return;
    }
    setUsername("");
    setError(undefined);
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        setError(undefined);
        onClose();
      }}
      title="Add a friend"
      description="Type a username. In this preview the request is only recorded on this page; nobody is notified."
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
          hint="Try a name from the list below, like ravimenon."
        />
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Send request</Button>
        </div>
      </form>
    </Modal>
  );
}
