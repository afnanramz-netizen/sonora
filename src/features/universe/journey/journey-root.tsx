"use client";

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";

import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils/cn";

import { useInteractionStore } from "../hooks/use-interaction";
import { createJourneyStore, type JourneyState, type JourneyStore } from "./journey-store";
import { FINALE_ANCHOR, LAST_STATION, progressAt, STATIONS } from "./stations";

/** The same test the layout in globals.css uses: wide enough for words beside the scene, tall enough to hold it. */
export const JOURNEY_MEDIA = "(min-width: 768px) and (min-height: 40rem)";

const JourneyContext = createContext<JourneyStore | null>(null);

/** The journey this part of the page belongs to, or null outside one (a room page, a destination page). */
export function useJourney(): JourneyStore | null {
  return useContext(JourneyContext);
}

const NO_JOURNEY: JourneyState = { mode: "list", active: 0, started: false };
const noSubscribe = () => () => {};

export function useJourneyState(): JourneyState {
  const store = useJourney();
  return useSyncExternalStore(store?.subscribe ?? noSubscribe, store?.get ?? (() => NO_JOURNEY), store?.get ?? (() => NO_JOURNEY));
}

/**
 * The hero as a journey. On a wide screen the section is several screens tall and its picture stays in view; this
 * only *reads* how far the page has been scrolled and tells the camera. It never captures the wheel, never snaps
 * and never moves the page while you scroll, so the scroll bar, the keyboard, "find in page" and links all behave
 * as usual. The one time it moves the page is to finish a link's own jump (see "Arriving by a link" below).
 * Everything the stations say is ordinary text with ordinary links, shown by CSS from one attribute.
 */
export function JourneyRoot({ children, className, labelledBy }: { children: ReactNode; className?: string; labelledBy: string }) {
  const [store] = useState(createJourneyStore);
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  const root = useRef<HTMLElement>(null);
  const interaction = useInteractionStore();
  const coming3D = useSyncExternalStore(interaction.subscribe, () => interaction.get().coming3D, () => null);
  const roomy = useMediaQuery(JOURNEY_MEDIA, true);

  // Wide but without 3D (no graphics chip, data saving, an error): the places become a plain list. Until the
  // stage has looked at the device (however late its code arrives) the page keeps the layout the server sent. A
  // "no" is believed only after a short wait, because the very first answer while the page starts can be a
  // passing one; a "yes" is believed at once.
  const [without3D, setWithout3D] = useState(false);
  useEffect(() => {
    if (coming3D === null) return;
    const id = window.setTimeout(() => setWithout3D(!coming3D), coming3D ? 0 : 500);
    return () => window.clearTimeout(id);
  }, [coming3D]);
  const mode = !roomy ? "select" : without3D ? "list" : "scroll";
  useEffect(() => {
    store.mode(mode);
  }, [store, mode]);

  // One passive listener, read once per frame at most.
  useEffect(() => {
    const element = root.current;
    if (mode !== "scroll" || !element) return;
    let anchors: number[] = [];
    let frame = 0;
    const update = () => {
      frame = 0;
      store.progress(progressAt(window.scrollY, anchors));
    };
    const measure = () => {
      anchors = STATIONS.map((station) => (document.getElementById(station.anchor)?.getBoundingClientRect().top ?? 0) + window.scrollY);
      update();
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [store, mode]);

  // The address follows the station, so a refresh or a shared link opens the same view. It only ever rewrites its
  // own kind of address, only while the journey is on screen, and never adds an entry to the browser's history.
  const settled = useRef(false);
  useEffect(() => {
    if (mode !== "scroll") return;
    if (!settled.current) {
      settled.current = true;
      return;
    }
    const id = window.setTimeout(() => {
      const element = root.current;
      const current = window.location.hash;
      if (!element || element.getBoundingClientRect().bottom < window.innerHeight * 0.5) return;
      if (current !== "" && !current.startsWith("#journey-")) return;
      const wanted = state.active === 0 ? "" : `#${STATIONS[state.active]!.anchor}`;
      if (wanted !== current) window.history.replaceState(null, "", wanted || window.location.pathname + window.location.search);
    }, 300);
    return () => window.clearTimeout(id);
  }, [mode, state.active]);

  // A link to a station far away (several stations off, or the way out) should not race the page through
  // everything in between: for that one move the page jumps instead of gliding, and the camera fades, cuts and
  // fades in. A link to a neighbouring station glides as usual and the camera flies. The link itself stays an
  // ordinary link: the browser does the moving and keeps its history.
  useEffect(() => {
    const element = root.current;
    if (mode !== "scroll" || !element) return;
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.(`a[href^='#journey-'], a[href='#${FINALE_ANCHOR}']`);
      if (!link) return;
      const anchor = link.getAttribute("href")!.slice(1);
      // The way out lies just beyond the last station. The final scene is at the foot of the page, far from any of them.
      const index = anchor === FINALE_ANCHOR ? Number.POSITIVE_INFINITY : anchor === "journey-end" ? STATIONS.length : STATIONS.findIndex((station) => station.anchor === anchor);
      if (index < 0 || Math.abs(index - store.now.shown) <= 1.5) return;
      const page = document.documentElement;
      page.style.scrollBehavior = "auto";
      window.setTimeout(() => page.style.removeProperty("scroll-behavior"), 120);
    };
    element.addEventListener("click", onClick);
    return () => element.removeEventListener("click", onClick);
  }, [store, mode]);

  // A room's panel belongs to the entrance and the rooms: it closes when the camera leaves for somewhere else.
  useEffect(() => {
    if (state.active >= 2 && state.active < LAST_STATION) interaction.select(null);
  }, [interaction, state.active]);

  // Arriving by a link such as /#journey-friends. Normally the browser makes that jump itself. This page, though,
  // first shows a short loading screen and the real page is swapped in afterwards: on a slow start the browser has
  // already looked for the place, not found it and stayed at the top. So once the page is here, and only if it is
  // still at the very top, the jump the link asked for is finished here. Without scroll-driven travel the place is
  // a card further down, and the page goes to that card instead.
  // It waits two frames: with "reduce motion" on, the site turns every transition into a zero-length one, and the
  // page's new layout is only final on the frame after a change.
  useEffect(() => {
    const anchor = window.location.hash.slice(1);
    const index = STATIONS.findIndex((station) => station.anchor === anchor);
    const wayOut = anchor === "journey-end";
    if (index <= 0 && !wayOut) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        if (mode !== "scroll" && !wayOut) root.current?.querySelector(`[data-station-words="${index}"]`)?.scrollIntoView({ block: "center", behavior: "instant" });
        else if (window.scrollY < 2) document.getElementById(anchor)?.scrollIntoView({ block: "start", behavior: "instant" });
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [mode]);

  return (
    <JourneyContext.Provider value={store}>
      <section ref={root} data-universe-root="" data-journey={mode} data-station={state.active} aria-labelledby={labelledBy} className={cn("journey", className)}>
        {children}
        {STATIONS.map((station, index) => (
          <div key={station.id} id={station.anchor} className="journey-anchor" style={{ "--station": index } as CSSProperties} />
        ))}
        <div id="journey-end" className="journey-anchor" style={{ "--station": STATIONS.length } as CSSProperties} />
      </section>
    </JourneyContext.Provider>
  );
}
