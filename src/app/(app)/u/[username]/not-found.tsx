import { UserRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

/**
 * Shown when a profile cannot be opened. It says the same thing whether the
 * person does not exist or one of you blocked the other, so it never tells which.
 */
export default function ProfileNotFound() {
  return (
    <EmptyState
      icon={<UserRound className="size-6" />}
      title="This profile is not available"
      description="There is no one at that address, or the profile cannot be shown to you."
      action={
        <Button href="/friends" variant="secondary">
          Go to Friends
        </Button>
      }
    />
  );
}
