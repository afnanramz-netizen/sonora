"use client";

import { Loader2, UserX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { RadioGroup, type RadioOption } from "@/components/ui/radio-group";
import { hueFromId } from "@/lib/profiles/profile";
import { losesFollowers, PROFILE_VISIBILITY_LABEL, SECTION_VISIBILITY_LABEL } from "@/lib/social/privacy";
import { PROFILE_VISIBILITIES, SECTION_VISIBILITIES, type BlockedPerson, type PrivacySettings } from "@/lib/social/types";

import { setPrivacyAction, unblockUserAction } from "../actions";
import { attempt } from "@/lib/actions/attempt";

const divider = "border-t border-border pt-5";

const profileOptions: readonly RadioOption<PrivacySettings["profileVisibility"]>[] = PROFILE_VISIBILITIES.map((value) => ({
  value,
  label: PROFILE_VISIBILITY_LABEL[value].label,
  description: PROFILE_VISIBILITY_LABEL[value].description,
}));

const sectionOptions: readonly RadioOption<PrivacySettings["artistsVisibility"]>[] = SECTION_VISIBILITIES.map((value) => ({ value, label: SECTION_VISIBILITY_LABEL[value] }));

/** Your three real privacy choices, saved to your account. `saved` is null when the server has not had the update yet. */
export function PrivacyPanel({ saved }: { saved: PrivacySettings | null }) {
  const router = useRouter();
  const toast = useToast();
  const [current, setCurrent] = useState<PrivacySettings | null>(saved);
  const [draft, setDraft] = useState<PrivacySettings | null>(saved);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  if (!current || !draft) {
    return (
      <p className="rounded-card border border-border bg-ink/5 px-5 py-4 text-sm text-ink-muted" role="status">
        Privacy choices are not available yet on this server. Until they are, profiles stay private to friends.
      </p>
    );
  }

  const changed = draft.profileVisibility !== current.profileVisibility || draft.artistsVisibility !== current.artistsVisibility || draft.historyVisibility !== current.historyVisibility || draft.achievementsVisibility !== current.achievementsVisibility || draft.activityVisibility !== current.activityVisibility;
  const profileHidden = draft.profileVisibility === "private";

  const save = async () => {
    setBusy(true);
    const result = await attempt(() => setPrivacyAction(draft));
    setBusy(false);
    setConfirming(false);
    if (!result.ok) {
      toast({ title: "Your choices were not saved", description: result.error.message, tone: "warning" });
      return;
    }
    setCurrent(result.data);
    setDraft(result.data);
    toast({ title: "Privacy saved", tone: "success" });
    router.refresh();
  };

  return (
    <div className="space-y-5">
      <RadioGroup legend="Who can open your profile" value={draft.profileVisibility} onChange={(value) => setDraft({ ...draft, profileVisibility: value })} options={profileOptions} />
      <div className={divider}>
        <RadioGroup legend="Who can see your favourite artists" value={draft.artistsVisibility} onChange={(value) => setDraft({ ...draft, artistsVisibility: value })} options={sectionOptions} />
        {profileHidden ? <p className="mt-2 text-xs text-ink-faint">Nobody but you can open your profile at the moment, so this does not matter yet.</p> : null}
      </div>
      <div className={divider}>
        <RadioGroup legend="Who can see your recently played songs" value={draft.historyVisibility} onChange={(value) => setDraft({ ...draft, historyVisibility: value })} options={sectionOptions} />
      </div>
      {draft.achievementsVisibility !== null ? (
        <div className={divider}>
          <RadioGroup legend="Who can see your achievements" value={draft.achievementsVisibility} onChange={(value) => setDraft({ ...draft, achievementsVisibility: value })} options={sectionOptions} />
        </div>
      ) : null}
      {draft.activityVisibility !== null ? (
        <div className={divider}>
          <RadioGroup legend="Who can see your activity" value={draft.activityVisibility} onChange={(value) => setDraft({ ...draft, activityVisibility: value })} options={sectionOptions} />
          <p className="mt-2 text-xs text-ink-faint">Public rooms you open, join or listen in, what you unlock, and when you are listening right now. Private rooms never show.</p>
        </div>
      ) : null}
      <div className={`${divider} flex flex-wrap items-center gap-3`}>
        <Button
          disabled={!changed || busy}
          onClick={() => {
            if (losesFollowers(current.profileVisibility, draft.profileVisibility)) setConfirming(true);
            else void save();
          }}
        >
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null} Save privacy
        </Button>
        {changed ? (
          <Button variant="ghost" disabled={busy} onClick={() => setDraft(current)}>
            Undo changes
          </Button>
        ) : null}
        <p className="text-xs text-ink-faint">These choices can never be wider than who can open your profile.</p>
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Stop being public?"
        description="People who follow you but are not your friends will stop following you, because they will no longer be able to see your profile. Friends who follow you stay."
        confirmLabel="Save and remove them"
        busyLabel="Saving…"
        busy={busy}
        onConfirm={() => void save()}
      />
    </div>
  );
}

/** The people you blocked, each with an Unblock button. `blocks` is null when the server has not had the update yet. */
export function BlockedList({ blocks }: { blocks: BlockedPerson[] | null }) {
  const router = useRouter();
  const toast = useToast();
  const [working, setWorking] = useState<string | null>(null);

  if (blocks === null) {
    return <p className="text-sm text-ink-muted">Blocking is not available yet on this server.</p>;
  }
  if (blocks.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-ink-muted">
        <UserX className="size-4" aria-hidden="true" /> You have not blocked anyone. You can block someone from the ⋯ menu on their profile.
      </p>
    );
  }

  const unblock = async (person: BlockedPerson) => {
    setWorking(person.id);
    const result = await attempt(() => unblockUserAction({ userId: person.id }));
    setWorking(null);
    if (!result.ok) {
      toast({ title: "That did not work", description: result.error.message, tone: "warning" });
      return;
    }
    toast({ title: `${person.displayName} is unblocked`, description: "Friendships and follows are not brought back.", tone: "success" });
    router.refresh();
  };

  return (
    <ul className="-mx-2">
      {blocks.map((person) => (
        <li key={person.id} className="flex items-center gap-3 rounded-xl px-2 py-2.5">
          <Avatar name={person.displayName} hue={hueFromId(person.id)} src={person.avatarUrl} size="md" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-ink">{person.displayName}</span>
            <span className="block truncate text-xs text-ink-faint">@{person.username}</span>
          </span>
          <Button size="sm" variant="secondary" disabled={working === person.id} onClick={() => void unblock(person)}>
            {working === person.id ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null} Unblock
            <span className="sr-only"> {person.displayName}</span>
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** A link used in the Settings text to reach your profile. */
export function ProfileLink({ username }: { username: string }) {
  return (
    <Link href="/profile" className="font-semibold text-accent-text underline-offset-4 hover:underline">
      @{username}
    </Link>
  );
}
