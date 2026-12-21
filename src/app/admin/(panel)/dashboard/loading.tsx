/** What shows while the Overview's numbers are being read: the same shapes the page will fill. */
export default function OverviewLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading the Overview">
      <div className="cr-skeleton h-11 w-80 max-w-full" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="cr-card h-44 p-5">
            <div className="cr-skeleton h-4 w-32" />
            <div className="cr-skeleton mt-5 h-8 w-24" />
            <div className="cr-skeleton mt-6 h-9 w-full" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="cr-card h-96 p-5 lg:col-span-2">
          <div className="cr-skeleton h-full" />
        </div>
        <div className="cr-card h-96 p-5">
          <div className="cr-skeleton h-full" />
        </div>
      </div>
    </div>
  );
}
