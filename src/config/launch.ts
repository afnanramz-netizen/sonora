/**
 * Switches the owner flips BY HAND, each only after the thing has been tried for real (Phase 12E). They exist so the public
 * pages never say something works before someone has seen it work.
 */
export interface LaunchFlags {
  /**
   * Migration 21 has been run on the live project AND a person has tried "Download my data", "Delete account" and "Report" (a person and
   * a message) on the live site and seen them work. Until then the landing page and its FAQ say these are being checked before launch.
   */
  readonly accountTrustVerified: boolean;
}

export const launchFlags: LaunchFlags = {
  accountTrustVerified: false,
};
