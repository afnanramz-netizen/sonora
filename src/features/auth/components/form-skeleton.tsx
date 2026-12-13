import { Skeleton } from "@/components/ui/skeleton";

/** Placeholder shown for a moment while a sign-in form's server-side details load. */
export function FormSkeleton({ fields = 2 }: { fields?: number }) {
  return (
    <div aria-busy="true" className="space-y-5">
      <span className="sr-only" role="status">
        Loading the form
      </span>
      {Array.from({ length: fields }).map((_, index) => (
        <Skeleton key={index} className="h-12 w-full" />
      ))}
      <Skeleton className="h-[3.25rem] w-full rounded-full" />
    </div>
  );
}
