import Link from "next/link";

import { STATIONS } from "./stations";

/**
 * What each station says, as ordinary headings, text and links, always in the page. On a wide screen CSS shows the
 * one for the station you are at, over the scene; on a phone, or without 3D, they are simply a list of cards.
 * Nothing here depends on animation or on the 3D having loaded.
 */
export function JourneyCaptions() {
  return (
    <ol aria-label="Places in the universe" className="journey-captions">
      {STATIONS.slice(1).map((station, i) => {
        const index = i + 1;
        return (
          <li key={station.id} data-station-words={index} data-words={station.words} className="journey-caption">
            <p className="journey-kicker">
              <span aria-hidden="true">{String(index).padStart(2, "0")}</span> {station.label}
            </p>
            <h2 className="journey-title">{station.title}</h2>
            <p className="journey-text">{station.text}</p>
            {station.illustration ? <p className="journey-note">The 3D view here is an illustration. Your own {station.label.toLowerCase()} page is behind the button.</p> : null}
            {station.href.startsWith("#") ? (
              <a href={station.href} className="journey-action">
                {station.action}
              </a>
            ) : (
              <Link href={station.href} className="journey-action">
                {station.action}
              </Link>
            )}
            {station.onward ? (
              <a href={station.onward.href} className="journey-action journey-onward">
                {station.onward.action}
              </a>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
