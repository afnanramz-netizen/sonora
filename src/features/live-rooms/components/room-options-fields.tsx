"use client";

import { Link2, Lock, ShieldCheck } from "lucide-react";

import { RadioGroup } from "@/components/ui/radio-group";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { TagInput } from "@/components/ui/tag-input";
import { TextArea } from "@/components/ui/text-area";
import { getSourceCapabilities, type MusicSourceId } from "@/lib/music/sources/capabilities";
import {
  INVITE_POLICY_OPTIONS,
  ROOM_CAPACITY_MAX,
  ROOM_CAPACITY_MIN,
  ROOM_DESCRIPTION_MAX,
  ROOM_TAGS_MAX,
  ROOM_TAG_MAX_LENGTH,
  type InvitePolicy,
} from "@/lib/rooms/settings";

/** A few common tags, one tap away. */
const SUGGESTED_TAGS = ["lo-fi", "jazz", "indie", "hip hop", "electronic", "chill", "study", "late night", "party", "acoustic"] as const;

export interface RoomOptionValues {
  description: string;
  maxMembers: number;
  invitePolicy: InvitePolicy;
  linksEnabled: boolean;
  modsCanRemove: boolean;
  isPrivate: boolean;
  /** Up to five labels that help people find the room. Null when the server has not had the tags update: the field is then hidden. */
  tags: string[] | null;
}

/**
 * The settings every room has besides its name and music source, shared by the
 * "Create a room" dialog and the host's settings dialog so they cannot drift apart.
 */
export function RoomOptionsFields({
  values,
  onChange,
  errors,
  source,
}: {
  values: RoomOptionValues;
  onChange: (patch: Partial<RoomOptionValues>) => void;
  errors: Record<string, string>;
  source: MusicSourceId;
}) {
  const mustBePrivate = getSourceCapabilities(source).roomVisibility === "private_only";

  return (
    <div className="space-y-5">
      <TextArea
        label="Description (optional)"
        name="room-description"
        value={values.description}
        onChange={(event) => onChange({ description: event.target.value })}
        placeholder="What is this room for? Friday night synth and chill..."
        maxLength={ROOM_DESCRIPTION_MAX + 40}
        rows={3}
        counter={{ used: values.description.length, limit: ROOM_DESCRIPTION_MAX }}
        error={errors.description}
      />

      {values.tags !== null ? (
        <TagInput
          label="Tags (optional)"
          hint={`Genres or moods that help people find your room, up to ${ROOM_TAGS_MAX}. Only public rooms are listed, and tags are shown with them.`}
          items={values.tags}
          onChange={(tags) => onChange({ tags })}
          max={ROOM_TAGS_MAX}
          maxLength={ROOM_TAG_MAX_LENGTH}
          suggestions={SUGGESTED_TAGS}
          error={errors.tags}
        />
      ) : null}

      <div className="glass rounded-control p-4">
        <div className="flex items-center justify-between gap-4">
          <label htmlFor="room-capacity" className="text-sm font-semibold text-ink">
            Maximum people
          </label>
          <span className="text-sm font-semibold text-accent-text tabular-nums">{values.maxMembers}</span>
        </div>
        <Slider
          value={values.maxMembers}
          min={ROOM_CAPACITY_MIN}
          max={ROOM_CAPACITY_MAX}
          onChange={(maxMembers) => onChange({ maxMembers })}
          label="Maximum people in the room"
          valueText={`${values.maxMembers} people`}
          className="mt-3"
        />
        <p className="mt-2 text-xs leading-5 text-ink-muted">
          {errors.maxMembers ?? `From ${ROOM_CAPACITY_MIN} to ${ROOM_CAPACITY_MAX}, counting you. Once the room is full, nobody else can join until someone leaves.`}
        </p>
      </div>

      <RadioGroup
        legend="Who can invite people?"
        options={INVITE_POLICY_OPTIONS.map((option) => ({ value: option.value, label: option.label, description: option.hint }))}
        value={values.invitePolicy}
        onChange={(invitePolicy) => onChange({ invitePolicy })}
      />

      <div className="glass space-y-4 rounded-control p-4">
        <Switch
          checked={mustBePrivate ? true : values.isPrivate}
          onCheckedChange={(isPrivate) => onChange({ isPrivate })}
          disabled={mustBePrivate}
          label={
            <span className="inline-flex items-center gap-2">
              <Lock className="size-4" aria-hidden="true" /> Private room
            </span>
          }
          description={
            mustBePrivate
              ? "YouTube rooms are always private: YouTube's terms do not allow a public streaming service built on its player."
              : "Private rooms are never listed. People join by invitation or an invitation link. Public rooms also appear under Discover rooms."
          }
        />
        <Switch
          checked={values.linksEnabled}
          onCheckedChange={(linksEnabled) => onChange({ linksEnabled })}
          label={
            <span className="inline-flex items-center gap-2">
              <Link2 className="size-4" aria-hidden="true" /> Allow invitation links
            </span>
          }
          description="Links let you invite people who are not your friends. Each link expires, and you choose how many people can use it. Switching this off also stops links already made."
        />
        <Switch
          checked={values.modsCanRemove}
          onCheckedChange={(modsCanRemove) => onChange({ modsCanRemove })}
          label={
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="size-4" aria-hidden="true" /> Moderators can remove members
            </span>
          }
          description="Moderators can remove ordinary members (never the host or other moderators). You can always remove anyone."
        />
      </div>
    </div>
  );
}
