import type { Metadata } from "next";

import { FriendsView } from "@/features/friends/components/friends-view";

export const metadata: Metadata = { title: "Friends" };

export default function FriendsPage() {
  return <FriendsView />;
}
