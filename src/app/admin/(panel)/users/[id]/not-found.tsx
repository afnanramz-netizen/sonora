import Link from "next/link";

import { AdminCard, AdminEmptyState } from "@/features/admin/components/primitives";

export default function UserNotFound() {
  return (
    <AdminCard>
      <AdminEmptyState title="That member does not exist">
        The account may have been deleted by its owner, or the address is wrong.
        <div className="mt-3">
          <Link href="/admin/users" className="cr-btn" data-tone="secondary" data-size="sm">
            Back to User Management
          </Link>
        </div>
      </AdminEmptyState>
    </AdminCard>
  );
}
