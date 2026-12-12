import { Container } from "@/components/layout/container";
import { RoomCard } from "@/components/rooms/room-card";
import { Reveal } from "@/components/shared/reveal";
import { Badge } from "@/components/ui/badge";
import { SectionHeading } from "@/components/ui/section-heading";
import { getRoom } from "@/lib/mock-data/lookup";
import type { RoomSummary } from "@/types/content";

const featuredIds = ["chill-vibes", "dreamscape", "late-night-beats"] as const;

export function FeaturedRooms() {
  const rooms = featuredIds
    .map((id) => getRoom(id))
    .filter((room): room is RoomSummary => Boolean(room));

  return (
    <section aria-labelledby="featured-heading" className="mt-20 sm:mt-28">
      <Container size="wide">
        <Reveal>
          <div className="mb-3 flex items-center gap-3">
            <Badge tone="demo">Demo rooms</Badge>
          </div>
          <SectionHeading id="featured-heading" title="Featured rooms" href="/rooms" linkLabel="Browse all rooms" />
        </Reveal>
        <ul className="mt-6 grid gap-5 md:grid-cols-3">
          {rooms.map((room, index) => (
            <Reveal as="li" key={room.id} delay={index * 0.1}>
              <RoomCard room={room} />
            </Reveal>
          ))}
        </ul>
      </Container>
    </section>
  );
}
