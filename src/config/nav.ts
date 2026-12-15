import {
  ChartColumn,
  Compass,
  Home,
  Library,
  MessageSquare,
  Newspaper,
  Radio,
  Settings,
  UserRoundSearch,
  Users,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  readonly label: string;
  readonly href: string;
  readonly icon: LucideIcon;
}

/** The four main areas, shown in the website header. */
export const mainNav: readonly NavItem[] = [
  { label: "Discover", href: "/discover", icon: Compass },
  { label: "Rooms", href: "/rooms", icon: Radio },
  { label: "Friends", href: "/friends", icon: Users },
  { label: "Library", href: "/library", icon: Library },
];

/** The app sidebar. */
export const appNav: readonly NavItem[] = [
  { label: "Home", href: "/dashboard", icon: Home },
  { label: "Feed", href: "/feed", icon: Newspaper },
  ...mainNav,
  { label: "People", href: "/people", icon: UserRoundSearch },
  { label: "Insights", href: "/insights", icon: ChartColumn },
  { label: "Messages", href: "/messages", icon: MessageSquare },
  { label: "Settings", href: "/settings", icon: Settings },
];

/** True when `pathname` is this item's page or one of its sub-pages. */
export function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
