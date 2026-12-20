import { Hammer } from "lucide-react";

import { requireAdmin } from "../guard";
import { ADMIN_SECTIONS } from "../nav";
import { AdminCard, AdminEmptyState, AdminPageHeader } from "./primitives";

/** A section that a later stage builds. It says so plainly and offers nothing that does not work. */
export async function PlaceholderPage({ href }: { href: string }) {
  const section = ADMIN_SECTIONS.find((candidate) => candidate.href === href)!;
  await requireAdmin(section.permission, href);
  return (
    <>
      <AdminPageHeader title={section.label} subtitle={section.description} />
      <AdminCard>
        <AdminEmptyState title="Not built yet" icon={<Hammer className="size-6" />}>
          <p>This section arrives in a later stage. Planned here:</p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-left">
            {section.planned.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </AdminEmptyState>
      </AdminCard>
    </>
  );
}
