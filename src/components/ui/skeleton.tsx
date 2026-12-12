import { cn } from "@/lib/utils/cn";

/** A pulsing placeholder block shown while content loads. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-control bg-ink/10", className)}
    />
  );
}

/** A full-page loading state with an accessible status message. */
export function PageSkeleton({ label = "Loading" }: { label?: string }) {
  return (
    <div aria-busy="true" className="space-y-6">
      <span className="sr-only" role="status">
        {label}
      </span>
      <Skeleton className="h-10 w-64" />
      <Skeleton className="h-12 w-full max-w-xl rounded-full" />
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="aspect-square w-full rounded-card" />
        ))}
      </div>
    </div>
  );
}
