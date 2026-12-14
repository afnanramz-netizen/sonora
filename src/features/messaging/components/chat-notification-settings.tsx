"use client";

import { useEffect } from "react";

import { GlassCard } from "@/components/ui/glass-card";
import { Switch } from "@/components/ui/switch";

import { useInbox } from "../chat-provider";

const rows = [
  { key: "directMessages", label: "Private messages", description: "When a friend writes to you." },
  { key: "roomMessages", label: "Room messages", description: "New messages in your rooms, rolled into one line per room. A room you mute stays quiet." },
  { key: "mentions", label: "Mentions", description: "When someone @mentions you. These still reach you in a room you muted." },
  { key: "reactions", label: "Reactions", description: "When someone reacts to your message." },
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
              <Switch label={row.label} description={row.description} checked={preferences[row.key]} onCheckedChange={(value) => void controller.setPreference(row.key, value)} />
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
  );
}
