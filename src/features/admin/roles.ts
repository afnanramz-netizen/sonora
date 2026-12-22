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
  // The directory and a person's profile. Moderators need it to do their work; they never see an email address.
  "users.view": [...LEADS, "moderator", "support"],
  "users.email": [...LEADS, "support"],
  "users.notes": [...LEADS, "moderator", "support"],
  "users.warn": [...LEADS, "moderator"],
  "users.suspend": [...LEADS, "moderator"],
  "users.deactivate": LEADS,
  "users.roles": LEADS,
  "users.export": LEADS,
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
  | "admin_recent_activity"
  // Migration 26 (user management)
  | "admin_users_list"
  | "admin_users_summary"
  | "admin_users_insights"
  | "admin_user_detail"
  | "admin_user_history"
  | "admin_user_notes"
  | "admin_user_note_add"
  | "admin_user_note_update"
  | "admin_user_note_delete"
  | "admin_users_export"
  | "admin_user_suspend"
  | "admin_user_restore"
  | "admin_user_warn"
  | "admin_user_deactivate"
  | "admin_user_set_role"
  | "admin_set_role",
  readonly AdminRole[]
> = {
  admin_dashboard_metrics: EVERYONE,
  admin_platform_activity: EVERYONE,
  admin_live_rooms: PERMISSIONS["rooms.view"],
  // Stage 01's own list: it never changed when moderators gained the user directory.
  admin_recent_registrations: [...LEADS, "support"],
  admin_popular_tracks: PERMISSIONS["music.view"],
  admin_moderation_overview: PERMISSIONS["moderation.view"],
  admin_audit_recent: PERMISSIONS["audit.view"],
  admin_overview: EVERYONE,
  admin_live_rooms_detail: PERMISSIONS["rooms.view"],
  admin_recent_activity: EVERYONE,
  // Migration 26 (user management)
  admin_users_list: PERMISSIONS["users.view"],
  admin_users_summary: PERMISSIONS["users.view"],
  admin_users_insights: PERMISSIONS["users.view"],
  admin_user_detail: PERMISSIONS["users.view"],
  admin_user_history: PERMISSIONS["users.view"],
  admin_user_notes: PERMISSIONS["users.notes"],
  admin_user_note_add: PERMISSIONS["users.notes"],
  admin_user_note_update: PERMISSIONS["users.notes"],
  admin_user_note_delete: PERMISSIONS["users.notes"],
  admin_users_export: PERMISSIONS["users.export"],
  admin_user_suspend: PERMISSIONS["users.suspend"],
  admin_user_restore: PERMISSIONS["users.suspend"],
  admin_user_warn: PERMISSIONS["users.warn"],
  admin_user_deactivate: PERMISSIONS["users.deactivate"],
  admin_user_set_role: PERMISSIONS["users.roles"],
  admin_set_role: ["super_admin"],
};
