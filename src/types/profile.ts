/** A SONORA account's public face, as the app uses it (camelCase, with a ready avatar address). */
export interface Profile {
  id: string;
  username: string;
  displayName: string;
  /** Full public address of the picture, or null to show the generated avatar. */
  avatarUrl: string | null;
  bio: string;
  favoriteGenres: string[];
  listeningInterests: string[];
  /** ISO timestamp. */
  createdAt: string;
}

/** The signed-in person: who they are to the login system, plus their profile. */
export interface Viewer {
  id: string;
  email: string;
  /** True once the address has been confirmed through the emailed link. */
  emailVerified: boolean;
  profile: Profile;
}
