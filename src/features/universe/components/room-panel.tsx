"use client";

import { RotateCcw, RotateCw, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { CreateRoomButton } from "@/components/rooms/create-room-button";
import { useToast } from "@/components/providers/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { FormAlert } from "@/components/ui/form-alert";
import { IconButton } from "@/components/ui/icon-button";
import { ActivityIndicators, TagChips } from "@/features/discovery/components/community-bits";
import { joinRoomAction } from "@/features/live-rooms/actions";
import { RoomCover } from "@/features/live-rooms/components/room-cover";
import { SourceBadge } from "@/features/live-rooms/components/source-badge";
import { useMediaQuery } from "@/hooks/use-media-query";
import { hueFromId } from "@/lib/profiles/profile";
import type { DiscoverRoom } from "@/lib/rooms/types";
import { cn } from "@/lib/utils/cn";

import { useHoverState, useInteractionStore } from "../hooks/use-interaction";
import { useUniverseRooms } from "../hooks/use-universe-rooms";
import { availabilityOf, FIGURE_LIMIT, shownRoom, visiblePeople, type EnvironmentView } from "../rooms/adapter";
import type { RoomsStore } from "../rooms/rooms-store";
import { ROOM_PANEL_ID, roomButtonId } from "./room-selector";
import { attempt } from "@/lib/actions/attempt";

const STALE_ON_OPEN_MS = 30_000;
const RELATION = { host: "Host", moderator: "Co-host", friend: "Your friend", member: "Member" } as const;

/** One real room: only what the room list returns to someone who has not joined. */
function RoomDetails({ view, room, rooms }: { view: EnvironmentView; room: DiscoverRoom; rooms: RoomsStore }) {
  const router = useRouter();
  const toast = useToast();
  const interaction = useInteractionStore();
  const [joining, startJoin] = useTransition();
  const [failure, setFailure] = useState<{ roomId: string; message: string } | null>(null);
  const availability = availabilityOf(room);
  const people = visiblePeople(room, FIGURE_LIMIT[view.identity]);

  /** The app's own join: the server checks the login, the room, its privacy and its size again. */
  function join() {
    setFailure(null);
    startJoin(async () => {
      try {
        const result = await attempt(() => joinRoomAction({ roomId: room.id }));
        if (!result.ok) {
          setFailure({ roomId: room.id, message: result.error.message });
          rooms.reload(); // it may have filled up or closed meanwhile
          return;
        }
        toast({ title: `You joined ${room.name}`, tone: "success" });
        router.push(`/rooms/${result.data.roomId}`);
      } catch {
        setFailure({ roomId: room.id, message: "SONORA could not reach its server. Check your connection and try again." });
      }
    });
  }

  return (
    <>
      <RoomCover roomId={room.id} coverUrl={room.coverUrl} className="mt-3 h-14 rounded-card" iconClassName="size-5" />
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold text-ink-muted">
        <SourceBadge source={room.source} />
        <span>{room.category}</span>
      </div>
      {room.description ? <p className="mt-2 line-clamp-3 text-sm leading-6 text-ink-muted">{room.description}</p> : null}

      <dl className="mt-3 space-y-1.5 text-sm text-ink">
        <div className="flex items-center gap-2">
          <dt className="text-ink-faint">Host</dt>
          <dd className="min-w-0">
            <Link href={`/u/${room.host.username}`} data-cursor="View profile" className="inline-flex min-h-8 items-center gap-2 font-semibold hover:underline">
              <Avatar name={room.host.displayName} hue={hueFromId(room.host.id)} src={room.host.avatarUrl} size="sm" />
              <span className="truncate">{room.host.displayName}</span>
            </Link>
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-faint">Members</dt>
          <dd>
            {room.memberCount} of {room.maxMembers}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-ink-faint">Playing</dt>
          <dd className="text-ink-muted">Shown once you are inside</dd>
        </div>
      </dl>

      {room.listeningNow === 0 ? <p className="mt-2 text-xs text-ink-muted">Quiet right now: nobody is listening.</p> : null}
      <ActivityIndicators community={room} className="mt-2" />
      <TagChips tags={room.tags} className="mt-2" />

      {people.length > 1 ? (
        <ul aria-label="People you can see from outside" className="mt-3 flex flex-wrap gap-1.5">
          {people.map((person, index) => (
            <li key={person.id}>
              <Link
                href={`/u/${person.username}`}
                data-cursor="View profile"
                title={`${person.name} (${RELATION[person.relation ?? "friend"]})`}
                aria-label={`${person.name}, ${RELATION[person.relation ?? "friend"]}`}
                onFocus={() => interaction.hover({ kind: "person", room: view.identity, index })}
                onBlur={() => interaction.hover(null)}
                className="block rounded-full"
              >
                <Avatar name={person.name ?? ""} hue={hueFromId(person.id)} src={person.avatarUrl} size="sm" />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      {failure?.roomId === room.id ? <FormAlert tone="danger" className="mt-3">{failure.message}</FormAlert> : null}

      <div className="mt-4 flex flex-col gap-2">
        {availability === "member" ? (
          <Button href={`/rooms/${room.id}`} data-magnetic="" data-cursor="Open room">
            Open room
          </Button>
        ) : availability === "open" ? (
          <Button onClick={join} disabled={joining} data-magnetic="" data-cursor="Join room">
            {joining ? "Joining…" : "Join room"}
          </Button>
        ) : (
          <p data-cursor="Room unavailable" className="rounded-card border border-line-strong px-4 py-3 text-center text-sm font-semibold text-ink-muted">
            This room is full ({room.memberCount} of {room.maxMembers})
          </p>
        )}
        <CreateRoomButton variant="secondary" size="md" icon={false}>
          Create your own room
        </CreateRoomButton>
      </div>

      {view.rooms.length > 1 ? (
        <div className="mt-4">
          <h3 className="text-xs font-semibold text-ink-faint">
            {view.rooms.length} rooms in {view.name}
          </h3>
          <ul className="mt-1.5 space-y-1">
            {view.rooms.map((other) => (
              <li key={other.id}>
                <button
                  type="button"
                  aria-current={other.id === room.id ? "true" : undefined}
                  data-cursor="View details"
                  onClick={() => rooms.pick(view.identity, other.id)}
                  className={cn(
                    "flex min-h-11 w-full items-center justify-between gap-3 rounded-control border px-3 text-left text-sm",
                    other.id === room.id ? "border-line-strong bg-surface-raised text-ink" : "border-transparent text-ink-muted hover:text-ink",
                  )}
                >
                  <span className="truncate font-semibold">{other.name}</span>
                  <span className="shrink-0 text-xs">{other.listeningNow > 0 ? `${other.listeningNow} listening` : `${other.memberCount} of ${other.maxMembers}`}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

/** What an environment says when it has no room to show. */
function EnvironmentNotice({ view, failure, rooms }: { view: EnvironmentView; failure: string | null; rooms: RoomsStore }) {
  if (view.status === "guest") {
    return (
      <>
        <p className="mt-2 text-sm leading-6 text-ink-muted">{view.description}</p>
        <p className="mt-2 text-sm leading-6 text-ink-muted">Sign in to see the rooms that are open here. {view.holds} appear in this space.</p>
        <div className="mt-4 flex flex-col gap-2">
          <Button href="/login?next=%2F" data-magnetic="">
            Sign in to see rooms
          </Button>
          <Button href="/login?next=%2Frooms" variant="secondary" size="md">
            Create your own room
          </Button>
        </div>
      </>
    );
  }
  if (view.status === "failed") {
    return (
      <>
        <FormAlert tone="danger" className="mt-3">{failure ?? "SONORA could not load the rooms."}</FormAlert>
        <div className="mt-4 flex flex-col gap-2">
          <Button onClick={() => rooms.reload()}>Try again</Button>
          <Button href="/login?next=%2F" variant="secondary" size="md">
            Sign in again
          </Button>
        </div>
      </>
    );
  }
  if (view.status === "empty") {
    return (
      <>
        <p className="mt-2 text-sm leading-6 text-ink-muted">{view.description}</p>
        <p className="mt-2 text-sm leading-6 text-ink">No open rooms here yet.</p>
        <p className="mt-1 text-xs leading-5 text-ink-faint">{view.holds} appear in this space when someone opens a public one.</p>
        <div className="mt-4 flex flex-col gap-2">
          <CreateRoomButton size="md" icon={false}>
            Create your own room
          </CreateRoomButton>
          <Button href="/rooms" variant="secondary" size="md">
            See your rooms
          </Button>
        </div>
      </>
    );
  }
  return (
    <p role="status" className="mt-3 text-sm text-ink-muted">
      Finding rooms…
    </p>
  );
}

/**
 * The preview of the environment you opened. For someone signed in it shows a real room from the public room
 * list (and the others in the same environment), with the app's own Join. It claims nothing the list does not
 * say: no track from outside a room, nobody beyond the host, co-hosts and your friends.
 */
export default function RoomPanel() {
  const interaction = useInteractionStore();
  const { selected, live3D } = useHoverState();
  const { snapshot, views, store } = useUniverseRooms();
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const heading = useRef<HTMLHeadingElement>(null);
  const view = views.find((entry) => entry.identity === selected);
  const room = view ? shownRoom(view, snapshot.picked[view.identity]) : null;

  function close(refocus: boolean) {
    if (!selected) return;
    const button = document.getElementById(roomButtonId(selected));
    interaction.hover(null);
    interaction.select(null);
    if (refocus) button?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!selected) return;
    heading.current?.focus({ preventScroll: true });
    store.refreshIfStale(STALE_ON_OPEN_MS, Date.now());
    const escape = (event: KeyboardEvent) => {
      // A dialog on top (Create a room) takes Escape first.
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog[open]")) close(true);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
    // close() only reads the stores and the current selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);

  if (!view) return null;

  return (
    <section
      id={ROOM_PANEL_ID}
      aria-labelledby={`${ROOM_PANEL_ID}-name`}
      data-room-id={room?.id}
      className={cn(
        "relative z-20 mx-4 mt-4 rounded-panel border border-line-strong bg-surface/95 p-5 text-left md:absolute md:top-40 md:mx-0 md:mt-0 md:max-h-[calc(100%-17.5rem)] md:w-[20rem] md:overflow-y-auto",
        view.identity === "pulse" ? "md:left-5" : "md:right-5",
      )}
    >
      <p className="pr-12 text-xs font-semibold text-accent-text">{room ? view.name : "Listening environment"}</p>
      <h2 ref={heading} tabIndex={-1} id={`${ROOM_PANEL_ID}-name`} className="mt-1 pr-12 font-display text-[1.75rem] leading-tight focus-visible:!outline-none">
        {room ? room.name : view.name}
      </h2>
      {/* After the name in reading order (focus lands on the name), though it sits in the top corner. */}
      <IconButton label="Close preview" tone="glass" className="absolute top-3 right-3" onClick={() => close(true)}>
        <X className="size-4" aria-hidden="true" />
      </IconButton>

      {room ? <RoomDetails key={room.id} view={view} room={room} rooms={store} /> : <EnvironmentNotice view={view} failure={snapshot.failure} rooms={store} />}

      {/* Turning only means something once the 3D is drawn. */}
      <div role="group" aria-label="View" className={cn("mt-3 items-center gap-2", live3D ? "flex" : "hidden")}>
        <IconButton label="Turn room left" tone="glass" onClick={() => interaction.turn(view.identity, -0.3)}>
          <RotateCcw className="size-4" aria-hidden="true" />
        </IconButton>
        <IconButton label="Turn room right" tone="glass" onClick={() => interaction.turn(view.identity, 0.3)}>
          <RotateCw className="size-4" aria-hidden="true" />
        </IconButton>
        <button type="button" onClick={() => interaction.resetView(view.identity, reducedMotion)} className="min-h-11 rounded-full px-3 text-sm font-semibold text-ink-muted hover:text-ink">
          Reset view
        </button>
      </div>
    </section>
  );
}
