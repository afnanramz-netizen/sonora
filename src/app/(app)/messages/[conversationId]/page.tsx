import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { PageSkeleton } from "@/components/ui/skeleton";
import { MessagesView } from "@/features/messaging/components/messages-view";
import { parseMessageLink } from "@/lib/messaging/text";

export const metadata: Metadata = { title: "Messages" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ConversationPageProps = {
  params: Promise<{ conversationId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** One conversation. A malformed address is "not found"; whether it is yours is decided by the database. */
export default function ConversationPage({ params, searchParams }: ConversationPageProps) {
  return (
    <Suspense fallback={<PageSkeleton label="Opening the conversation" />}>
      <ConversationLoader params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ConversationLoader({ params, searchParams }: ConversationPageProps) {
  const { conversationId } = await params;
  if (!UUID.test(conversationId)) notFound();
  const query = await searchParams;
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? null;
  return <MessagesView conversationId={conversationId.toLowerCase()} messageLink={parseMessageLink({ get: (name) => first(query[name]) })} />;
}
