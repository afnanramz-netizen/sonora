"use client";

import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";

import { createInteractionStore, type InteractionState, type InteractionStore } from "../interaction/store";

const InteractionContext = createContext<InteractionStore | null>(null);

/** Shares one interaction store between the 3D stage, the room buttons, the panels and the pointer. */
export function UniverseProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createInteractionStore);
  return <InteractionContext.Provider value={store}>{children}</InteractionContext.Provider>;
}

export function useInteractionStore(): InteractionStore {
  const store = useContext(InteractionContext);
  if (!store) throw new Error("useInteractionStore must be used inside <UniverseProvider>");
  return store;
}

/** The hovered, selected and focused things, re-rendering only when one of them changes. */
export function useHoverState(): InteractionState {
  const store = useInteractionStore();
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
