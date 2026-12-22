/** The directory's shapes while it is being read. */
export default function UsersLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading the members">
      <div className="cr-skeleton h-12 w-80 max-w-full" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="cr-card h-36 p-5">
            <div className="cr-skeleton h-4 w-32" />
            <div className="cr-skeleton mt-5 h-8 w-24" />
          </div>
        ))}
      </div>
      <div className="cr-card h-28 p-4">
        <div className="cr-skeleton h-full" />
      </div>
      <div className="cr-card h-96 p-5">
        <div className="cr-skeleton h-full" />
      </div>
    </div>
  );
}
