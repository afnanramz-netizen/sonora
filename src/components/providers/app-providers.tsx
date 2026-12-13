"use client";

import type { ReactNode } from "react";

import { AuthSync } from "./auth-provider";
import { CreateRoomProvider } from "./create-room-provider";
import { ThemeProvider } from "./theme-provider";
import { ToastProvider } from "./toast-provider";

/** Everything the whole site shares: theme, toast messages, the create-room dialog and cross-tab sign-out. */
export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <ToastProvider>
        <CreateRoomProvider>
          <AuthSync />
          {children}
        </CreateRoomProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
