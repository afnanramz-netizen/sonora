import type { Metadata } from "next";

import { MessagesView } from "@/features/messaging/components/messages-view";

export const metadata: Metadata = { title: "Messages" };

/** Your private conversations. Everything on the page is read with your own login; the database only returns what you are part of. */
export default function MessagesPage() {
  return <MessagesView conversationId={null} messageLink={null} />;
}
