import { AdminAvatar } from "../../components/primitives";

/** A member's own picture from SONORA's storage, or their initials. Sizes: sm 32, md 36 (the Control Room's), lg 64. */
export function UserAvatar({ name, src, size = "md" }: { name: string; src?: string | null; size?: "sm" | "md" | "lg" }) {
  if (size !== "lg") return <AdminAvatar name={name} src={src} size={size} />;
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
  return (
    <span className="inline-grid size-16 shrink-0 place-items-center overflow-hidden rounded-full border border-[var(--cr-line-strong)] bg-[var(--cr-surface-2)] text-lg font-semibold text-[var(--cr-accent-text)]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt="" className="size-full object-cover" /> : initials}
    </span>
  );
}
