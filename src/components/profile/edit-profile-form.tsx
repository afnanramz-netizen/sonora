"use client";

import { AtSign, Loader2, User } from "lucide-react";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";

import { AvatarUploader } from "@/components/profile/avatar-uploader";
import { useViewer } from "@/components/providers/auth-provider";
import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { TagInput } from "@/components/ui/tag-input";
import { TextField } from "@/components/ui/text-field";
import { updateProfileAction } from "@/features/profiles/actions";
import { GENRE_SUGGESTIONS, INTEREST_SUGGESTIONS } from "@/features/profiles/suggestions";
import { MAX_TAGS, MAX_TAG_LENGTH, editProfileFormSchema, firstErrors } from "@/lib/validation/forms";
import { parseInput } from "@/lib/validation/parse";
import { attempt } from "@/lib/actions/attempt";

/**
 * Edits the signed-in person's real profile: picture, name, username, bio,
 * favourite genres and listening interests. Used in the Profile dialog and on
 * the Settings page.
 *
 * The browser checks the fields for quick feedback, then the Server Action
 * checks them again and saves with the person's own login. The new name and
 * picture appear across the app straight away, without reloading.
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
  const { viewer, updateProfile } = useViewer();
  const { profile } = viewer;
  const [name, setName] = useState(profile.displayName);
  const [username, setUsername] = useState(profile.username);
  const [bio, setBio] = useState(profile.bio);
  const [genres, setGenres] = useState(profile.favoriteGenres);
  const [interests, setInterests] = useState(profile.listeningInterests);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;

    const input = {
      name,
      username: username.replace(/^@/, ""),
      bio,
      favoriteGenres: genres,
      listeningInterests: interests,
    };
    const checked = parseInput(editProfileFormSchema, input);
    if (!checked.ok) {
      setErrors(firstErrors(checked.error.fieldErrors));
      setFormError(null);
      return;
    }
    setErrors({});
    setFormError(null);

    startSaving(async () => {
      const result = await attempt(() => updateProfileAction(input));
      if (!result.ok) {
        const found = firstErrors(result.error.fieldErrors);
        setErrors(found);
        // A message for the whole form only when no single field explains it.
        setFormError(Object.keys(found).length === 0 ? result.error.message : null);
        return;
      }
      updateProfile(result.data);
      toast({ title: "Profile updated", description: "Your changes are saved.", tone: "success" });
      onDone?.();
    });
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5" aria-busy={saving}>
      <AvatarUploader />
      <p className="-mt-2 text-xs text-ink-faint">
        A picture is saved as soon as you press &ldquo;Save picture&rdquo;. The rest is saved with the
        button at the bottom.
      </p>

      {formError ? <FormAlert tone="danger">{formError}</FormAlert> : null}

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
        hint="3 to 24 letters, numbers or underscores. Must be unique."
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
        <p
          id="profile-bio-hint"
          className={errors.bio ? "mt-1.5 text-sm font-medium text-danger" : "mt-1.5 text-xs text-ink-faint"}
        >
          {errors.bio ?? `${bio.length}/160`}
        </p>
      </div>

      <TagInput
        label="Favourite genres"
        items={genres}
        onChange={setGenres}
        max={MAX_TAGS}
        maxLength={MAX_TAG_LENGTH}
        suggestions={GENRE_SUGGESTIONS}
        error={errors.favoriteGenres}
      />
      <TagInput
        label="Listening interests"
        hint="What you like to listen to, or listen for."
        items={interests}
        onChange={setInterests}
        max={MAX_TAGS}
        maxLength={MAX_TAG_LENGTH}
        suggestions={INTEREST_SUGGESTIONS}
        error={errors.listeningInterests}
      />

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        {secondary}
        <Button type="submit" disabled={saving}>
          {saving ? (
            <>
              <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" /> Saving…
            </>
          ) : (
            submitLabel
          )}
        </Button>
      </div>
    </form>
  );
}
