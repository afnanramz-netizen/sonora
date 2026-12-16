"use client";

import { Check, Clock, MailPlus, RefreshCw, SearchX, UserMinus, UserPlus, Users, X } from "lucide-react";
import { useMemo, useState, useTransition } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { useViewer } from "@/components/providers/auth-provider";
import { useToast } from "@/components/providers/toast-provider";
import { FriendCard } from "@/components/social/friend-card";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormAlert } from "@/components/ui/form-alert";
import { SearchBar } from "@/components/ui/search-bar";
import { Tabs, panelId, tabId } from "@/components/ui/tabs";
import { hueFromId } from "@/lib/profiles/profile";
import { formatDate } from "@/lib/format";
import type { Friend, FriendRequest, FriendsOverview } from "@/types/friends";
import { removeFriendshipAction, respondFriendRequestAction } from "@/features/friends/actions";
import { MessageFriendButton } from "@/features/messaging/components/message-friend-button";

import { AddFriendModal } from "./add-friend-modal";
import { DestinationStage } from "@/features/universe/destinations/destination-stage";
import { friendFigures, friendsCaption } from "@/features/universe/destinations/destination-data";

import { useFriends } from "../use-friends";
import { attempt } from "@/lib/actions/attempt";

type FriendTab = "friends" | "requests" | "sent";

const person = (item: { userId: string; displayName: string; username: string; avatarUrl: string | null }) => ({
  id: item.userId,
  name: item.displayName,
  username: item.username,
  hue: hueFromId(item.userId),
  avatarUrl: item.avatarUrl,
});

const matches = (query: string, item: { displayName: string; username: string }) =>
  `${item.displayName} ${item.username}`.toLowerCase().includes(query.trim().toLowerCase());

/**
 * Friends: your real friend list, requests people sent you, and requests you
 * sent. Changes are saved through the database's own friend functions, so the
 * other person sees them too; the page updates itself when something changes.
 */
export function FriendsView({ initial }: { initial: FriendsOverview }) {
  const toast = useToast();
  const { viewer } = useViewer();
  const { overview, failure, reload, live } = useFriends(initial, viewer.id);
  const [tab, setTab] = useState<FriendTab>("friends");
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const friends = useMemo(() => overview.friends.filter((friend) => matches(query, friend)), [overview.friends, query]);
  const incoming = useMemo(() => overview.incoming.filter((request) => matches(query, request)), [overview.incoming, query]);
  const outgoing = useMemo(() => overview.outgoing.filter((request) => matches(query, request)), [overview.outgoing, query]);

  function respond(request: FriendRequest, accept: boolean) {
    setBusyId(request.requestId);
    startTransition(async () => {
      const result = await attempt(() => respondFriendRequestAction({ friendshipId: request.requestId, accept }));
      setBusyId(null);
      if (!result.ok) {
        toast({ title: result.error.message, tone: "warning" });
        void reload();
        return;
      }
      toast(
        result.data.outcome === "accepted"
          ? { title: `You and ${request.displayName} are now friends`, tone: "success" }
          : { title: `Declined ${request.displayName}`, tone: "info" },
      );
      void reload();
    });
  }

  function remove(id: string, name: string, kind: "friend" | "request") {
    setBusyId(id);
    startTransition(async () => {
      const result = await attempt(() => removeFriendshipAction({ friendshipId: id }));
      setBusyId(null);
      setConfirmingRemove(null);
      if (!result.ok) {
        toast({ title: result.error.message, tone: "warning" });
        void reload();
        return;
      }
      toast({ title: kind === "friend" ? `Removed ${name}` : `Request to ${name} cancelled`, tone: "info" });
      void reload();
    });
  }

  function sent(username: string, outcome: "requested" | "accepted") {
    toast(
      outcome === "accepted"
        ? { title: `You and @${username} are now friends`, description: "They had already asked you.", tone: "success" }
        : { title: `Request sent to @${username}`, description: "They will see it the next time they open Friends.", tone: "success" },
    );
    void reload();
  }

  const tabs = [
    { id: "friends", label: `Friends (${overview.friends.length})` },
    {
      id: "requests",
      label: (
        <span className="inline-flex items-center gap-2">
          Requests
          {overview.incoming.length > 0 ? (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-danger px-1.5 text-[11px] font-bold text-danger-ink">
              {overview.incoming.length}
              <span className="sr-only"> waiting for your answer</span>
            </span>
          ) : null}
        </span>
      ),
    },
    { id: "sent", label: `Sent (${overview.outgoing.length})` },
  ];

  const searching = query.trim() !== "";

  return (
    <div>
      <PageHeader
        title="Friends"
        description="Your friends on SONORA. Add people by username, then invite them to your rooms."
        actions={
          <Button onClick={() => setAdding(true)}>
            <UserPlus className="size-4" aria-hidden="true" /> Add friend
          </Button>
        }
      />

      <DestinationStage
        kind="friends"
        caption={friendsCaption(overview.friends.length, overview.incoming.length)}
        people={friendFigures(overview.friends)}
        onCore={() => setAdding(true)}
        coreHint="Add a friend"
      />

      {failure ? (
        <FormAlert tone="danger" className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{failure}</span>
            <Button size="sm" variant="secondary" onClick={() => void reload()}>
              <RefreshCw className="size-4" aria-hidden="true" /> Try again
            </Button>
          </div>
        </FormAlert>
      ) : null}

      <div className="mt-8 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <Tabs tabs={tabs} value={tab} onChange={(id) => setTab(id as FriendTab)} prefix="friends" label="Friend lists" />
        <SearchBar value={query} onChange={setQuery} label="Search friends" placeholder="Search by name or username..." className="w-full lg:max-w-sm" />
      </div>

      <section role="tabpanel" id={panelId("friends", tab)} aria-labelledby={tabId("friends", tab)} className="mt-8 min-w-0">
        {tab === "friends" ? (
          friends.length > 0 ? (
            <>
              <p className="mb-4 text-sm text-ink-muted" role="status">
                {friends.length} {friends.length === 1 ? "friend" : "friends"}
                {searching ? " match your search" : ""}
              </p>
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {friends.map((friend: Friend) => (
                  <li key={friend.friendshipId}>
                    <FriendCard
                      user={person(friend)}
                      profileHref={`/u/${friend.username}`}
                      line={`Friends since ${formatDate(friend.since)}`}
                      actions={
                        confirmingRemove === friend.friendshipId ? (
                          <>
                            <Button size="sm" variant="danger" disabled={busyId === friend.friendshipId} onClick={() => remove(friend.friendshipId, friend.displayName, "friend")}>
                              Yes, remove<span className="sr-only"> {friend.displayName}</span>
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setConfirmingRemove(null)}>
                              Keep
                            </Button>
                          </>
                        ) : (
                          <>
                            <MessageFriendButton friendId={friend.userId} name={friend.displayName} />
                            <Button size="sm" variant="ghost" onClick={() => setConfirmingRemove(friend.friendshipId)} className="text-ink-faint hover:text-danger">
                              <UserMinus className="size-4" aria-hidden="true" /> Remove
                              <span className="sr-only"> {friend.displayName}</span>
                            </Button>
                          </>
                        )
                      }
                    />
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <EmptyState
              icon={searching ? <SearchX className="size-6" /> : <Users className="size-6" />}
              title={searching ? "No friends match" : "No friends yet"}
              description={searching ? `Nothing matches “${query.trim()}”. Check the spelling or clear the search.` : "Add a friend by username. Once they accept, you can invite them to your rooms."}
              action={
                searching ? (
                  <Button variant="secondary" onClick={() => setQuery("")}>
                    Clear search
                  </Button>
                ) : (
                  <Button onClick={() => setAdding(true)}>
                    <UserPlus className="size-4" aria-hidden="true" /> Add friend
                  </Button>
                )
              }
            />
          )
        ) : null}

        {tab === "requests" ? (
          incoming.length > 0 ? (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {incoming.map((request) => (
                <li key={request.requestId}>
                  <FriendCard
                    user={person(request)}
                    profileHref={`/u/${request.username}`}
                    line={`Asked ${formatDate(request.sentAt)}`}
                    actions={
                      <>
                        <Button size="sm" disabled={busyId === request.requestId} onClick={() => respond(request, true)}>
                          <Check className="size-4" aria-hidden="true" /> Accept
                          <span className="sr-only"> {request.displayName}</span>
                        </Button>
                        <Button size="sm" variant="secondary" disabled={busyId === request.requestId} onClick={() => respond(request, false)}>
                          <X className="size-4" aria-hidden="true" /> Decline
                          <span className="sr-only"> {request.displayName}</span>
                        </Button>
                      </>
                    }
                  />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              icon={<MailPlus className="size-6" />}
              title={searching ? "No requests match" : "No requests waiting"}
              description="When someone asks to be your friend, the request shows up here."
            />
          )
        ) : null}

        {tab === "sent" ? (
          outgoing.length > 0 ? (
            <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {outgoing.map((request) => (
                <li key={request.requestId}>
                  <FriendCard
                    user={person(request)}
                    profileHref={`/u/${request.username}`}
                    line={`Waiting since ${formatDate(request.sentAt)}`}
                    actions={
                      <Button size="sm" variant="secondary" disabled={busyId === request.requestId} onClick={() => remove(request.requestId, request.displayName, "request")}>
                        <Clock className="size-4" aria-hidden="true" /> Cancel request
                        <span className="sr-only"> to {request.displayName}</span>
                      </Button>
                    }
                  />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={<Clock className="size-6" />} title={searching ? "No requests match" : "No requests sent"} description="Requests you send wait here until the other person answers." />
          )
        ) : null}
      </section>

      {live === "polling" ? (
        <p className="mt-8 text-xs text-ink-faint">Live updates are not connected, so this page checks for changes every few seconds.</p>
      ) : null}

      <AddFriendModal open={adding} onClose={() => setAdding(false)} onSent={sent} />
    </div>
  );
}
