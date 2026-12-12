import type { ComponentType } from "react"

import type { NavLabelKey } from "@/app/navigation"

type Loader = () => Promise<ComponentType>

function pick<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K): Loader {
  return () => load().then((module) => module[name])
}

// Every navigation entry must name its page here; the type makes a missing one a build error.
export const PAGE_LOADERS: Record<NavLabelKey, Loader> = {
  dashboard: pick(() => import("@/pages/dashboard-page"), "DashboardPage"),
  operations: pick(() => import("@/pages/operations-page"), "OperationsPage"),
  news: pick(() => import("@/pages/news-page"), "NewsPage"),
  timetable: pick(() => import("@/pages/timetable-page"), "TimetablePage"),
  clubSchedule: pick(() => import("@/pages/club-schedule-page"), "ClubSchedulePage"),
  league: pick(() => import("@/pages/league-page"), "LeaguePage"),
  achievements: pick(() => import("@/pages/achievements-page"), "AchievementsPage"),
  skills: pick(() => import("@/pages/skills-page"), "SkillsPage"),
  portfolio: pick(() => import("@/pages/portfolio-page"), "PortfolioPage"),
  podcasts: pick(() => import("@/pages/podcasts-page"), "PodcastsPage"),
  team: pick(() => import("@/pages/team-page"), "TeamPage"),
  teachers: pick(() => import("@/pages/teachers-page"), "TeachersPage"),
  conduct: pick(() => import("@/pages/conduct-page"), "ConductPage"),
  adminPanel: pick(() => import("@/pages/admin-panel-page"), "AdminPanelPage"),
  users: pick(() => import("@/pages/users-page"), "UsersPage"),
  classes: pick(() => import("@/pages/classes-page"), "ClassesPage"),
  subjects: pick(() => import("@/pages/subjects-page"), "SubjectsPage"),
  school: pick(() => import("@/pages/school-page"), "SchoolPage"),
  backups: pick(() => import("@/pages/backups-page"), "BackupsPage"),
  security: pick(() => import("@/pages/security-page"), "SecurityPage"),
  profile: pick(() => import("@/pages/profile-page"), "ProfilePage"),
}

const started = new Set<NavLabelKey>()

/**
 * Starts downloading a page's code when the pointer rests on its link, so the
 * click that follows opens instantly instead of flashing a loading block.
 */
export function preloadPage(key: NavLabelKey) {
  if (started.has(key)) return
  started.add(key)
  void PAGE_LOADERS[key]().catch(() => started.delete(key))
}
