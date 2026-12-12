import {
  BadgeCheck,
  CalendarClock,
  FileBadge,
  Target,
  CalendarDays,
  ClipboardCheck,
  DatabaseBackup,
  Megaphone,
  Sparkles,
  Trophy,
  UserPlus,
  UserRound,
  type LucideIcon,
} from "lucide-react"

import { canSee, findNavEntry } from "@/app/navigation"
import type { ShellTranslations } from "@/i18n/shell-translations"
import type { Role } from "@/types"

export type QuickAction = {
  key: keyof ShellTranslations["quick"]
  path: `/${string}`
  icon: LucideIcon
  roles: readonly Role[]
}

const MANAGEMENT: readonly Role[] = ["ADMIN", "STAFF", "COORDINATOR"]

export const QUICK_ACTIONS: readonly QuickAction[] = [
  { key: "createAccount", path: "/users", icon: UserPlus, roles: ["ADMIN"] },
  { key: "giveXp", path: "/achievements", icon: Trophy, roles: ["ADMIN", "COORDINATOR"] },
  { key: "attendance", path: "/operations", icon: ClipboardCheck, roles: ["ADMIN", "STAFF", "TEACHER"] },
  { key: "announcement", path: "/news", icon: Megaphone, roles: MANAGEMENT },
  { key: "backup", path: "/backups", icon: DatabaseBackup, roles: ["ADMIN"] },
  { key: "timetable", path: "/timetable", icon: CalendarDays, roles: ["TEACHER", "STUDENT"] },
  // Ustozlarda XP yo‘q, «Yutuqlar va XP» sahifasi ham ularga ochilmaydi.
  { key: "achievements", path: "/achievements", icon: Sparkles, roles: ["STUDENT"] },
  { key: "portfolio", path: "/portfolio", icon: UserRound, roles: ["COORDINATOR", "TEACHER", "STUDENT"] },
  { key: "clubs", path: "/club-schedule", icon: CalendarClock, roles: ["STUDENT"] },
  { key: "assessSkills", path: "/skills?tab=assess", icon: Target, roles: ["ADMIN", "STAFF", "COORDINATOR", "TEACHER"] },
  { key: "reviewCertificates", path: "/skills?tab=certificates&status=PENDING", icon: BadgeCheck, roles: MANAGEMENT },
  { key: "addCertificate", path: "/skills?tab=certificates", icon: FileBadge, roles: ["COORDINATOR", "TEACHER"] },
]

/** An action appears only when the role owns it and the target page itself admits the role. */
export function quickActionsFor(role: Role | undefined) {
  if (!role) return []
  return QUICK_ACTIONS.filter((action) => {
    // Actions may carry a query (?tab=…); the page itself decides access.
    const entry = findNavEntry(action.path.split("?")[0])
    return action.roles.includes(role) && entry != null && canSee(entry.item, role)
  })
}
