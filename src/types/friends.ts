/** Friends, as the app sees them (camelCase views of database rows). */
export interface Friend {
  /** The friendship's own id (used to remove it). */
  readonly friendshipId: string;
  readonly userId: string;
  readonly username: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly since: string;
}

/** A friend request waiting for an answer, in either direction. */
export interface FriendRequest {
  readonly requestId: string;
  readonly userId: string;
  readonly username: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly sentAt: string;
}

export interface FriendsOverview {
  readonly friends: readonly Friend[];
  /** People who asked to be YOUR friend. */
  readonly incoming: readonly FriendRequest[];
  /** People YOU asked. */
  readonly outgoing: readonly FriendRequest[];
}
