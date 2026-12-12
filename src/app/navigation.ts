import {
  BadgeCheck,
  BookOpenText,
  CalendarClock,
  CalendarDays,
  ClipboardList,
  DatabaseBackup,
  GraduationCap,
  Handshake,
  HeartHandshake,
  LayoutDashboard,
  Mic2,
  Newspaper,
  School,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserCircle,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react"

import { ADMIN_ONLY_ROLES, MANAGEMENT_VIEW_ROLES, hasRole } from "@/auth/access-control"
import type { Translations } from "@/i18n/types"
import type { Role } from "@/types"

export type NavLabelKey = Exclude<keyof Translations["nav"]["links"], "logout" | "teacherAwards">
export type NavGroupKey = keyof Translations["nav"]["groups"]

export type NavItem = {
  path: `/${string}`
  labelKey: NavLabelKey
  icon: LucideIcon
  /** Omitted means every signed-in role. The router enforces the same list. */
  roles?: readonly Role[]
}

export type NavGroup = { titleKey: NavGroupKey; items: readonly NavItem[] }

/**
 * Single source of truth for the signed-in area. The sidebar, breadcrumbs,
 * section search and the role guards in the router all read this table, so a
 * menu entry can never be visible to a role the route itself refuses.
 */
export const NAVIGATION: readonly NavGroup[] = [
  {
    titleKey: "dataPanel",
    items: [
      { path: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard },
      { path: "/operations", labelKey: "operations", icon: ClipboardList },
      { path: "/news", labelKey: "news", icon: Newspaper },
    ],
  },
  {
    titleKey: "apps",
    items: [
      { path: "/timetable", labelKey: "timetable", icon: CalendarDays },
      { path: "/club-schedule", labelKey: "clubSchedule", icon: CalendarClock },
      { path: "/league", labelKey: "league", icon: Trophy },
      { path: "/achievements", labelKey: "achievements", icon: Sparkles, roles: ["ADMIN", "STAFF", "COORDINATOR", "STUDENT"] },
      { path: "/skills", labelKey: "skills", icon: BadgeCheck },
    ],
  },
  {
    titleKey: "studentTeacher",
    items: [
      { path: "/portfolio", labelKey: "portfolio", icon: UserRound },
      { path: "/teachers", labelKey: "teachers", icon: GraduationCap },
      { path: "/podcasts", labelKey: "podcasts", icon: Mic2 },
      { path: "/team", labelKey: "team", icon: Handshake },
      { path: "/conduct", labelKey: "conduct", icon: HeartHandshake },
    ],
  },
  {
    titleKey: "schoolManagement",
    items: [
      { path: "/admin", labelKey: "adminPanel", icon: ShieldCheck, roles: ADMIN_ONLY_ROLES },
      { path: "/users", labelKey: "users", icon: UsersRound, roles: MANAGEMENT_VIEW_ROLES },
      { path: "/classes", labelKey: "classes", icon: School, roles: MANAGEMENT_VIEW_ROLES },
      { path: "/subjects", labelKey: "subjects", icon: BookOpenText, roles: MANAGEMENT_VIEW_ROLES },
      { path: "/school", labelKey: "school", icon: Settings2, roles: ADMIN_ONLY_ROLES },
      { path: "/backups", labelKey: "backups", icon: DatabaseBackup, roles: ADMIN_ONLY_ROLES },
    ],
  },
  {
    titleKey: "pages",
    items: [
      { path: "/security", labelKey: "security", icon: ShieldCheck },
      { path: "/profile", labelKey: "profile", icon: UserCircle },
    ],
  },
]

export const HOME_PATH = "/dashboard"

export function canSee(item: NavItem, role: Role | undefined) {
  return !item.roles || (role != null && hasRole(role, item.roles))
}

export function visibleNavigation(role: Role | undefined): NavGroup[] {
  return NAVIGATION
    .map((group) => ({ ...group, items: group.items.filter((item) => canSee(item, role)) }))
    .filter((group) => group.items.length > 0)
}

export function findNavEntry(pathname: string) {
  for (const group of NAVIGATION) {
    const item = group.items.find((candidate) => pathname === candidate.path || pathname.startsWith(`${candidate.path}/`))
    if (item) return { group, item }
  }
  return null
}
