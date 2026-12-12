"use client";

import { Plus } from "lucide-react";
import type { ReactNode } from "react";

import { useCreateRoom } from "@/components/providers/create-room-provider";
import { Button, type ButtonSize, type ButtonVariant } from "@/components/ui/button";

/** Opens the "Create a room" dialog. Used on the landing page, dashboard and rooms page. */
export function CreateRoomButton({
  children = "Create a Room",
  variant = "primary",
  size = "lg",
  icon = true,
  className,
  fullWidth,
}: {
  children?: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: boolean;
  className?: string;
  fullWidth?: boolean;
}) {
  const { openCreateRoom } = useCreateRoom();
  return (
    <Button
      variant={variant}
      size={size}
      className={className}
      fullWidth={fullWidth}
      onClick={openCreateRoom}
    >
      {icon ? <Plus className="size-[18px]" aria-hidden="true" /> : null}
      {children}
    </Button>
  );
}
