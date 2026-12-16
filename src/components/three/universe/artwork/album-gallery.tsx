"use client";

import type { UniverseLayout } from "@/features/universe/layout";
import type { RoomIdentity } from "@/features/universe/types";

import { FloatingAlbum } from "./floating-album";

/** The room whose floor a cover hangs closest to, so it can come forward when that room wakes. */
function nearest(layout: UniverseLayout, at: readonly [number, number, number]): RoomIdentity {
  const rooms = Object.entries(layout.rooms) as [RoomIdentity, readonly [number, number, number]][];
  const away = (room: readonly [number, number, number]) => Math.hypot(at[0] - room[0], at[1] - room[1]);
  return rooms.reduce((best, entry) => (away(entry[1]) < away(best[1]) ? entry : best))[0];
}

/** The covers that float between the rooms, each at its place from the layout. They can be pointed at. */
export function AlbumGallery({ layout }: { layout: UniverseLayout }) {
  return (
    <>
      {layout.albums.map((album, i) => (
        <group key={i} position={[...album.position]} rotation={[0, album.turn, 0]}>
          <FloatingAlbum variant={i} size={album.size} phase={i * 1.37} index={i} near={nearest(layout, album.position)} />
        </group>
      ))}
    </>
  );
}
