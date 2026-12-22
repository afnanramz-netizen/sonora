import { SearchX, Users } from "lucide-react";
import Link from "next/link";

import { AdminEmptyState } from "../../components/primitives";

/** Nothing matched the filters (and a way back), or there are no members at all. */
export function UserEmptyState({ filtered, resetHref }: { filtered: boolean; resetHref: string }) {
  return filtered ? (
    <AdminEmptyState title="No member matches these filters" icon={<SearchX className="size-6" />}>
      <p>Try fewer filters or a different spelling.</p>
      <Link href={resetHref} className="cr-btn mt-3" data-tone="secondary" data-size="sm">
        Reset all filters
      </Link>
    </AdminEmptyState>
  ) : (
    <AdminEmptyState title="There are no members yet" icon={<Users className="size-6" />}>
      Accounts appear here as people sign up.
    </AdminEmptyState>
  );
}
