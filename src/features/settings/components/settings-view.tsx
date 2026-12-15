"use client";

import { useReducedMotion } from "motion/react";
import { LogOut } from "lucide-react";
import { useState, type ReactNode } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { EditProfileForm } from "@/components/profile/edit-profile-form";
import { useViewer } from "@/components/providers/auth-provider";
import { usePlayer } from "@/components/providers/player-provider";
import { useTheme } from "@/components/providers/theme-provider";
import { useToast } from "@/components/providers/toast-provider";
import { ThemePreviewPicker } from "@/components/theme/theme-preview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/glass-card";
import { RadioGroup } from "@/components/ui/radio-group";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, panelId, tabId } from "@/components/ui/tabs";
import { THEME_LABELS } from "@/lib/theme/theme";

import { SignOutForm } from "@/features/auth/components/sign-out-button";
import { formatMemberSince } from "@/lib/profiles/profile";
import { DeleteAccountPanel, YourDataPanel } from "@/features/account/components/account-data-section";
import { useDemoSettings } from "../settings-store";
import type { SettingsTab } from "../tabs";
import { ChatNotificationSettings } from "@/features/messaging/components/chat-notification-settings";
import { ChangePasswordForm } from "./change-password-form";
import { BlockedList, PrivacyPanel } from "@/features/social/components/privacy-panel";
import type { BlockedPerson, PrivacySettings } from "@/lib/social/types";

const tabs = [
  { id: "account", label: "Account" },
  { id: "appearance", label: "Appearance" },
  { id: "notifications", label: "Notifications" },
  { id: "audio", label: "Audio" },
  { id: "privacy", label: "Privacy" },
  { id: "profile", label: "Profile" },
];

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <GlassCard as="section" aria-label={title} padded>
      <h2 className="text-lg font-bold text-ink">{title}</h2>
      {description ? <p className="mt-1 text-sm text-ink-muted">{description}</p> : null}
      <div className="mt-5 space-y-5">{children}</div>
    </GlassCard>
  );
}

const divider = "border-t border-border pt-5";

/**
 * Settings: six sections. Account, Session and Profile are REAL (your account).
 * The theme is saved in this browser. The notification, audio and privacy
 * switches are saved in this browser only and do nothing yet: they say so.
 */
export function SettingsView({
  initialTab = "account",
  privacy = null,
  blocks = null,
}: {
  initialTab?: SettingsTab;
  /** Your saved privacy choices, or null when the server has not had the social update yet. */
  privacy?: PrivacySettings | null;
  /** The people you blocked, or null when the server has not had the social update yet. */
  blocks?: BlockedPerson[] | null;
}) {
  const toast = useToast();
  const reduceMotion = useReducedMotion();
  const { preference, theme, setPreference } = useTheme();
  const { state, dispatch } = usePlayer();
  const { settings, update, reset } = useDemoSettings();
  const { viewer } = useViewer();
  const { profile } = viewer;
  const [tab, setTab] = useState<SettingsTab>(initialTab);

  return (
    <div>
      <PageHeader
        title="Settings"
        description="Your account, profile, privacy and chat notifications are real and saved to your account. Theme, other notification and audio choices are saved on this device only, and the last two do not change anything yet."
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              reset();
              toast({ title: "Settings reset", description: "Everything is back to its default.", tone: "info" });
            }}
          >
            Reset to defaults
          </Button>
        }
      />

      <Tabs
        variant="underline"
        tabs={tabs}
        value={tab}
        onChange={(id) => setTab(id as SettingsTab)}
        prefix="settings"
        label="Settings sections"
        className="mt-8"
      />

      <div
        role="tabpanel"
        id={panelId("settings", tab)}
        aria-labelledby={tabId("settings", tab)}
        className="mt-8 max-w-3xl space-y-6"
      >
        {tab === "account" ? (
          <>
            <Section title="Account" description="The details you signed up with.">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="glass rounded-control p-4">
                  <p className="text-xs font-semibold tracking-wide text-ink-faint uppercase">Name</p>
                  <p className="mt-1 text-sm font-semibold break-words text-ink">{profile.displayName}</p>
                </div>
                <div className="glass rounded-control p-4">
                  <p className="text-xs font-semibold tracking-wide text-ink-faint uppercase">Username</p>
                  <p className="mt-1 text-sm font-semibold break-all text-ink">@{profile.username}</p>
                </div>
                <div className="glass rounded-control p-4 sm:col-span-2">
                  <p className="text-xs font-semibold tracking-wide text-ink-faint uppercase">Email</p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                    <span className="break-all">{viewer.email}</span>
                    <Badge tone={viewer.emailVerified ? "ready" : "pending"}>
                      {viewer.emailVerified ? "Confirmed" : "Not confirmed"}
                    </Badge>
                  </p>
                  <p className="mt-2 text-xs text-ink-faint">
                    {formatMemberSince(profile.createdAt)}. Changing your email address is not available yet.
                  </p>
                </div>
              </div>
            </Section>
            <Section title="Change password" description="You will stay signed in here; other devices are signed out.">
              <ChangePasswordForm />
            </Section>
            <Section title="Session">
              <div className="flex flex-wrap items-center gap-3">
                <SignOutForm>
                  <Button type="submit" variant="secondary">
                    <LogOut className="size-4" aria-hidden="true" /> Sign out
                  </Button>
                </SignOutForm>
                <SignOutForm everywhere>
                  <Button type="submit" variant="secondary">
                    Sign out of all devices
                  </Button>
                </SignOutForm>
              </div>
              <p className="text-xs text-ink-faint">
                &ldquo;Sign out&rdquo; ends this browser&apos;s session. &ldquo;All devices&rdquo; ends every session of
                your account, including this one.
              </p>
            </Section>
            <Section title="Your data" description="Take a copy with you.">
              <YourDataPanel />
            </Section>
            <Section title="Delete account" description="Permanent. Please read what it removes first.">
              <DeleteAccountPanel username={profile.username} />
            </Section>
          </>
        ) : null}

        {tab === "appearance" ? (
          <>
            <Section title="Theme" description="Pick the look. Your choice is remembered next time you visit.">
              <ThemePreviewPicker />
              <div className={divider}>
                <Switch
                  checked={preference === "system"}
                  onCheckedChange={(checked) => setPreference(checked ? "system" : theme)}
                  label="Use my device's theme"
                  description={`Switches between ${THEME_LABELS.dark.name} and ${THEME_LABELS.light.name} with your system setting.`}
                />
              </div>
            </Section>
            <Section title="Motion">
              <p className="text-sm leading-6 text-ink-muted">
                SONORA follows your device&apos;s <span className="font-semibold text-ink">reduce motion</span> setting.
                It is currently{" "}
                <Badge tone={reduceMotion ? "accent" : "neutral"}>{reduceMotion ? "on: animations are calmer" : "off"}</Badge>.
                Change it in your system&apos;s accessibility settings.
              </p>
            </Section>
          </>
        ) : null}

        {tab === "notifications" ? <ChatNotificationSettings /> : null}

        {tab === "notifications" ? (
          <Section title="Other notifications" description="Friend requests, room invites and more. Saved on this device only; nothing is sent yet.">
            <Switch label="Friend requests" description="When someone asks to be your friend." checked={settings.notifyFriendRequests} onCheckedChange={(v) => update("notifyFriendRequests", v)} />
            <div className={divider}>
              <Switch label="Room invites" description="When a friend invites you to a room." checked={settings.notifyRoomInvites} onCheckedChange={(v) => update("notifyRoomInvites", v)} />
            </div>
            <div className={divider}>
              <Switch label="Friend activity" description="What your friends are listening to." checked={settings.notifyFriendActivity} onCheckedChange={(v) => update("notifyFriendActivity", v)} />
            </div>
            <div className={divider}>
              <Switch label="Product news" description="Occasional updates about new SONORA features." checked={settings.notifyProductNews} onCheckedChange={(v) => update("notifyProductNews", v)} />
            </div>
          </Section>
        ) : null}

        {tab === "audio" ? (
          <Section title="Audio" description="Saved on this device. Volume inside a room is set in the room itself, and the switches below do not change playback yet.">
            <div>
              <p className="mb-2 text-sm font-semibold text-ink">Default volume: {Math.round(state.volume * 100)}%</p>
              <Slider
                label="Default volume"
                value={Math.round(state.volume * 100)}
                onChange={(value) => dispatch({ type: "setVolume", volume: value / 100 })}
                valueText={`${Math.round(state.volume * 100)} percent`}
              />
            </div>
            <div className={divider}>
              <Switch label="Start playing when I join a room" description="Begin the room's track as soon as you walk in." checked={settings.autoplayOnJoin} onCheckedChange={(v) => update("autoplayOnJoin", v)} />
            </div>
            <div className={divider}>
              <Switch label="Even out loudness" description="Keeps tracks at a similar volume." checked={settings.normalizeVolume} onCheckedChange={(v) => update("normalizeVolume", v)} />
            </div>
            <div className={divider}>
              <Switch label="Crossfade between tracks" description="Blend the end of one track into the next." checked={settings.crossfade} onCheckedChange={(v) => update("crossfade", v)} />
            </div>
            <div className={divider}>
              <RadioGroup
                legend="Streaming quality"
                value={settings.audioQuality}
                onChange={(v) => update("audioQuality", v)}
                options={[
                  { value: "standard", label: "Standard", description: "Uses less data." },
                  { value: "high", label: "High", description: "Best sound on a good connection." },
                ]}
              />
            </div>
          </Section>
        ) : null}

        {tab === "privacy" ? (
          <>
            <Section title="Privacy" description="Who can see your profile and what is on it. Saved to your account.">
              <PrivacyPanel saved={privacy} />
            </Section>
            <Section title="Blocked people" description="They cannot find your profile, follow you or send you a friend request, and they are not told.">
              <BlockedList blocks={blocks} />
            </Section>
            <Section title="Not active yet" description="These two switches are saved on this device only and change nothing yet. They will start working in a later step.">
              <RadioGroup
                legend="Who can invite you to rooms"
                value={settings.allowInvitesFrom}
                onChange={(v) => update("allowInvitesFrom", v)}
                options={[
                  { value: "everyone", label: "Everyone" },
                  { value: "friends", label: "Friends only" },
                ]}
              />
              <div className={divider}>
                <Switch label="Show what I am listening to" description="Friends see your current track." checked={settings.showActivityStatus} onCheckedChange={(v) => update("showActivityStatus", v)} />
              </div>
            </Section>
          </>
        ) : null}

        {tab === "profile" ? (
          <Section title="Profile" description="Edit how you appear. Saved to your account.">
            <EditProfileForm
              key={`${profile.displayName}|${profile.username}|${profile.bio}|${profile.favoriteGenres.join(",")}|${profile.listeningInterests.join(",")}`}
            />
          </Section>
        ) : null}
      </div>
    </div>
  );
}
