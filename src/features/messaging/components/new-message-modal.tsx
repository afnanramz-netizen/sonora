"use client";

import { Loader2, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { Avatar } from "@/components/ui/avatar";
import { Modal } from "@/components/ui/modal";
import { Problem, getJson } from "@/features/library/api-client";
import { hueFromId } from "@/lib/profiles/profile";
import type { Friend, FriendsOverview } from "@/types/friends";

import { useInbox } from "../chat-provider";

/** Pick a friend to message. Only friends are offered: the database allows nothing else. */
export function NewMessageModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { controller } = useInbox();
  const [state, setState] = useState<{ status: "loading" | "ready" | "failed"; friends: Friend[]; error: string | null }>({ status: "loading", friends: [], error: null });
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const aborter = new AbortController();
    getJson<FriendsOverview>("/api/v1/friends", aborter.signal).then(
      (overview) => setState({ status: "ready", friends: [...overview.friends], error: null }),
      (error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setState({ status: "failed", friends: [], error: error instanceof Problem ? error.message : "Your friends could not be loaded." });
      },
    );
    return () => aborter.abort();
  }, [open]);

  const shown = useMemo(() => {
    const term = query.trim().toLowerCase();
    return state.friends.filter((friend) => !term || `${friend.displayName} ${friend.username}`.toLowerCase().includes(term));
  }, [state.friends, query]);

  const start = async (friend: Friend) => {
    setBusyId(friend.userId);
    setProblem(null);
    const id = await controller.openConversation(friend.userId);
    setBusyId(null);
    if (id) {
      onClose();
      router.push(`/messages/${id}`);
    } else {
      setProblem(controller.getSnapshot().notice ?? "The conversation could not be opened.");
      controller.dismissNotice();
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="New message" description="Choose a friend to write to." size="sm">
      <div className="flex h-11 items-center gap-2 rounded-full border border-control-edge bg-ink/5 px-4 focus-within:border-accent">
        <Search className="size-4 text-ink-muted" aria-hidden="true" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search your friends" placeholder="Search friends" className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-faint" />
      </div>
      <div className="mt-3 max-h-80 overflow-y-auto" aria-live="polite">
        {state.status === "loading" ? <p className="flex items-center justify-center gap-2 py-8 text-sm text-ink-muted"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading your friends…</p> : null}
        {state.status === "failed" ? <p role="alert" className="py-8 text-center text-sm text-danger">{state.error}</p> : null}
        {state.status === "ready" && state.friends.length === 0 ? (
          <p className="py-8 text-center text-sm leading-6 text-ink-muted">
            You can message friends. <Link href="/friends" onClick={onClose} className="font-semibold text-accent-text underline">Add a friend</Link> first.
          </p>
        ) : null}
        {state.status === "ready" && state.friends.length > 0 && shown.length === 0 ? <p className="py-8 text-center text-sm text-ink-muted">No friend matches “{query.trim()}”.</p> : null}
        <ul className="space-y-1">
          {shown.map((friend) => (
            <li key={friend.userId}>
              <button type="button" disabled={busyId !== null} onClick={() => void start(friend)} className="flex w-full items-center gap-3 rounded-control px-2 py-2 text-left hover:bg-ink/10 focus-visible:bg-ink/10 disabled:opacity-60">
                <Avatar name={friend.displayName} hue={hueFromId(friend.userId)} src={friend.avatarUrl} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{friend.displayName}</span>
                  <span className="block truncate text-xs text-ink-muted">@{friend.username}</span>
                </span>
                {busyId === friend.userId ? <Loader2 className="size-4 animate-spin text-ink-muted" aria-hidden="true" /> : null}
              </button>
            </li>
          ))}
        </ul>
        {problem ? <p role="alert" className="pt-3 text-center text-sm text-danger">{problem}</p> : null}
      </div>
    </Modal>
  );
}
