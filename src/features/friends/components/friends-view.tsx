"use client";

import { Check, Clock, MailPlus, SearchX, Send, UserMinus, UserPlus, Users, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { useViewer } from "@/components/providers/auth-provider";
import { useToast } from "@/components/providers/toast-provider";
import { FriendCard } from "@/components/social/friend-card";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { GlassCard } from "@/components/ui/glass-card";
import { SearchBar } from "@/components/ui/search-bar";
import { Tabs, panelId, tabId } from "@/components/ui/tabs";
import { formatRelativeMinutes } from "@/lib/format";
import { friendInvitations, friends as initialFriends } from "@/lib/mock-data/friends";
import { getUser } from "@/lib/mock-data/lookup";
import { recentActivity } from "@/lib/mock-data/notifications";
import { demoUsers } from "@/lib/mock-data/users";
import { filterFriends, type FriendListTab } from "@/lib/search/filter";
import { cn } from "@/lib/utils/cn";
import type { Friend, FriendInvitation } from "@/types/content";

import { AddFriendModal } from "./add-friend-modal";

/**
 * Friends: a searchable list, incoming requests you can accept or decline, and
 * outgoing requests. All changes are kept in this page's state only.
 */
export function FriendsView() {
  const toast = useToast();
  const { viewer } = useViewer();
  const [tab, setTab] = useState<FriendListTab>("all");
  const [query, setQuery] = useState("");
  const [friendList, setFriendList] = useState<readonly Friend[]>(initialFriends);
  const [requests, setRequests] = useState<readonly FriendInvitation[]>(friendInvitations);
  const [sent, setSent] = useState<readonly string[]>([]);
  const [adding, setAdding] = useState(false);

  const onlineCount = friendList.filter((friend) => friend.status === "online").length;

  const visible = useMemo(
    () => filterFriends(friendList, query, tab === "online"),
    [friendList, query, tab],
  );
  const visibleRequests = useMemo(
    () =>
      requests.filter((request) =>
        `${request.name} ${request.username} ${request.note}`.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [requests, query],
  );

  function accept(request: FriendInvitation) {
    setRequests((current) => current.filter((item) => item.id !== request.id));
    setFriendList((current) => [
      ...current,
      { id: request.id, name: request.name, username: request.username, hue: request.hue, status: "online", statusLine: "Just became friends" },
    ]);
    toast({ title: `You and ${request.name} are now friends`, description: "Demo only. Nothing was saved.", tone: "success" });
  }

  function decline(request: FriendInvitation) {
    setRequests((current) => current.filter((item) => item.id !== request.id));
    toast({ title: `Declined ${request.name}`, tone: "info" });
  }

  function remove(friend: Friend) {
    setFriendList((current) => current.filter((item) => item.id !== friend.id));
    toast({ title: `Removed ${friend.name}`, description: "Demo only. Reload the page to restore the list.", tone: "info" });
  }

  function addByUsername(username: string): string | undefined {
    if (friendList.some((friend) => friend.username === username)) return "You are already friends with them.";
    if (sent.includes(username)) return "You already sent a request to them.";
    if (username === viewer.profile.username) return "That is you.";
    if (!demoUsers.some((user) => user.username === username)) {
      return "No one in the demo has that username. Try ravimenon or priyanair.";
    }
    setSent((current) => [...current, username]);
    toast({ title: `Request sent to @${username}`, description: "Demo only. Nobody was notified.", tone: "success" });
    return undefined;
  }

  const sentUsers = sent.flatMap((username) => {
    const user = demoUsers.find((candidate) => candidate.username === username);
    return user ? [user] : [];
  });

  const tabs = [
    { id: "all", label: `All (${friendList.length})` },
    { id: "online", label: `Online (${onlineCount})` },
    {
      id: "requests",
      label: (
        <span className="inline-flex items-center gap-2">
          Requests
          {requests.length > 0 ? (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-danger px-1.5 text-[11px] font-bold text-danger-ink">
              {requests.length}
            </span>
          ) : null}
        </span>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Friends"
        description="See who is around and jump into their room. Everyone here is a made-up person."
        actions={
          <Button onClick={() => setAdding(true)}>
            <UserPlus className="size-4" aria-hidden="true" /> Add friend
          </Button>
        }
      />

      <div className="mt-8 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <Tabs tabs={tabs} value={tab} onChange={(id) => setTab(id as FriendListTab)} prefix="friends" label="Friend lists" />
        <SearchBar
          value={query}
          onChange={setQuery}
          label="Search friends"
          placeholder="Search friends..."
          className="w-full lg:max-w-sm"
        />
      </div>

      <div className="mt-8 grid gap-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <section
          role="tabpanel"
          id={panelId("friends", tab)}
          aria-labelledby={tabId("friends", tab)}
          className="min-w-0"
        >
          {tab === "requests" ? (
            <div className="space-y-8">
              {visibleRequests.length > 0 ? (
                <ul className="grid gap-4 sm:grid-cols-2">
                  {visibleRequests.map((request) => (
                    <li key={request.id}>
                      <FriendCard
                        user={request}
                        line={`${request.note} · ${request.mutualFriends} mutual`}
                        actions={
                          <>
                            <Button size="sm" onClick={() => accept(request)}>
                              <Check className="size-4" aria-hidden="true" /> Accept
                              <span className="sr-only"> {request.name}</span>
                            </Button>
                            <Button size="sm" variant="secondary" onClick={() => decline(request)}>
                              <X className="size-4" aria-hidden="true" /> Decline
                              <span className="sr-only"> {request.name}</span>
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
                  title="No pending requests"
                  description="When someone asks to be your friend, the request shows up here."
                />
              )}

              {sentUsers.length > 0 ? (
                <div>
                  <h2 className="text-lg font-bold text-ink">Sent</h2>
                  <ul className="mt-4 grid gap-3 sm:grid-cols-2">
                    {sentUsers.map((user) => (
                      <li key={user.id} className="glass flex items-center gap-3 rounded-card p-3.5">
                        <Avatar name={user.name} hue={user.hue} size="md" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold text-ink">{user.name}</p>
                          <p className="truncate text-xs text-ink-muted">@{user.username}</p>
                        </div>
                        <Badge tone="pending">
                          <Clock className="size-3" aria-hidden="true" /> Pending
                        </Badge>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : visible.length > 0 ? (
            <>
              <p className="mb-4 text-sm text-ink-muted" role="status">
                {visible.length} {visible.length === 1 ? "friend" : "friends"}
                {query.trim() ? " match your search" : ""}
              </p>
              <ul className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
                {visible.map((friend) => (
                  <li key={friend.id}>
                    <FriendCard
                      user={friend}
                      status={friend.status}
                      line={friend.statusLine}
                      actions={
                        <>
                          {friend.roomId ? (
                            <Link
                              href={`/rooms/${friend.roomId}`}
                              className={buttonClasses({ size: "sm" })}
                            >
                              Join room<span className="sr-only"> with {friend.name}</span>
                            </Link>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={friend.status === "offline"}
                              onClick={() =>
                                toast({
                                  title: `Invite sent to ${friend.name}`,
                                  description: "Demo only. Nobody was notified.",
                                  tone: "success",
                                })
                              }
                            >
                              <Send className="size-4" aria-hidden="true" /> Invite
                              <span className="sr-only"> {friend.name} to a room</span>
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => remove(friend)}
                            className={cn("text-ink-faint hover:text-danger")}
                          >
                            <UserMinus className="size-4" aria-hidden="true" /> Remove
                            <span className="sr-only"> {friend.name}</span>
                          </Button>
                        </>
                      }
                    />
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <EmptyState
              icon={query.trim() ? <SearchX className="size-6" /> : <Users className="size-6" />}
              title={query.trim() ? "No friends match" : tab === "online" ? "Nobody is online" : "No friends yet"}
              description={
                query.trim()
                  ? `Nothing matches “${query.trim()}”. Check the spelling or clear the search.`
                  : "Add a friend to see what they are listening to."
              }
              action={
                query.trim() ? (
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
          )}
        </section>

        <aside aria-label="Friend activity" className="min-w-0">
          <GlassCard as="section" aria-labelledby="friend-activity-heading" padded>
            <h2 id="friend-activity-heading" className="text-lg font-bold text-ink">
              Friend activity
            </h2>
            <ul className="mt-4 space-y-4">
              {recentActivity.map((item) => {
                const user = getUser(item.userId);
                return (
                  <li key={item.id} className="flex items-start gap-3">
                    {user ? <Avatar name={user.name} hue={user.hue} size="sm" /> : null}
                    <p className="min-w-0 text-sm leading-5 text-ink-muted">
                      <span className="font-bold text-ink">{user?.name.split(" ")[0]}</span> {item.text}
                      <span className="block text-xs text-ink-faint">{formatRelativeMinutes(item.minutesAgo)}</span>
                    </p>
                  </li>
                );
              })}
            </ul>
            <p className="mt-5 text-xs text-ink-faint">Sample activity for the preview.</p>
          </GlassCard>
        </aside>
      </div>

      <AddFriendModal open={adding} onClose={() => setAdding(false)} onAdd={addByUsername} />
    </div>
  );
}
