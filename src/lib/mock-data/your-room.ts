import { ROOM_CATEGORIES, type RoomCategory } from "@/types/content";

/**
 * DEMO ONLY. The "Create a Room" dialog does not create a real room: it saves
 * these few choices in this browser (localStorage), and the page /rooms/your-room
 * shows a sample room that uses them. Nobody else can see or join it.
 */
export interface YourRoomDraft {
  name: string;
  category: RoomCategory;
  isPrivate: boolean;
}

export const YOUR_ROOM_STORAGE_KEY = "sonora-demo-room";

export const defaultYourRoom: YourRoomDraft = {
  name: "Your demo room",
  category: "Music",
  isPrivate: false,
};

export function isYourRoomDraft(value: unknown): value is YourRoomDraft {
  if (typeof value !== "object" || value === null) return false;
  const draft = value as Record<string, unknown>;
  return (
    typeof draft.name === "string" &&
    draft.name.length > 0 &&
    draft.name.length <= 40 &&
    typeof draft.category === "string" &&
    (ROOM_CATEGORIES as readonly string[]).includes(draft.category) &&
    typeof draft.isPrivate === "boolean"
  );
}
