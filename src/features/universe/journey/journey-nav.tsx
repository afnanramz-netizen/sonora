"use client";

import { useSyncExternalStore } from "react";

import { cn } from "@/lib/utils/cn";

import { useInteractionStore } from "../hooks/use-interaction";
import { useJourney, useJourneyState } from "./journey-root";
import { STATIONS } from "./stations";

/**
 * Where you are in the journey, and the way to anywhere else in it.
 *
 * Wide screens: a short list of real links down the right edge. Each one is an ordinary link to a place on this
 * page, so the browser does the moving (smoothly, or at once if less motion is asked for), Back and Forward work,
 * and it works with the keyboard. The camera simply follows the page.
 *
 * Phones, once 3D has been asked for: a row of buttons that move the camera directly; the page is not scrolled.
 */
export function JourneyNav() {
  const journey = useJourney();
  const state = useJourneyState();
  const interaction = useInteractionStore();
  const live3D = useSyncExternalStore(interaction.subscribe, () => interaction.get().live3D, () => false);
  if (!journey) return null;

  return (
    <>
      <nav aria-label="Journey through the universe" className="journey-rail">
        <ol>
          {STATIONS.map((station, index) => (
            <li key={station.id}>
              <a href={`#${station.anchor}`} aria-current={state.active === index ? "step" : undefined} className="journey-rail-link">
                <span>{station.label}</span>
                <i aria-hidden="true" />
              </a>
            </li>
          ))}
        </ol>
        <a href="#journey-end" className="journey-skip">
          Skip the journey
        </a>
      </nav>

      {state.mode === "select" && live3D ? (
        <div role="group" aria-label="Move the 3D view to a place" className="journey-chips">
          {STATIONS.map((station, index) => (
            <button key={station.id} type="button" aria-pressed={state.active === index} onClick={() => journey.go(index)} className={cn("journey-chip", state.active === index && "is-active")}>
              {station.label}
            </button>
          ))}
        </div>
      ) : null}
    </>
  );
}
