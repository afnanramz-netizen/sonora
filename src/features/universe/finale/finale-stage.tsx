"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { POWER_LABEL, POWER_STATUS } from "./labels";

const FinaleLive = dynamic(() => import("./finale-live"), { ssr: false });

export type FinaleView = "poster" | "loading" | "3d";

/**
 * The final scene of the site: the SONORA sound sculpture and the power control that turns it off and on again.
 *
 * This part is deliberately small, because every public page carries it: a picture of the sculpture, the power
 * control as a real button, and the brand's words (the children). It works by itself: without 3D the control
 * switches between a picture of each state. The 3D scene (finale-live.tsx) is fetched only once the footer is
 * nearly on screen. Nothing here makes a sound, and nothing here touches a player.
 */
export function FinaleStage({ children }: { children: ReactNode }) {
  const scene = useRef<HTMLDivElement>(null);
  const [power, setPower] = useState<"on" | "off">("on");
  const [pressed, setPressed] = useState(false);
  const [near, setNear] = useState(false);
  const [view, setView] = useState<FinaleView>("poster");
  // Until the sculpture's picture is there (or if it never comes), the control draws its own dial.
  const [pictured, setPictured] = useState(false);
  const picture = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const image = picture.current;
    if (!image) return;
    const check = () => setPictured(image.complete && image.naturalWidth > 0);
    check();
    image.addEventListener("load", check);
    image.addEventListener("error", check);
    return () => {
      image.removeEventListener("load", check);
      image.removeEventListener("error", check);
    };
  }, []);
  // The 3D scene comes by itself on the home page, where the journey ends here. Elsewhere it is offered.
  const home = usePathname() === "/";

  useEffect(() => {
    const element = scene.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      const id = window.setTimeout(() => setNear(true), 0);
      return () => window.clearTimeout(id);
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        setNear(true);
        observer.disconnect();
      },
      { rootMargin: "100% 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Arriving by a link to the final scene (/#finale). The page above it arrives a moment after the footer does, and
  // pushes the footer down from where the browser first found it: once it has, the jump the link asked for is
  // finished here. It stops as soon as the visitor does anything themselves, and after a few seconds in any case.
  useEffect(() => {
    const element = scene.current;
    const above = document.getElementById("main");
    if (window.location.hash !== "#finale" || !element || !above || typeof ResizeObserver === "undefined") return;
    const settle = () => {
      if (Math.abs(element.getBoundingClientRect().top) > 4) element.scrollIntoView({ block: "start", behavior: "instant" });
    };
    const observer = new ResizeObserver(settle);
    const stop = () => {
      observer.disconnect();
      window.clearTimeout(timer);
      for (const kind of ["wheel", "touchstart", "keydown", "pointerdown"]) window.removeEventListener(kind, stop);
    };
    const timer = window.setTimeout(stop, 4000);
    for (const kind of ["wheel", "touchstart", "keydown", "pointerdown"]) window.addEventListener(kind, stop, { passive: true });
    observer.observe(above);
    return stop;
  }, []);

  const toggle = useCallback(() => {
    setPressed(true);
    setPower((value) => (value === "on" ? "off" : "on"));
  }, []);

  return (
    <div ref={scene} id="finale" data-finale="" data-power={power} data-finale-view={view} data-pictured={pictured ? "" : undefined} className="finale-scene">
      <div className="finale-view" aria-hidden="true">
        <picture className="finale-poster finale-poster-on">
          <source media="(max-width: 1023px) and (orientation: portrait)" srcSet="/universe/finale-tall.webp" />
          <img ref={picture} src="/universe/finale-wide.webp" alt="" loading="lazy" decoding="async" />
        </picture>
        {/* The picture of the other state is fetched only once someone has pressed the control. */}
        {pressed ? (
          <picture className="finale-poster finale-poster-off">
            <source media="(max-width: 1023px) and (orientation: portrait)" srcSet="/universe/finale-off-tall.webp" />
            <img src="/universe/finale-off-wide.webp" alt="" decoding="async" />
          </picture>
        ) : null}
      </div>
      {near ? <FinaleLive scene={scene} power={power} auto={home} onView={setView} /> : null}
      <div className="finale-control">
        <button type="button" onClick={toggle} className="finale-power">
          <span className="finale-dial">
            <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
              <path d="M24 9.5v14" />
              <path d="M15.6 14.4a13.6 13.6 0 1 0 16.8 0" />
            </svg>
          </span>
          <span className="finale-power-label">{POWER_LABEL[power]}</span>
        </button>
      </div>
      <p role="status" className="sr-only">
        {pressed ? POWER_STATUS[power] : ""}
      </p>
      {children}
    </div>
  );
}
