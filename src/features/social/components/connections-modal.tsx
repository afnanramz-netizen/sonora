"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { hueFromId } from "@/lib/profiles/profile";
import type { FollowPerson } from "@/lib/social/types";

import { listFollowsAction } from "../actions";

type State = { kind: "followers" | "following"; state: "error"; message: string } | { kind: "followers" | "following"; state: "ready"; people: FollowPerson[] };

/** Your own followers or the people you follow. Only ever opened on your own profile. */
export function ConnectionsModal({ kind, onClose }: { kind: "followers" | "following" | null; onClose: () => void }) {
  const [loaded, setLoaded] = useState<State | null>(null);

  useEffect(() => {
    if (!kind) return;
    let cancelled = false;
    void listFollowsAction({ kind }).then((result) => {
      if (cancelled) return;
      setLoaded(result.ok ? { kind, state: "ready", people: result.data.people } : { kind, state: "error", message: result.error.message });
    });
    return () => {
      cancelled = true;
    };
  }, [kind]);

  const current = kind && loaded && loaded.kind === kind ? loaded : null;
  const title = kind === "followers" ? "Your followers" : "People you follow";

  return (
    <Modal open={kind !== null} onClose={onClose} title={title} description={kind === "followers" ? "People who follow you. Only you can see this list." : "People you follow. Only you can see this list."}>
      {!current ? (
        <p className="flex items-center gap-2 text-sm text-ink-muted" role="status">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Loading…
        </p>
      ) : current.state === "error" ? (
        <p className="text-sm text-danger" role="alert">{current.message}</p>
      ) : current.people.length === 0 ? (
        <p className="text-sm text-ink-muted">{kind === "followers" ? "Nobody follows you yet. Set your profile to Everyone in Settings, Privacy, and people can find and follow you." : "You are not following anyone yet."}</p>
      ) : (
        <ul className="-mx-2 max-h-[60vh] overflow-y-auto">
          {current.people.map((person) => (
            <li key={person.id}>
              <Link href={`/u/${person.username}`} onClick={onClose} className="flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-ink/10">
                <Avatar name={person.displayName} hue={hueFromId(person.id)} src={person.avatarUrl} size="md" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{person.displayName}</span>
                  <span className="block truncate text-xs text-ink-faint">@{person.username}</span>
                </span>
                {person.isFriend ? <Badge tone="ready">Friend</Badge> : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
