/**
 * The Control Room's building blocks. None of them needs the browser, so pages
 * can use them on the server.
 */
import { AlertTriangle, Inbox, Loader2 } from "lucide-react";
import Link from "next/link";
import { useId, type ComponentProps, type ReactNode } from "react";

import { cn } from "@/lib/utils/cn";

export type ButtonTone = "primary" | "secondary" | "ghost" | "danger";

export function AdminButton({ tone = "secondary", className, type = "button", ...rest }: ComponentProps<"button"> & { tone?: ButtonTone }) {
  return <button type={type} data-tone={tone} className={cn("cr-btn", className)} {...rest} />;
}

export function AdminInput({ label, error, hint, className, ...rest }: ComponentProps<"input"> & { label: string; error?: string; hint?: string }) {
  const id = useId();
  const noteId = `${id}-note`;
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-[var(--cr-muted)]">
        {label}
      </label>
      <input id={id} className="cr-input" aria-invalid={error ? true : undefined} aria-describedby={error || hint ? noteId : undefined} {...rest} />
      {error || hint ? (
        <p id={noteId} className={cn("mt-1.5 text-xs leading-5", error ? "text-[var(--cr-bad)]" : "text-[var(--cr-faint)]")}>
          {error ?? hint}
        </p>
      ) : null}
    </div>
  );
}

export function AdminCard({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  const id = useId();
  return (
    <section className={cn("cr-card p-5", className)} aria-labelledby={title ? id : undefined}>
      {title ? (
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 id={id} className="text-sm font-semibold text-[var(--cr-text)]">
            {title}
          </h2>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export type BadgeTone = "neutral" | "accent" | "ok" | "warn" | "bad";
const BADGE: Record<BadgeTone, string> = {
  neutral: "border-[var(--cr-line-strong)] text-[var(--cr-muted)]",
  accent: "border-[rgb(122_107_255/0.45)] bg-[var(--cr-accent-soft)] text-[var(--cr-accent-text)]",
  ok: "border-[rgb(82_199_143/0.4)] text-[var(--cr-ok)]",
  warn: "border-[rgb(227_177_84/0.4)] text-[var(--cr-warn)]",
  bad: "border-[rgb(242_121_130/0.4)] text-[var(--cr-bad)]",
};

export function AdminBadge({ tone = "neutral", children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", BADGE[tone])}>{children}</span>;
}

export function AdminAvatar({ name, src, size = "md" }: { name: string; src?: string | null; size?: "sm" | "md" }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
  const box = size === "sm" ? "size-8 text-xs" : "size-9 text-sm";
  return (
    <span className={cn("inline-grid shrink-0 place-items-center overflow-hidden rounded-full border border-[var(--cr-line-strong)] bg-[var(--cr-surface-2)] font-semibold text-[var(--cr-accent-text)]", box)} aria-hidden="true">
      {/* A member's own picture from SONORA's storage, or their initials. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" className="size-full object-cover" loading="lazy" /> : initials}
    </span>
  );
}

export function AdminBreadcrumb({ items }: { items: readonly { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--cr-faint)]">
        {items.map((item, index) => (
          <li key={`${item.label}-${index}`} className="flex items-center gap-1.5">
            {index > 0 ? <span aria-hidden="true">/</span> : null}
            {item.href ? (
              <Link href={item.href} className="hover:text-[var(--cr-text)]">
                {item.label}
              </Link>
            ) : (
              <span aria-current={index === items.length - 1 ? "page" : undefined}>{item.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function AdminPageHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-[var(--cr-text)] sm:text-[1.75rem]">{title}</h1>
        {subtitle ? <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--cr-muted)]">{subtitle}</p> : null}
      </div>
      {children}
    </header>
  );
}

/** A number the database gave, or a plain "Unavailable" with the reason. Never a made-up or assumed figure. */
export function AdminStatCard({ label, value, note, unavailable, icon }: { label: string; value?: number; note?: string; unavailable?: string; icon?: ReactNode }) {
  return (
    <section className="cr-card p-5" aria-label={label}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-[var(--cr-muted)]">{label}</h2>
        {icon ? <span className="text-[var(--cr-faint)]" aria-hidden="true">{icon}</span> : null}
      </div>
      {value === undefined ? (
        <p className="mt-3 text-lg font-semibold text-[var(--cr-faint)]">Unavailable</p>
      ) : (
        <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">{value.toLocaleString("en-GB")}</p>
      )}
      <p className="mt-1 text-xs leading-5 text-[var(--cr-faint)]">{value === undefined ? (unavailable ?? "This number cannot be read yet.") : note}</p>
    </section>
  );
}

export function AdminEmptyState({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-8 text-center">
      <span className="text-[var(--cr-faint)]" aria-hidden="true">{icon ?? <Inbox className="size-6" />}</span>
      <p className="text-sm font-semibold">{title}</p>
      {children ? <div className="max-w-md text-sm leading-6 text-[var(--cr-muted)]">{children}</div> : null}
    </div>
  );
}

export function AdminLoadingState({ label = "Loading" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-[var(--cr-muted)]">
      <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {label}…
    </div>
  );
}

export function AdminErrorState({ title = "This could not be loaded", children }: { title?: string; children?: ReactNode }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 px-4 py-8 text-center">
      <AlertTriangle className="size-6 text-[var(--cr-warn)]" aria-hidden="true" />
      <p className="text-sm font-semibold">{title}</p>
      {children ? <div className="max-w-md text-sm leading-6 text-[var(--cr-muted)]">{children}</div> : null}
    </div>
  );
}

export interface AdminColumn<T> {
  readonly header: string;
  readonly cell: (row: T) => ReactNode;
  readonly align?: "right";
  /** Hidden on narrow screens. */
  readonly wide?: boolean;
}

export function AdminTable<T>({ caption, columns, rows, rowKey }: { caption: string; columns: readonly AdminColumn<T>[]; rows: readonly T[]; rowKey: (row: T) => string }) {
  return (
    <div className="-mx-2 overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-[var(--cr-line)]">
            {columns.map((column) => (
              <th key={column.header} scope="col" className={cn("cr-label px-2 py-2 text-left", column.align === "right" && "text-right", column.wide && "max-sm:hidden")}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-b border-[var(--cr-line)] last:border-0">
              {columns.map((column) => (
                <td key={column.header} className={cn("px-2 py-2.5 align-middle", column.align === "right" && "text-right tabular-nums", column.wide && "max-sm:hidden")}>
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
