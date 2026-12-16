"use client";

import { useEffect } from "react";

import { useRoomsStore } from "../hooks/use-universe-rooms";

/** Tells the universe what the server found out: is someone signed in? (A mirror of server truth, never a source.) */
export function ViewerSignal({ universeViewer }: { universeViewer: "guest" | "member" }) {
  const store = useRoomsStore();
  useEffect(() => {
    store.setViewer(universeViewer);
  }, [store, universeViewer]);
  return null;
}
