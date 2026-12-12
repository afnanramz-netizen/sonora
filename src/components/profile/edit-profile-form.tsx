"use client";

import { AtSign, User } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/text-field";
import { useDemoProfile } from "@/hooks/use-demo-profile";
import { editProfileFormSchema, firstErrors } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";

/**
 * Edits the demo profile (name, username, bio). Used in the Profile dialog and
 * on the Settings page. Saved in this browser only, so the sidebar and the
 * greeting update too, but nothing leaves the device.
 */
export function EditProfileForm({
  onDone,
  submitLabel = "Save changes",
  secondary,
}: {
  onDone?: () => void;
  submitLabel?: string;
  /** An extra button shown next to Save (e.g. Cancel). */
  secondary?: ReactNode;
}) {
  const toast = useToast();
  const { profile, setProfile } = useDemoProfile();
  const [name, setName] = useState(profile.name);
  const [username, setUsername] = useState(profile.username);
  const [bio, setBio] = useState(profile.bio);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const result = parseInput(editProfileFormSchema, { name, username: username.replace(/^@/, ""), bio });
    if (!result.ok) {
      setErrors(firstErrors(result.error.fieldErrors));
      return;
    }
    setErrors({});
    setProfile(result.data);
    toast({ title: "Profile updated", description: "Saved on this device only (demo).", tone: "success" });
    onDone?.();
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <TextField
        label="Display name"
        name="name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={40}
        autoComplete="off"
        icon={<User className="size-[18px]" />}
        error={errors.name}
      />
      <TextField
        label="Username"
        name="username"
        value={username}
        onChange={(event) => setUsername(event.target.value)}
        maxLength={25}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        icon={<AtSign className="size-[18px]" />}
        error={errors.username}
        hint="Letters, numbers and underscores."
      />
      <div>
        <label htmlFor="profile-bio" className="mb-2 block text-sm font-semibold text-ink">
          Bio
        </label>
        <textarea
          id="profile-bio"
          name="bio"
          value={bio}
          onChange={(event) => setBio(event.target.value)}
          rows={3}
          maxLength={160}
          aria-invalid={errors.bio ? true : undefined}
          aria-describedby="profile-bio-hint"
          className="glass w-full resize-none rounded-control px-4 py-3 text-[15px] text-ink outline-none placeholder:text-ink-faint focus:border-accent focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_25%,transparent)]"
        />
        <p id="profile-bio-hint" className={errors.bio ? "mt-1.5 text-sm font-medium text-danger" : "mt-1.5 text-xs text-ink-faint"}>
          {errors.bio ?? `${bio.length}/160`}
        </p>
      </div>
      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        {secondary}
        <Button type="submit">{submitLabel}</Button>
      </div>
    </form>
  );
}
