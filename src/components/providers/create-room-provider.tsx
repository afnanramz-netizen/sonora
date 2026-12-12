"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { CreateRoomModal } from "@/components/rooms/create-room-modal";

interface CreateRoomContextValue {
  /** Opens the "Create a room" dialog from anywhere in the app. */
  openCreateRoom: () => void;
}

const CreateRoomContext = createContext<CreateRoomContextValue | null>(null);

export function CreateRoomProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const openCreateRoom = useCallback(() => setOpen(true), []);
  const value = useMemo(() => ({ openCreateRoom }), [openCreateRoom]);

  return (
    <CreateRoomContext.Provider value={value}>
      {children}
      <CreateRoomModal open={open} onClose={() => setOpen(false)} />
    </CreateRoomContext.Provider>
  );
}

export function useCreateRoom(): CreateRoomContextValue {
  const context = useContext(CreateRoomContext);
  if (!context) throw new Error("useCreateRoom must be used inside <CreateRoomProvider>.");
  return context;
}
