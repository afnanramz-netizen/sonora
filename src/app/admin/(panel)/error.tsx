"use client";

import { AdminButton, AdminCard, AdminErrorState } from "@/features/admin/components/primitives";

export default function AdminError({ reset }: { error: Error; reset: () => void }) {
  return (
    <AdminCard>
      <AdminErrorState title="This page could not be loaded">
        <p className="mb-4">Nothing was changed. Try again.</p>
        <AdminButton tone="primary" onClick={reset}>
          Try again
        </AdminButton>
      </AdminErrorState>
    </AdminCard>
  );
}
