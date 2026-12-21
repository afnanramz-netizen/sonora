/**
 * The Control Room's roles and what each may do. This is the one list the web
 * app uses; the database enforces the same rules in its own functions
 * (migration 24), and a test calls every function as every role to keep the two
 * the same. Hiding a menu item is only tidiness: the database is the lock.
 */
export const ADMIN_ROLES = ["super_admin", "admin", "moderator", "content_manager", "support"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === "string" && (ADMIN_ROLES as readonly string[]).includes(value);
}

export const ROLE_LABEL: Record<AdminRole, string> = {
  super_admin: "Super admin",
  admin: "Admin",
  moderator: "Moderator",
  content_manager: "Content manager",
  support: "Support",
};

const EVERYONE = ADMIN_ROLES;
const LEADS = ["super_admin", "admin"] as const;

/** Which roles may see each part of the Control Room. */
export const PERMISSIONS = {
  "dashboard.view": EVERYONE,
  "users.view": [...LEADS, "support"],
  "rooms.view": [...LEADS, "moderator", "support"],
  "music.view": [...LEADS, "content_manager"],
  "playlists.view": [...LEADS, "content_manager"],
  "social.view": [...LEADS, "moderator"],
  "moderation.view": [...LEADS, "moderator"],
  "analytics.view": LEADS,
  "integrations.view": LEADS,
  "notifications.view": LEADS,
  "system.view": LEADS,
  "settings.account": EVERYONE,
  "audit.view": LEADS,
  "roles.manage": ["super_admin"],
} as const satisfies Record<string, readonly AdminRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: AdminRole, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly AdminRole[]).includes(role);
}

/** Who the database lets call each of its reading functions (checked against the real SQL by a test). */
export const FUNCTION_ROLES: Record<
  | "admin_dashboard_metrics"
  | "admin_platform_activity"
  | "admin_live_rooms"
  | "admin_recent_registrations"
  | "admin_popular_tracks"
  | "admin_moderation_overview"
  | "admin_audit_recent"
  // Migration 25 (the Overview). The activity feed also hides, per role, the kinds of event that role may not see.
  | "admin_overview"
  | "admin_live_rooms_detail"
  | "admin_recent_activity",
  readonly AdminRole[]
> = {
  admin_dashboard_metrics: EVERYONE,
  admin_platform_activity: EVERYONE,
  admin_live_rooms: PERMISSIONS["rooms.view"],
  admin_recent_registrations: PERMISSIONS["users.view"],
  admin_popular_tracks: PERMISSIONS["music.view"],
  admin_moderation_overview: PERMISSIONS["moderation.view"],
  admin_audit_recent: PERMISSIONS["audit.view"],
  admin_overview: EVERYONE,
  admin_live_rooms_detail: PERMISSIONS["rooms.view"],
  admin_recent_activity: EVERYONE,
};
