/** The Control Room's pages: one list for the menu, the headings, the breadcrumb and the "not built yet" pages. */
import { Activity, BarChart3, Bell, LayoutDashboard, ListMusic, MessagesSquare, Music, Plug, Radio, Settings, ShieldAlert, Users, type LucideIcon } from "lucide-react";

import { can, type AdminRole, type Permission } from "./roles";

export interface AdminSection {
  readonly href: string;
  readonly label: string;
  readonly icon: LucideIcon;
  readonly permission: Permission;
  readonly description: string;
  /** What a later stage is expected to put here. */
  readonly planned: readonly string[];
}

export const ADMIN_GROUPS: readonly { readonly label: string; readonly sections: readonly AdminSection[] }[] = [
  {
    label: "Overview",
    sections: [{ href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard, permission: "dashboard.view", description: "The state of SONORA at a glance.", planned: [] }],
  },
  {
    label: "Management",
    sections: [
      { href: "/admin/users", label: "Users & Accounts", icon: Users, permission: "users.view", description: "Members and their accounts.", planned: ["Search and view members", "Suspend and restore an account, with a reason", "See an account's rooms and reports"] },
      { href: "/admin/rooms", label: "Listening Rooms", icon: Radio, permission: "rooms.view", description: "Rooms and what is happening in them.", planned: ["List and filter rooms", "Close a room, with a reason", "See who is in a public room"] },
      { href: "/admin/music", label: "Music & Library", icon: Music, permission: "music.view", description: "The music sources and what is listened to.", planned: ["Source status and daily allowances", "Listening totals by source"] },
      { href: "/admin/playlists", label: "Playlists", icon: ListMusic, permission: "playlists.view", description: "Members' playlists.", planned: ["Find a playlist", "Remove a playlist that breaks the rules"] },
      { href: "/admin/social", label: "Social Activity", icon: MessagesSquare, permission: "social.view", description: "Friendships, follows and activity.", planned: ["Totals and trends, without reading private messages"] },
    ],
  },
  {
    label: "Safety",
    sections: [{ href: "/admin/moderation", label: "Moderation & Reports", icon: ShieldAlert, permission: "moderation.view", description: "Reports from members and what was done about them.", planned: ["The report queue", "Decide a report, with a note", "Remove content"] }],
  },
  {
    label: "Insights",
    sections: [{ href: "/admin/analytics", label: "Analytics", icon: BarChart3, permission: "analytics.view", description: "How SONORA is used over time.", planned: ["Growth and retention", "Listening over time"] }],
  },
  {
    label: "Platform",
    sections: [
      { href: "/admin/integrations", label: "Integrations", icon: Plug, permission: "integrations.view", description: "Spotify, YouTube and the other services.", planned: ["Which services are set up", "Allowance used today"] },
      { href: "/admin/notifications", label: "Notifications", icon: Bell, permission: "notifications.view", description: "Messages from SONORA to its members.", planned: ["Announcements to members"] },
      { href: "/admin/system", label: "System Health", icon: Activity, permission: "system.view", description: "Whether the platform is working.", planned: ["Health checks over time", "Error reports from browsers", "The audit log"] },
      { href: "/admin/settings", label: "Settings", icon: Settings, permission: "settings.account", description: "Your administrator account.", planned: [] },
    ],
  },
];

export const ADMIN_SECTIONS: readonly AdminSection[] = ADMIN_GROUPS.flatMap((group) => group.sections);

export function groupsFor(role: AdminRole) {
  return ADMIN_GROUPS.map((group) => ({ label: group.label, sections: group.sections.filter((section) => can(role, section.permission)) })).filter((group) => group.sections.length > 0);
}

export function sectionFor(pathname: string): { group: string; section: AdminSection } | null {
  for (const group of ADMIN_GROUPS) {
    const section = group.sections.find((candidate) => pathname === candidate.href || pathname.startsWith(`${candidate.href}/`));
    if (section) return { group: group.label, section };
  }
  return null;
}
