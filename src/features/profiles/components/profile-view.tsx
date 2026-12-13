"use client";

import { Disc3, Headphones, Pencil, Radio, Sparkles, Users } from "lucide-react";
import { useState } from "react";

import { ChromeRibbon } from "@/components/decor/chrome-ribbon";
import { EditProfileForm } from "@/components/profile/edit-profile-form";
import { PageHeader } from "@/components/layout/page-header";
import { TrackRow } from "@/components/music/track-row";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { Modal } from "@/components/ui/modal";
import { useViewer } from "@/components/providers/auth-provider";
import { formatCount, formatRelativeMinutes } from "@/lib/format";
import { getTrackView } from "@/lib/mock-data/lookup";
import { profileActivity } from "@/lib/mock-data/notifications";
import { myProfile } from "@/lib/mock-data/users";
import { formatMemberSince, hueFromId } from "@/lib/profiles/profile";


const stats = [
  { label: "Followers", value: myProfile.followers, icon: Users },
  { label: "Following", value: myProfile.following, icon: Sparkles },
  { label: "Total listens", value: myProfile.totalListens, icon: Headphones },
  { label: "Rooms hosted", value: myProfile.roomsHosted, icon: Radio },
] as const;

const topTracks = ["t-midnight-dreams", "t-glass-skyline", "t-arctic-pulse", "t-ocean-hours"].flatMap(
  (id) => getTrackView(id) ?? [],
);

/**
 * Your profile. The picture, name, username, bio, genres, interests and join date
 * are REAL (stored in your account). The four counters, the top tracks and the
 * recent activity are still demo content until friends, rooms and listening
 * history exist, and are labelled that way.
 */
export function ProfileView() {
  const { viewer } = useViewer();
  const { profile } = viewer;
  const [editing, setEditing] = useState(false);

  return (
    <div>
      <PageHeader
        title="Profile"
        description="How you look to other listeners. Your picture, name, bio and taste are saved to your account."
        actions={
          <Button onClick={() => setEditing(true)}>
            <Pencil className="size-4" aria-hidden="true" /> Edit profile
          </Button>
        }
      />

      <GlassCard as="section" strong aria-labelledby="profile-name" className="relative mt-8 overflow-hidden p-6 sm:p-8">
        <ChromeRibbon variant="wave" className="pointer-events-none absolute -top-10 -right-10 hidden h-64 w-96 opacity-50 md:block" />
        <div className="relative flex flex-col items-start gap-6 sm:flex-row sm:items-center">
          <Avatar
            name={profile.displayName}
            hue={hueFromId(profile.id)}
            src={profile.avatarUrl}
            size="2xl"
            label={`Picture of ${profile.displayName}`}
          />
          <div className="min-w-0">
            <h2 id="profile-name" className="font-display text-4xl leading-tight break-words text-ink sm:text-5xl">
              {profile.displayName}
            </h2>
            <p className="mt-1 text-sm text-ink-muted">@{profile.username}</p>
            <p className="mt-3 max-w-xl text-base leading-7 text-ink-muted">{profile.bio || "No bio yet."}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Badge tone={viewer.emailVerified ? "ready" : "pending"}>
                {viewer.emailVerified ? "Email confirmed" : "Email not confirmed"}
              </Badge>
              <Badge tone="neutral">{formatMemberSince(profile.createdAt)}</Badge>
            </div>
          </div>
        </div>
      </GlassCard>

      <p className="mt-6 flex items-center gap-2 text-sm text-ink-muted">
        <Badge tone="demo">Demo numbers</Badge> These counters need friends and rooms, which arrive in later phases.
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((stat) => (
          <li key={stat.label} className="glass rounded-card p-5">
            <stat.icon className="size-5 text-accent-text" aria-hidden="true" />
            <p className="mt-3 text-3xl font-bold tracking-tight text-ink tabular-nums">{formatCount(stat.value)}</p>
            <p className="text-sm text-ink-muted">{stat.label}</p>
          </li>
        ))}
      </ul>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <GlassCard as="section" aria-labelledby="top-tracks-heading" padded>
          <h2 id="top-tracks-heading" className="flex items-center gap-2 text-lg font-bold text-ink">
            <Disc3 className="size-5 text-accent-text" aria-hidden="true" /> Top tracks{" "}
            <Badge tone="demo">Demo</Badge>
          </h2>
          <ul className="mt-3 -mx-2">
            {topTracks.map((track, index) => (
              <TrackRow key={track.id} track={track} index={index + 1} showPlays={false} />
            ))}
          </ul>
        </GlassCard>

        <div className="space-y-6">
          <GlassCard as="section" aria-labelledby="taste-heading" padded>
            <h2 id="taste-heading" className="text-lg font-bold text-ink">
              Taste
            </h2>
            <p className="mt-4 text-xs font-semibold tracking-wide text-ink-faint uppercase">Favourite genres</p>
            {profile.favoriteGenres.length > 0 ? (
              <ul className="mt-2 flex flex-wrap gap-2">
                {profile.favoriteGenres.map((genre) => (
                  <li key={genre} className="rounded-full border border-accent/35 bg-accent/10 px-3.5 py-1.5 text-sm font-semibold text-accent-text">
                    {genre}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-ink-muted">
                Nothing added yet.{" "}
                <button type="button" onClick={() => setEditing(true)} className="font-semibold text-accent-text underline-offset-4 hover:underline">
                  Add your genres
                </button>
              </p>
            )}
            <p className="mt-5 text-xs font-semibold tracking-wide text-ink-faint uppercase">Interests</p>
            {profile.listeningInterests.length > 0 ? (
              <ul className="mt-2 flex flex-wrap gap-2">
                {profile.listeningInterests.map((interest) => (
                  <li key={interest} className="rounded-full border border-border bg-ink/5 px-3.5 py-1.5 text-sm font-medium text-ink-muted">
                    {interest}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-ink-muted">Nothing added yet.</p>
            )}
          </GlassCard>

          <GlassCard as="section" aria-labelledby="profile-activity-heading" padded>
            <h2 id="profile-activity-heading" className="flex items-center gap-2 text-lg font-bold text-ink">
              Recent activity <Badge tone="demo">Demo</Badge>
            </h2>
            <ul className="mt-4 space-y-4">
              {profileActivity.map((item) => (
                <li key={item.id} className="text-sm leading-5 text-ink-muted">
                  You {item.text}
                  <span className="block text-xs text-ink-faint">{formatRelativeMinutes(item.minutesAgo)}</span>
                </li>
              ))}
            </ul>
          </GlassCard>
        </div>
      </div>

      <Modal
        open={editing}
        onClose={() => setEditing(false)}
        title="Edit profile"
        description="Your changes are saved to your account and show up across the app."
      >
        <EditProfileForm
          key={`${profile.displayName}|${profile.username}|${profile.bio}|${profile.favoriteGenres.join(",")}|${profile.listeningInterests.join(",")}`}
          onDone={() => setEditing(false)}
          secondary={
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          }
        />
      </Modal>
    </div>
  );
}
