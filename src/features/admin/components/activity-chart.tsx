import type { ActivityDay } from "../data";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/** Listens and new members per day, as plain bars. The same figures are in the table for screen readers. */
export function ActivityChart({ days }: { days: readonly ActivityDay[] }) {
  const top = Math.max(1, ...days.map((d) => Math.max(d.listens, d.newUsers)));
  return (
    <figure>
      <div className="flex h-40 items-end gap-1 sm:gap-2" aria-hidden="true">
        {days.map((d) => (
          <div key={d.day} title={`${day(d.day)}: ${d.listens} listens, ${d.newUsers} new`} className="flex h-full flex-1 items-end justify-center gap-0.5">
            <span className="w-1/2 max-w-3 rounded-t bg-[var(--cr-accent)]" style={{ height: `${(d.listens / top) * 100}%`, minHeight: d.listens ? 3 : 0 }} />
            <span className="w-1/2 max-w-3 rounded-t bg-[var(--cr-line-strong)]" style={{ height: `${(d.newUsers / top) * 100}%`, minHeight: d.newUsers ? 3 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between border-t border-[var(--cr-line)] pt-2 text-xs text-[var(--cr-faint)]" aria-hidden="true">
        <span>{day(days[0]!.day)}</span>
        <span>{day(days[days.length - 1]!.day)}</span>
      </div>
      <figcaption className="mt-3 flex flex-wrap gap-4 text-xs text-[var(--cr-muted)]">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[var(--cr-accent)]" /> Listens (2 minutes or more, in rooms)</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[var(--cr-line-strong)]" /> New members</span>
        <span className="text-[var(--cr-faint)]">Highest bar: {top}</span>
      </figcaption>
      <table className="sr-only">
        <caption>Activity per day</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Listens</th><th scope="col">New members</th><th scope="col">People listening</th></tr></thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.day}><th scope="row">{day(d.day)}</th><td>{d.listens}</td><td>{d.newUsers}</td><td>{d.listeners}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
