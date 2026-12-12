import { Compass } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/layout/page-header";
import { buttonClasses } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

/**
 * Shown inside the signed-in area (sidebar, top bar and player stay in place)
 * when a room or page cannot be found. The page-level layout already provides
 * the main landmark, so this renders none of its own.
 */
export default function AppNotFound() {
  return (
    <div className="mx-auto w-full max-w-3xl">
      <PageHeader
        title="Page not found"
        description="That room or page does not exist in this preview, or it has moved."
      />
      <EmptyState
        className="mt-10"
        icon={<Compass className="size-6" />}
        title="Nothing here"
        description="Rooms in this preview are sample content. Pick one that exists from the list, or head back home."
        action={
          <div className="flex flex-wrap justify-center gap-3">
            <Link href="/rooms" className={buttonClasses({ size: "lg" })}>
              Browse rooms
            </Link>
            <Link href="/dashboard" className={buttonClasses({ variant: "secondary", size: "lg" })}>
              Back to home
            </Link>
          </div>
        }
      />
    </div>
  );
}
