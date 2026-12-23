export default function UserProfileLoading() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading the profile">
      <div className="cr-skeleton h-4 w-64" />
      <div className="cr-card h-44 p-5">
        <div className="cr-skeleton h-full" />
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-5">
        <div className="cr-card h-96 p-5 xl:col-span-3">
          <div className="cr-skeleton h-full" />
        </div>
        <div className="cr-card h-96 p-5 xl:col-span-2">
          <div className="cr-skeleton h-full" />
        </div>
      </div>
    </div>
  );
}
