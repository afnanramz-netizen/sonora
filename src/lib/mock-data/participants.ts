import type { RoomParticipant, RoomSummary } from "@/types/content";

import { ME_ID } from "./users";

/**
 * DEMO CONTENT. Builds the participant list of a demo room from its
 * `participantIds`: the host first, then everyone else. Every second person
 * starts muted so the voice indicators show a mix of states.
 */
export function participantsForRoom(room: RoomSummary): RoomParticipant[] {
  return room.participantIds.map((userId, index) => ({
    userId,
    role: userId === room.hostId ? "host" : index === 1 ? "co_host" : "member",
    muted: userId !== ME_ID && index % 2 === 1,
  }));
}
