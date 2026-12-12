import type { Metadata } from "next";

import { RoomsView } from "@/features/rooms/components/rooms-view";

export const metadata: Metadata = { title: "Rooms" };

export default function RoomsPage() {
  return <RoomsView />;
}
