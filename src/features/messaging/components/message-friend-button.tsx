"use client";

import { Loader2, MessageSquare } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";

import { useInbox } from "../chat-provider";

/** "Message" on a friend: finds or starts the private conversation, then opens it. */
export function MessageFriendButton({ friendId, name }: { friendId: string; name: string }) {
  const router = useRouter();
  const toast = useToast();
  const { controller } = useInbox();
  const [busy, setBusy] = useState(false);

  const open = async () => {
    setBusy(true);
    const id = await controller.openConversation(friendId);
    setBusy(false);
    if (id) {
      router.push(`/messages/${id}`);
    } else {
      toast({ title: `Could not message ${name}`, description: controller.getSnapshot().notice ?? "Try again in a moment.", tone: "warning" });
      controller.dismissNotice();
    }
  };

  return (
    <Button size="sm" variant="secondary" onClick={() => void open()} disabled={busy}>
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <MessageSquare className="size-4" aria-hidden="true" />} Message
      <span className="sr-only"> {name}</span>
    </Button>
  );
}
