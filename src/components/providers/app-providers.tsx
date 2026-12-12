"use client";

import type { ReactNode } from "react";

import { CreateRoomProvider } from "./create-room-provider";
import { ThemeProvider } from "./theme-provider";
import { ToastProvider } from "./toast-provider";

/** Everything the whole site shares: theme, toast messages and the create-room dialog. */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <CreateRoomProvider>{children}</CreateRoomProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
