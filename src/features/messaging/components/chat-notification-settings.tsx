"use client";

import { useEffect } from "react";

import { GlassCard } from "@/components/ui/glass-card";
import { Switch } from "@/components/ui/switch";

import { useInbox } from "../chat-provider";

const rows = [
  { key: "directMessages", label: "Private messages", description: "When a friend writes to you." },
  { key: "roomMessages", label: "Room messages", description: "New messages in your rooms, rolled into one line per room. A room you mute stays quiet." },
  { key: "mentions", label: "Mentions", description: "When someone @mentions you. These still reach you in a room you muted." },
  { key: "reactions", label: "Reactions", description: "When someone reacts to your message or to something in your feed." },
] as const;

/** The newer switches (they need the server's notifications update). */
const socialRows = [
  { key: "follows", label: "New followers", description: "When someone starts following you. Many followers are rolled into one line." },
  { key: "achievements", label: "Achievements", description: "When you unlock an achievement." },
  { key: "community", label: "Rooms you run", description: "When someone joins your public room, and when someone reports a room you run (you never see who)." },
  { key: "recommendations", label: "A room you might like", description: "At most one a day: a public room where a friend of yours is, or whose tags match your favourite genres. Off until you switch it on." },
] as const;

/**
 * Chat notification choices. Unlike the other switches on this page they are
 * saved in your account, so they follow you to every device, and the server obeys
 * them (a switched-off kind is never created).
 */
export function ChatNotificationSettings() {
  const { controller, snapshot } = useInbox();
  const ready = snapshot.status === "ready";
  const preferences = snapshot.preferences;

  useEffect(() => {
    if (ready) void controller.loadPreferences();
  }, [ready, controller]);

  return (
    <div className="space-y-6">
    <GlassCard as="section" aria-label="Chat notifications" padded>
      <h2 className="text-lg font-bold text-ink">Chat notifications</h2>
      <p className="mt-1 text-sm text-ink-muted">Choose which messages are worth an alert. Saved in your account. Messages in a chat you are looking at never raise an alert, and SONORA does not send browser push notifications.</p>
      <div className="mt-5 space-y-5">
        {snapshot.status === "unavailable" ? (
          <p className="text-sm text-ink-muted">Chat is not available yet on this server, so there is nothing to choose.</p>
        ) : snapshot.status === "error" ? (
          <p role="alert" className="text-sm text-ink-muted">
            Your chat settings could not be loaded. Check your connection and reload the page.
          </p>
        ) : !preferences ? (
          <div className="space-y-4" aria-label="Loading chat notification settings">
            {rows.map((row) => (
              <div key={row.key} className="h-10 animate-pulse rounded-control bg-ink/10" />
            ))}
          </div>
        ) : (
          rows.map((row, index) => (
            <div key={row.key} className={index > 0 ? "border-t border-border pt-5" : undefined}>
              {/* Feed reactions are announced only once the server has the notifications update. */}
              <Switch label={row.label} description={row.key === "reactions" && !preferences.extended ? "When someone reacts to your message." : row.description} checked={preferences[row.key]} onCheckedChange={(value) => void controller.setPreference(row.key, value)} />
            </div>
          ))
        )}
        {snapshot.notice ? (
          <p role="alert" className="text-sm font-medium text-danger">
            {snapshot.notice}
          </p>
        ) : null}
      </div>
    </GlassCard>
    {preferences?.extended ? (
      <GlassCard as="section" aria-label="Social notifications" padded>
        <h2 className="text-lg font-bold text-ink">Social notifications</h2>
        <p className="mt-1 text-sm text-ink-muted">What happens around you beyond chat. Saved in your account. Many events are rolled into one line, so nobody is spammed. They appear in the bell; SONORA sends no emails or browser alerts.</p>
        <div className="mt-5 space-y-5">
          {socialRows.map((row, index) => (
            <div key={row.key} className={index > 0 ? "border-t border-border pt-5" : undefined}>
              <Switch label={row.label} description={row.description} checked={preferences[row.key]} onCheckedChange={(value) => void controller.setPreference(row.key, value)} />
            </div>
          ))}
        </div>
      </GlassCard>
    ) : null}
    </div>
  );
}
