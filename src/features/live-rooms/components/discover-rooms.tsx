"use client";

import { ChevronLeft, ChevronRight, DoorOpen, Flag, Lock, RefreshCw, SearchX, Users } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { useToast } from "@/components/providers/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Button, buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChips } from "@/components/ui/filter-chips";
import { FormAlert } from "@/components/ui/form-alert";
import { GlassCard } from "@/components/ui/glass-card";
import { SearchBar } from "@/components/ui/search-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { joinRoomAction } from "@/features/live-rooms/actions";
import { ActivityIndicators, ModeratorStrip, TagChips } from "@/features/discovery/components/community-bits";
import { ReportRoomDialog } from "@/features/discovery/components/report-room-dialog";
import { useDiscover } from "@/features/live-rooms/hooks/use-discover";
import { listSourceCapabilities } from "@/lib/music/sources/capabilities";
import { DISCOVER_QUERY_MAX, discoverSearch, type DiscoverParams } from "@/lib/rooms/discover-params";
import { hueFromId } from "@/lib/profiles/profile";
import { DISCOVER_SORTS, DISCOVER_SORT_LABEL, type DiscoverSort } from "@/lib/rooms/settings";
import type { DiscoverPage, DiscoverRoom } from "@/lib/rooms/types";
import { cn } from "@/lib/utils/cn";
import { ROOM_CATEGORIES, type RoomCategory } from "@/types/content";

import { RoomCover } from "./room-cover";
import { SourceBadge } from "./source-badge";
import { attempt } from "@/lib/actions/attempt";

const SOURCE_CHOICES = ["All", ...listSourceCapabilities().map((source) => source.label)] as const;
const SORT_CHOICES = DISCOVER_SORTS.map((sort) => DISCOVER_SORT_LABEL[sort]);
const CATEGORY_CHOICES = ["All categories", ...ROOM_CATEGORIES] as const;
const ANY_TAG = "Any tag";

function sortFromLabel(label: string): DiscoverSort {
  return DISCOVER_SORTS.find((sort) => DISCOVER_SORT_LABEL[sort] === label) ?? "newest";
}

function sourceFromLabel(label: string): string | null {
  return listSourceCapabilities().find((source) => source.label === label)?.id ?? null;
}
function labelFromSource(id: string | null): string {
  return listSourceCapabilities().find((source) => source.id === id)?.label ?? "All";
}

/** A public room: picture, host, who is in it, and a button that says exactly what it does. */
function DiscoverCard({ room, mine, onJoin, joining, onReport, tagHref }: { room: DiscoverRoom; mine: boolean; onJoin: (room: DiscoverRoom) => void; joining: boolean; onReport: (room: DiscoverRoom) => void; tagHref: (tag: string) => string }) {
  const fill = Math.min(100, Math.round((room.memberCount / room.maxMembers) * 100));
  return (
    <GlassCard as="article" interactive className="relative flex h-full flex-col p-2.5">
      <div className="relative">
        <RoomCover roomId={room.id} coverUrl={room.coverUrl} className="aspect-[16/9] rounded-[0.95rem]" />
        <div className="pointer-events-none absolute inset-0 rounded-[0.95rem] bg-gradient-to-t from-black/70 via-transparent to-transparent" />
        <div className="absolute top-2.5 left-2.5">
          <SourceBadge source={room.source} />
        </div>
        <span className="absolute top-2.5 right-2.5 rounded-full bg-black/50 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
          {room.category}
        </span>
      </div>
      <div className="flex flex-1 flex-col px-1.5 pt-3">
        <h3 className="text-lg leading-tight font-bold text-ink">
          <Link href={`/rooms/${room.id}`} className="after:absolute after:inset-0 after:z-0 after:content-['']">
            {room.name}
          </Link>
        </h3>
        {room.description ? <p className="mt-1.5 line-clamp-2 text-sm leading-5 text-ink-muted">{room.description}</p> : null}
        <TagChips tags={room.tags} hrefFor={tagHref} className="mt-2.5" />
        <div className="mt-3 flex items-center gap-2.5">
          <Avatar name={room.host.displayName} hue={hueFromId(room.host.id)} src={room.host.avatarUrl} size="sm" />
          <p className="min-w-0 flex-1 truncate text-sm text-ink-muted">
            Hosted by <span className="font-semibold text-ink">{room.host.displayName}</span>
          </p>
        </div>
        <ModeratorStrip moderators={room.moderators} className="mt-2" />
        <ActivityIndicators community={room} className="mt-3" />
        <div className="mt-3" aria-label={`${room.memberCount} of ${room.maxMembers} places taken`} role="img">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <Users className="size-3.5" aria-hidden="true" />
              {room.memberCount} / {room.maxMembers}
            </span>
            <span>{room.hasSpace ? `${room.maxMembers - room.memberCount} free` : "Full"}</span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink/10">
            <div className={cn("h-full rounded-full", room.hasSpace ? "bg-accent" : "bg-danger")} style={{ width: `${fill}%` }} />
          </div>
        </div>
      </div>
      <div className="relative z-10 mt-4 flex items-center gap-2 px-1.5 pb-1">
        <div className="min-w-0 flex-1">
          {room.isMember ? (
            <Link href={`/rooms/${room.id}`} className={buttonClasses({ variant: "secondary", size: "sm", fullWidth: true })}>
              Open room<span className="sr-only"> {room.name}</span>
            </Link>
          ) : (
            <Button size="sm" fullWidth disabled={!room.hasSpace || joining} onClick={() => onJoin(room)}>
              <DoorOpen className="size-4" aria-hidden="true" />
              {joining ? "Joining…" : room.hasSpace ? "Join" : "Room full"}
              <span className="sr-only"> {room.name}</span>
            </Button>
          )}
        </div>
        {mine ? null : (
          <button
            type="button"
            onClick={() => onReport(room)}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink-faint transition-colors hover:bg-ink/8 hover:text-ink"
            aria-label={`Report ${room.name}`}
          >
            <Flag className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
    </GlassCard>
  );
}

/**
 * Public rooms anyone signed in can join: search by name, filter by music
 * source, sort by newest or most people, twelve to a page. Private and closed
 * rooms never appear (the database leaves them out, whatever is asked).
 */
export function DiscoverRooms({ initial, initialParams, viewerId }: { initial: DiscoverPage | null; initialParams: DiscoverParams; viewerId: string }) {
  const router = useRouter();
  const toast = useToast();
  const reduceMotion = useReducedMotion();
  const [params, setParams] = useState<DiscoverParams>(initialParams);
  const [text, setText] = useState(initialParams.query ?? "");
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [reporting, setReporting] = useState<DiscoverRoom | null>(null);
  const [, startTransition] = useTransition();
  const { state, reload } = useDiscover(initial, initialParams, params);

  // Wait for a pause in typing before searching.
  useEffect(() => {
    const trimmed = text.trim().slice(0, DISCOVER_QUERY_MAX);
    const next = trimmed === "" ? null : trimmed;
    const timer = window.setTimeout(() => setParams((current) => (current.query === next ? current : { ...current, query: next, page: 1 })), 300);
    return () => window.clearTimeout(timer);
  }, [text]);

  // Keep the address in step with the search, so it can be copied or reloaded.
  useEffect(() => {
    // Only the four discovery keys are ours; anything else in the address stays as it was.
    const search = new URLSearchParams(window.location.search);
    for (const key of ["q", "source", "category", "tag", "sort", "page"]) search.delete(key);
    new URLSearchParams(discoverSearch(params)).forEach((value, key) => search.set(key, value));
    const text = search.toString();
    const next = `${window.location.pathname}${text ? `?${text}` : ""}`;
    if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, "", next);
  }, [params]);

  function join(room: DiscoverRoom) {
    setJoiningId(room.id);
    setJoinError(null);
    startTransition(async () => {
      const result = await attempt(() => joinRoomAction({ roomId: room.id }));
      setJoiningId(null);
      if (!result.ok) {
        setJoinError(result.error.message);
        reload(); // the room may have filled up or closed meanwhile
        return;
      }
      toast({ title: `You joined ${room.name}`, tone: "success" });
      router.push(`/rooms/${room.id}`);
    });
  }

  const page = state.page;
  const pages = page ? Math.max(1, Math.ceil(page.total / page.pageSize)) : 1;
  const filtering = params.query !== null || params.source !== null || params.category !== null || params.tag !== null;
  const tagChoices = [...new Set([...(params.tag ? [params.tag] : []), ...(page?.popularTags.map((t) => t.tag) ?? [])])].slice(0, 12);
  const tagHref = (tag: string) => `/rooms${discoverSearch({ tag })}`;

  return (
    <section aria-labelledby="discover-heading">
      <h2 id="discover-heading" className="font-display text-3xl text-ink">
        Discover rooms
      </h2>
      <p className="mt-2 text-sm text-ink-muted">Public rooms you can join right now.</p>

      <div className="mt-5 flex flex-col gap-4">
        <SearchBar value={text} onChange={setText} label="Search rooms by name, description or tag" placeholder="Search by name, description or tag..." className="w-full lg:max-w-md" />
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <FilterChips
            label="Filter rooms by music source"
            options={SOURCE_CHOICES}
            value={labelFromSource(params.source)}
            onChange={(label) => setParams((current) => ({ ...current, source: sourceFromLabel(label), page: 1 }))}
          />
          <FilterChips
            label="Sort rooms"
            options={SORT_CHOICES}
            value={DISCOVER_SORT_LABEL[params.sort]}
            onChange={(label) => setParams((current) => ({ ...current, sort: sortFromLabel(label), page: 1 }))}
          />
        </div>
        <FilterChips
          label="Filter rooms by category"
          options={CATEGORY_CHOICES}
          value={params.category ?? "All categories"}
          onChange={(label) => setParams((current) => ({ ...current, category: (ROOM_CATEGORIES as readonly string[]).includes(label) ? (label as RoomCategory) : null, page: 1 }))}
        />
        {tagChoices.length > 0 ? (
          <FilterChips
            label="Filter rooms by tag"
            options={[ANY_TAG, ...tagChoices]}
            value={params.tag ?? ANY_TAG}
            onChange={(label) => setParams((current) => ({ ...current, tag: label === ANY_TAG ? null : label, page: 1 }))}
          />
        ) : null}
      </div>

      {joinError ? <FormAlert tone="danger" className="mt-4">{joinError}</FormAlert> : null}
      {state.phase === "failed" ? (
        <FormAlert tone="danger" className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{state.failure}</span>
            <Button size="sm" variant="secondary" onClick={reload}>
              <RefreshCw className="size-4" aria-hidden="true" /> Try again
            </Button>
          </div>
        </FormAlert>
      ) : null}

      <div className="mt-6" aria-busy={state.phase === "loading"}>
        {page === null && state.phase === "loading" ? (
          <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-label="Loading rooms">
            {[0, 1, 2].map((index) => (
              <li key={index}>
                <Skeleton className="h-72 w-full" />
              </li>
            ))}
          </ul>
        ) : page && page.rooms.length > 0 ? (
          <>
            <p className="mb-4 text-sm text-ink-muted" role="status">
              {page.total} {page.total === 1 ? "room" : "rooms"}
              {filtering ? " match your search" : " to explore"}
              {pages > 1 ? ` · page ${page.page} of ${pages}` : ""}
            </p>
            <ul className={cn("grid gap-5 transition-opacity sm:grid-cols-2 xl:grid-cols-3", state.phase === "loading" && "opacity-60")}>
              <AnimatePresence mode="popLayout" initial={false}>
                {page.rooms.map((room) => (
                  <motion.li
                    key={room.id}
                    layout={!reduceMotion}
                    initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? undefined : { opacity: 0, scale: 0.97 }}
                    transition={{ duration: 0.22 }}
                  >
                    <DiscoverCard room={room} mine={room.host.id === viewerId} onJoin={join} joining={joiningId === room.id} onReport={setReporting} tagHref={tagHref} />
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
            {pages > 1 ? (
              <nav aria-label="Room pages" className="mt-8 flex items-center justify-center gap-3">
                <Button variant="secondary" size="sm" disabled={page.page <= 1 || state.phase === "loading"} onClick={() => setParams((current) => ({ ...current, page: current.page - 1 }))}>
                  <ChevronLeft className="size-4" aria-hidden="true" /> Previous
                </Button>
                <span className="text-sm text-ink-muted">
                  Page {page.page} of {pages}
                </span>
                <Button variant="secondary" size="sm" disabled={page.page >= pages || state.phase === "loading"} onClick={() => setParams((current) => ({ ...current, page: current.page + 1 }))}>
                  Next <ChevronRight className="size-4" aria-hidden="true" />
                </Button>
              </nav>
            ) : null}
          </>
        ) : (
          <EmptyState
            icon={filtering ? <SearchX className="size-6" /> : <Lock className="size-6" />}
            title={filtering ? "No rooms match" : "No public rooms yet"}
            description={
              filtering
                ? "Try other words, another music source, or clear the filters."
                : "When someone makes a public room it shows up here. Private rooms are never listed; people join those by invitation."
            }
            action={
              filtering ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setText("");
                    setParams((current) => ({ ...current, query: null, source: null, category: null, tag: null, page: 1 }));
                  }}
                >
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        )}
      </div>
      {reporting ? <ReportRoomDialog open onClose={() => setReporting(null)} roomId={reporting.id} roomName={reporting.name} /> : null}
    </section>
  );
}
