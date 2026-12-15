"use client";

import { Lock, Pencil, ShieldCheck, Trophy, Users } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";

import { ChromeRibbon } from "@/components/decor/chrome-ribbon";
import { EditProfileForm } from "@/components/profile/edit-profile-form";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { Modal } from "@/components/ui/modal";
import { formatCount } from "@/lib/format";
import { formatMemberSince, hueFromId } from "@/lib/profiles/profile";
import { describeReach } from "@/lib/social/privacy";
import type { FullProfile, LimitedProfile, PublicProfile } from "@/lib/social/types";

import { AchievementBadge } from "@/features/achievements/components/achievement-badge";
import { RARITY_LABEL } from "@/lib/achievements/present";
import type { ProfileBadge } from "@/lib/achievements/types";

import { ConnectionsModal } from "./connections-modal";
import { CoverControls } from "./cover-controls";
import { FriendControl, MoreMenu, OtherPersonActions } from "./profile-actions";
import { ArtistsSection, RecentSection } from "./taste-sections";

/** A calm, generated cover for people who have not chosen one: their own colour, from their id. */
function GeneratedCover({ id }: { id: string }) {
  const hue = hueFromId(id);
  return (
    <div
      className="absolute inset-0"
      style={{ background: `linear-gradient(135deg, hsl(${hue} 42% 30%) 0%, hsl(${(hue + 50) % 360} 46% 16%) 100%)` }}
      aria-hidden="true"
    >
      <ChromeRibbon variant="wave" className="absolute -top-8 -right-8 h-64 w-96 opacity-60" />
    </div>
  );
}

function SectionCard({ id, title, icon, children }: { id: string; title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <GlassCard as="section" aria-labelledby={id} padded>
      <h2 id={id} className="flex items-center gap-2 text-lg font-bold text-ink">
        {icon} {title}
      </h2>
      {children}
    </GlassCard>
  );
}

function Chips({ items, tone }: { items: string[]; tone: "accent" | "plain" }) {
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {items.map((item) => (
        <li key={item} className={tone === "accent" ? "rounded-full border border-accent/35 bg-accent/10 px-3.5 py-1.5 text-sm font-semibold text-accent-text" : "rounded-full border border-border bg-ink/5 px-3.5 py-1.5 text-sm font-medium text-ink-muted"}>
          {item}
        </li>
      ))}
    </ul>
  );
}

function Stat({ label, value, onOpen }: { label: string; value: number; onOpen?: () => void }) {
  const body = (
    <>
      <p className="text-3xl font-bold tracking-tight text-ink tabular-nums">{formatCount(value)}</p>
      <p className="text-sm text-ink-muted">{label}</p>
    </>
  );
  return (
    <li className="glass rounded-card">
      {onOpen ? (
        <button type="button" onClick={onOpen} className="w-full rounded-card p-5 text-left transition-colors hover:bg-ink/5">
          {body}
          <span className="sr-only">. Open the list.</span>
        </button>
      ) : (
        <div className="p-5">{body}</div>
      )}
    </li>
  );
}

/** The newest badges, with their names. Drawn only when the owner shares them; the full list is on the Achievements page (yours only). */
function BadgeShowcase({ badges, count, isSelf }: { badges: ProfileBadge[]; count: number; isSelf: boolean }) {
  return (
    <>
      <p className="mt-3 text-sm text-ink-muted">
        {count === 0 ? (isSelf ? "Nothing unlocked yet." : "") : `${count} ${count === 1 ? "achievement" : "achievements"} earned`}
        {isSelf ? (
          <>
            {count === 0 ? " " : ". "}
            <Link href="/achievements" className="font-semibold text-accent-text underline-offset-4 hover:underline">
              See all and your progress
            </Link>
          </>
        ) : null}
      </p>
      {badges.length > 0 ? (
        <ul className="mt-4 grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4 lg:grid-cols-6">
          {badges.map((badge) => (
            <li key={badge.code} className="flex flex-col items-center text-center">
              <AchievementBadge code={badge.code} category={badge.category} rarity={badge.rarity} size="md" />
              <span className="mt-2 text-xs leading-4 font-semibold text-ink">{badge.name}</span>
              <span className="text-[11px] text-ink-faint">{RARITY_LABEL[badge.rarity]}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/** What a viewer sees when the owner's settings do not let them in: a name, a picture and the way to ask to be friends. */
function LimitedCard({ profile }: { profile: LimitedProfile }) {
  return (
    <GlassCard as="section" strong aria-labelledby="profile-name" className="mx-auto mt-8 max-w-xl p-8 text-center">
      <div className="flex justify-center">
        <Avatar name={profile.displayName} hue={hueFromId(profile.id)} src={profile.avatarUrl} size="2xl" label={`Picture of ${profile.displayName}`} />
      </div>
      <h1 id="profile-name" className="mt-4 font-display text-3xl text-ink">{profile.displayName}</h1>
      <p className="mt-1 text-sm text-ink-muted">@{profile.username}</p>
      <p className="mt-5 flex items-center justify-center gap-2 text-sm text-ink-muted">
        <Lock className="size-4" aria-hidden="true" /> This profile is not shared with you.
      </p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <FriendControl subject={profile} />
        <MoreMenu subject={profile} />
      </div>
    </GlassCard>
  );
}

function FullProfileView({ profile, degraded }: { profile: FullProfile; degraded: boolean }) {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const isSelf = profile.relationship === "self";
  const [editing, setEditing] = useState(false);
  const [list, setList] = useState<"followers" | "following" | null>(null);
  const hasTaste = profile.favoriteGenres.length > 0 || profile.listeningInterests.length > 0;

  return (
    <motion.div data-fade-in="" initial={reduceMotion ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: "easeOut" }}>
      <GlassCard as="section" strong aria-labelledby="profile-name" className="overflow-hidden">
        <div className="relative h-44 w-full overflow-hidden sm:h-60">
          {profile.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={profile.coverUrl} alt="" decoding="async" className="size-full object-cover" />
          ) : (
            <GeneratedCover id={profile.id} />
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[rgb(8_14_19/0.6)] via-transparent to-transparent" aria-hidden="true" />
          {isSelf && !degraded ? (
            <div className="absolute right-4 bottom-4">
              <CoverControls hasCover={profile.coverUrl !== null} />
            </div>
          ) : null}
        </div>

        <div className="px-6 pb-7 sm:px-8">
          <div className="relative -mt-12 flex flex-wrap items-end gap-x-5 gap-y-4 sm:-mt-14">
            <div className="rounded-full ring-4 ring-[var(--canvas)]">
              <Avatar name={profile.displayName} hue={hueFromId(profile.id)} src={profile.avatarUrl} size="2xl" label={`Picture of ${profile.displayName}`} />
            </div>
            <div className="min-w-0 flex-1 basis-60 pt-14 pb-1">
              <h1 id="profile-name" className="font-display text-3xl leading-tight break-words text-ink sm:text-5xl">{profile.displayName}</h1>
              <p className="mt-1 text-sm text-ink-muted">@{profile.username}</p>
            </div>
            <div className="pb-1">
              {isSelf ? (
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => setEditing(true)}>
                    <Pencil className="size-4" aria-hidden="true" /> Edit profile
                  </Button>
                  {!degraded ? (
                    <Button variant="secondary" href="/settings?tab=privacy">
                      <ShieldCheck className="size-4" aria-hidden="true" /> Privacy
                    </Button>
                  ) : null}
                </div>
              ) : (
                <OtherPersonActions profile={profile} />
              )}
            </div>
          </div>

          <p className="mt-5 max-w-2xl text-base leading-7 text-ink-muted">{profile.bio || (isSelf ? "No bio yet." : "")}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Badge tone="neutral">{formatMemberSince(profile.createdAt)}</Badge>
            {profile.followedBy ? <Badge tone="accent">Follows you</Badge> : null}
            {profile.relationship === "friend" ? <Badge tone="ready">Friend</Badge> : null}
            {isSelf && profile.privacy ? <Badge tone="pending">{describeReach(profile.privacy)}</Badge> : null}
          </div>
        </div>
      </GlassCard>

      {degraded ? (
        <p className="mt-6 rounded-card border border-border bg-ink/5 px-5 py-4 text-sm text-ink-muted" role="status">
          Friends, followers, privacy and cover pictures are not available yet on this server, so only your own details are shown.
        </p>
      ) : (
        <ul className="mt-6 grid grid-cols-3 gap-4" aria-label="Connections">
          <Stat label="Friends" value={profile.counts.friends} />
          <Stat label="Followers" value={profile.counts.followers} onOpen={isSelf ? () => setList("followers") : undefined} />
          <Stat label="Following" value={profile.counts.following} onOpen={isSelf ? () => setList("following") : undefined} />
        </ul>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          {hasTaste || isSelf ? (
            <SectionCard id="taste-heading" title="Taste">
              <p className="mt-4 text-xs font-semibold tracking-wide text-ink-faint uppercase">Favourite genres</p>
              {profile.favoriteGenres.length > 0 ? (
                <Chips items={profile.favoriteGenres} tone="accent" />
              ) : (
                <p className="mt-2 text-sm text-ink-muted">
                  Nothing added yet.{" "}
                  {isSelf ? (
                    <button type="button" onClick={() => setEditing(true)} className="inline-flex min-h-6 items-center font-semibold text-accent-text underline-offset-4 hover:underline">
                      Add your genres
                    </button>
                  ) : null}
                </p>
              )}
              <p className="mt-5 text-xs font-semibold tracking-wide text-ink-faint uppercase">Interests</p>
              {profile.listeningInterests.length > 0 ? <Chips items={profile.listeningInterests} tone="plain" /> : <p className="mt-2 text-sm text-ink-muted">Nothing added yet.</p>}
            </SectionCard>
          ) : null}

          {profile.artistIds !== null ? (
            <SectionCard id="artists-heading" title="Favourite artists">
              <ArtistsSection artistIds={profile.artistIds} isSelf={isSelf} />
            </SectionCard>
          ) : null}

          {profile.achievements !== null && profile.achievementCount !== null && (isSelf || profile.achievements.length > 0) ? (
            <SectionCard id="badges-heading" title="Achievements" icon={<Trophy className="size-5 text-accent-text" aria-hidden="true" />}>
              <BadgeShowcase badges={profile.achievements} count={profile.achievementCount} isSelf={isSelf} />
            </SectionCard>
          ) : null}

          {profile.recent !== null ? (
            <SectionCard id="recent-heading" title="Recently played">
              <RecentSection recent={profile.recent} />
            </SectionCard>
          ) : null}
        </div>

        <div className="space-y-6">
          {degraded ? null : !isSelf ? (
            <SectionCard id="mutual-heading" title="In common" icon={<Users className="size-5 text-accent-text" aria-hidden="true" />}>
              {profile.mutual.count > 0 ? (
                <>
                  <p className="mt-3 text-sm text-ink-muted">
                    {profile.mutual.count} mutual {profile.mutual.count === 1 ? "friend" : "friends"}
                  </p>
                  <ul className="mt-3 space-y-1">
                    {profile.mutual.people.map((person) => (
                      <li key={person.id}>
                        <Link href={`/u/${person.username}`} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-ink/10">
                          <Avatar name={person.displayName} hue={hueFromId(person.id)} src={person.avatarUrl} size="sm" />
                          <span className="truncate text-sm font-semibold text-ink">{person.displayName}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="mt-3 text-sm text-ink-muted">No friends in common yet.</p>
              )}
            </SectionCard>
          ) : (
            <SectionCard id="reach-heading" title="Who can see this" icon={<ShieldCheck className="size-5 text-accent-text" aria-hidden="true" />}>
              <p className="mt-3 text-sm leading-6 text-ink-muted">
                {profile.privacy ? describeReach(profile.privacy) : "Friends only"}. Your favourite artists, recent songs, achievements and activity have their own switches.
              </p>
              <Button className="mt-4" variant="secondary" size="sm" href="/settings?tab=privacy">
                Change privacy
              </Button>
            </SectionCard>
          )}
        </div>
      </div>

      {isSelf ? (
        <>
          <Modal open={editing} onClose={() => setEditing(false)} title="Edit profile" description="Your changes are saved to your account and show up across the app.">
            <EditProfileForm
              key={`${profile.displayName}|${profile.username}|${profile.bio}|${profile.favoriteGenres.join(",")}|${profile.listeningInterests.join(",")}`}
              onDone={() => {
                setEditing(false);
                router.refresh();
              }}
              secondary={
                <Button variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              }
            />
          </Modal>
          <ConnectionsModal kind={list} onClose={() => setList(null)} />
        </>
      ) : null}
    </motion.div>
  );
}

/** One profile page, for yourself (with editing) or for anyone else (with what they allow you to see). */
export function ProfileScreen({ profile, degraded = false }: { profile: PublicProfile; degraded?: boolean }) {
  return profile.limited ? <LimitedCard profile={profile} /> : <FullProfileView profile={profile} degraded={degraded} />;
}
