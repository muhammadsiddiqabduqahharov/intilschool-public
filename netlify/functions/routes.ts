import { availableSchools, manageSchools, superAdmins, updateManagedSchool } from "./school-handlers"
import { publicSite, publicNews, publicImage, managePublicSite, managePublicTeacher } from './public-site-handlers'
import { publicClubs, publicLeague, publicTimetable } from './public-schedule-handlers'
import type { Context } from "@netlify/functions"

import { rollover, rolloverHistory } from "./academic-rollover"
import {
  createBackup, createClass, createQuickSubject, classCredentials, staffCredentials, setClassTeacher, createSubject, createUser, dashboard, deleteUser, exportData, getSchool, getUser,
  listBackups, listClasses, listSubjects, listUsers, references, resetUserPassword, updateClass, updateSchool, updateSubject, updateUser,
} from "./admin-handlers"
import { adminOverview, updateMaintenanceMode } from "./admin-panel-handlers"
import { dashboardInsights } from "./dashboard-insights"
import {
  certificateHolders, certificateImage, changeCertificateIssuedOn, deleteCertificate, exportCertificates, getXpScales, listCertificates, reviewCertificate, revokeCertificate, submitCertificate, updateCertificate, updateXpScale,
} from "./certificate-handlers"
import { createSkillAssessment, skillProfile, skillsFramework, skillsOverview, skillsRoster } from "./skills-handlers"
import { changePassword, initialize, login, logout, me, sessionStatus, setupStatus, updateMyProfile } from "./auth-handlers"
import { conductOverview, grantConductNominator, grantHomeroomNominators, revokeConductNominator, saveConductNominations } from "./conduct-handlers"
import { createClubScheduleEntry, deleteClubScheduleEntry, listClubSchedule, updateClubScheduleEntry } from "./club-schedule-handlers"
import { bellSchedule } from "./bell-schedule-handlers"
import {
  achievementUsers, createAchievement, createTeacherChoice, deleteAchievement, exportAchievements, exportLeague, exportPortfolio, teacherChoiceOptions, leagueOverview, portfolio, portfolioStudents, revokeAchievement,
  updateAchievement, updateLeagueSummary, updatePortfolio, updateSubjectMonth, userAchievements,
} from "./league-handlers"
import { maintenanceStatus } from "./maintenance"
import { getMedia } from "./media-handlers"
// import { accountMfa } from "./mfa-handlers"
import { createNews, deleteNews, listNews, updateNews } from "./news-handlers"
import { accountSessions, archiveAccount, forceLogout, archivedUsers, auditHistory, qualityReport } from "./operations-admin"
import { createPodcast, deletePodcast, listPodcasts, updatePodcast } from "./podcast-handlers"
import {
  beginRecoveryUpload, exportRecoveryBackup, recoveryChunk, removeRecoveryTransfer, restoreRecoveryBackup, verifiedBackups,
} from "./recovery-handlers"
import { requestImage, schoolRequests } from "./request-handlers"
import { attendanceReport, lessonAttendance, schoolDay, substituteTeacher } from "./school-day-handlers"
import { createTeamMember, deleteTeamMember, listTeam, updateTeamMember } from "./team-handlers"
import { listTeachers } from "./teachers-handlers"
import { createTimetableEntry, deleteTimetableEntry, listTimetable, updateTimetableEntry } from "./timetable-handlers"
import { createVacation, deleteVacation, listVacations, updateVacation } from "./vacation-handlers"

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
// A few legacy handlers are typed as possibly returning nothing; api.ts turns that into a 500.
type Handler = (request: Request, context: Context, params: string[]) => Promise<Response | undefined>
type RouteDefinition = {
  /** Exact path, or an anchored pattern whose capture groups become params. */
  path: string | RegExp
  /** Every captured param must pass this check, otherwise the route does not match. */
  params?: (params: string[]) => boolean
  handlers: Partial<Record<HttpMethod, Handler>>
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export const isUuid = (value: string | undefined) => value != null && UUID.test(value)
const uuidParam = (params: string[]) => isUuid(params[0])

/** Collection routes (`/news`) and item routes (`/news/:uuid`) share one shape. */
function resource(base: string, handlers: { list?: Handler; create?: Handler; update?: Handler; remove?: Handler }): RouteDefinition[] {
  return [
    { path: base, handlers: { GET: handlers.list, POST: handlers.create } },
    { path: new RegExp(`^${base}/([0-9a-f-]+)$`, "i"), params: uuidParam, handlers: { PATCH: handlers.update, DELETE: handlers.remove } },
  ]
}

/**
 * Declarative API map. Authentication happens before dispatch (deny by
 * default, see access-policy.ts); every handler still enforces its own roles,
 * CSRF and validation.
 */
export const ROUTES: readonly RouteDefinition[] = [
  {path:'/public/site',handlers:{GET:(r)=>publicSite(r)}},
  {path:/^\/public\/news\/([0-9a-f-]+)$/i,params:uuidParam,handlers:{GET:(r,_c,[id])=>publicNews(id,r)}},
  {path:'/public/images/hero',handlers:{GET:(r)=>publicImage('hero',undefined,r)}},
  {path:'/public/league',handlers:{GET:(r)=>publicLeague(r)}},
  {path:'/public/timetable',handlers:{GET:(r)=>publicTimetable(r)}},
  {path:'/public/clubs',handlers:{GET:(r)=>publicClubs(r)}},
  {path:/^\/public\/images\/(news|teacher)\/([0-9a-f-]+)$/i,params:params=>isUuid(params[1]),handlers:{GET:(r,_c,[kind,id])=>publicImage(kind,id,r)}},
  {path:'/public-site',handlers:{GET:(r,c)=>managePublicSite(r,c),PUT:(r,c)=>managePublicSite(r,c)}},
  {path:/^\/public-site\/teachers\/([0-9a-f-]+)$/i,params:uuidParam,handlers:{GET:(r,c,[id])=>managePublicTeacher(r,c,id),PUT:(r,c,[id])=>managePublicTeacher(r,c,id)}},
  { path: "/schools/available", handlers: { GET: (r) => availableSchools(r) } },
  { path: "/schools/manage", handlers: { GET: (r, c) => manageSchools(r, c), POST: (r, c) => manageSchools(r, c) } },
  { path: /^\/schools\/manage\/([0-9a-f-]+)$/i, params: uuidParam, handlers: { PATCH: (r, c, [id]) => updateManagedSchool(r, c, id) } },
  { path: "/schools/super-admins", handlers: { GET: (r) => superAdmins(r), POST: (r) => superAdmins(r) } },
  { path: "/setup/status", handlers: { GET: () => setupStatus() } },
  { path: "/setup/initialize", handlers: { POST: (r, c) => initialize(r, c) } },
  { path: "/maintenance/status", handlers: { GET: () => maintenanceStatus() } },
  { path: "/auth/login", handlers: { POST: (r, c) => login(r, c) } },
  { path: "/auth/session", handlers: { GET: (r) => sessionStatus(r) } },
  { path: "/auth/me", handlers: { GET: (r) => me(r) } },
  { path: "/auth/logout", handlers: { POST: (r, c) => logout(r, c) } },
  { path: "/auth/change-password", handlers: { POST: (r, c) => changePassword(r, c) } },
  { path: "/auth/profile", handlers: { PATCH: (r, c) => updateMyProfile(r, c) } },
  // { path: "/account/mfa", handlers: { GET: (r) => accountMfa(r), POST: (r) => accountMfa(r) } },
  { path: "/account/sessions", handlers: { GET: (r) => accountSessions(r), DELETE: (r) => accountSessions(r) } },
  { path: /^\/account\/sessions\/([a-f0-9]{64})$/, handlers: { DELETE: (r, _c, [id]) => accountSessions(r, id) } },

  { path: "/dashboard", handlers: { GET: (r) => dashboard(r) } },
  { path: "/dashboard/insights", handlers: { GET: (r) => dashboardInsights(r) } },

  { path: "/skills/framework", handlers: { GET: (r) => skillsFramework(r) } },
  { path: "/skills/roster", handlers: { GET: (r) => skillsRoster(r) } },
  { path: "/skills/profile", handlers: { GET: (r) => skillProfile(r) } },
  { path: "/skills/assessments", handlers: { POST: (r, c) => createSkillAssessment(r, c) } },
  { path: "/skills/overview", handlers: { GET: (r) => skillsOverview(r) } },
  { path: "/certificates/xp-scales", handlers: { GET: (r) => getXpScales(r) } },
  { path: /^\/certificates\/xp-scales\/([A-Za-z0-9_]+)$/, handlers: { PUT: (r, c, [code]) => updateXpScale(r, c, code) } },
  { path: "/certificates/export", handlers: { GET: (r, c) => exportCertificates(r, c) } },
  { path: "/certificates", handlers: { GET: (r) => listCertificates(r), POST: (r, c) => submitCertificate(r, c) } },
  { path: /^\/certificates\/([0-9a-f-]+)$/i, params: uuidParam, handlers: {
    PATCH: (r, c, [id]) => reviewCertificate(r, c, id),
    PUT: (r, c, [id]) => updateCertificate(r, c, id),
    DELETE: (r, c, [id]) => deleteCertificate(r, c, id),
  } },
  { path: /^\/certificates\/([0-9a-f-]+)\/image$/i, params: uuidParam, handlers: { GET: (r, _c, [id]) => certificateImage(r, id) } },
  { path: /^\/certificates\/([0-9a-f-]+)\/revoke$/i, params: uuidParam, handlers: { POST: (r, c, [id]) => revokeCertificate(r, c, id) } },
  { path: /^\/certificates\/([0-9a-f-]+)\/issued-on$/i, params: uuidParam, handlers: { PUT: (r, c, [id]) => changeCertificateIssuedOn(r, c, id) } },
  { path: "/certificates/holders", handlers: { GET: (r) => certificateHolders(r) } },
  { path: "/references", handlers: { GET: (r) => references(r) } },
  { path: "/bell-schedule", handlers: { GET: (r, c) => bellSchedule(r, c), PUT: (r, c) => bellSchedule(r, c) } },

  { path: "/operations/quality", handlers: { GET: (r) => qualityReport(r) } },
  { path: "/operations/requests", handlers: { GET: (r) => schoolRequests(r), POST: (r) => schoolRequests(r) } },
  { path: /^\/operations\/requests\/([0-9a-f-]+)$/i, params: uuidParam, handlers: { PATCH: (r, _c, [id]) => schoolRequests(r, id) } },
  { path: /^\/operations\/requests\/([0-9a-f-]+)\/image$/i, params: uuidParam, handlers: { GET: (r, _c, [id]) => requestImage(r, id) } },
  { path: "/operations/day", handlers: { GET: (r) => schoolDay(r) } },
  { path: "/operations/substitutions", handlers: { POST: (r) => substituteTeacher(r) } },
  { path: "/operations/attendance", handlers: { GET: (r) => lessonAttendance(r), PUT: (r) => lessonAttendance(r) } },
  { path: "/operations/attendance-report", handlers: { GET: (r) => attendanceReport(r) } },
  { path: "/operations/rollover", handlers: { GET: (r) => rollover(r), POST: (r) => rollover(r) } },
  { path: "/operations/years", handlers: { GET: (r) => rolloverHistory(r) } },
  { path: "/operations/archive", handlers: { GET: (r) => archivedUsers(r) } },
  { path: "/operations/audit", handlers: { GET: (r) => auditHistory(r) } },

  { path: "/admin/overview", handlers: { GET: (r) => adminOverview(r) } },
  { path: "/admin/maintenance", handlers: { PATCH: (r, c) => updateMaintenanceMode(r, c) } },

  { path: "/users", handlers: { GET: (r) => listUsers(r), POST: (r, c) => createUser(r, c) } },
  { path: /^\/users\/([0-9a-f-]+)$/i, params: uuidParam, handlers: {
    GET: (r, _c, [id]) => getUser(r, id), PATCH: (r, c, [id]) => updateUser(r, c, id), DELETE: (r, c, [id]) => deleteUser(r, c, id),
  } },
  { path: /^\/users\/([0-9a-f-]+)\/reset-password$/i, params: uuidParam, handlers: { POST: (r, c, [id]) => resetUserPassword(r, c, id) } },
  { path: /^\/users\/([0-9a-f-]+)\/logout$/i, params: uuidParam, handlers: { POST: (r, _c, [id]) => forceLogout(r, id) } },
  { path: /^\/users\/([0-9a-f-]+)\/archive$/i, params: uuidParam, handlers: { POST: (r, _c, [id]) => archiveAccount(r, id, false) } },
  { path: /^\/users\/([0-9a-f-]+)\/restore$/i, params: uuidParam, handlers: { POST: (r, _c, [id]) => archiveAccount(r, id, true) } },

  { path: "/school", handlers: { GET: (r) => getSchool(r), PATCH: (r, c) => updateSchool(r, c) } },
  ...resource("/classes", { list: (r) => listClasses(r), create: (r, c) => createClass(r, c), update: (r, c, [id]) => updateClass(r, c, id) }),
  { path: /^\/classes\/([0-9a-f-]+)\/teacher$/i, params: uuidParam, handlers: { PUT: (r, c, [id]) => setClassTeacher(r, c, id) } },
  { path: /^\/classes\/([0-9a-f-]+)\/credentials$/i, params: uuidParam, handlers: { POST: (r, c, [id]) => classCredentials(r, c, id) } },
  { path: "/users/staff-credentials", handlers: { POST: (r, c) => staffCredentials(r, c) } },
  { path: "/teachers", handlers: { GET: (r) => listTeachers(r) } },
  { path: "/subjects/quick-create", handlers: { POST: (r, c) => createQuickSubject(r, c) } },
  ...resource("/subjects", { list: (r) => listSubjects(r), create: (r, c) => createSubject(r, c), update: (r, c, [id]) => updateSubject(r, c, id) }),
  ...resource("/timetable", {
    list: (r) => listTimetable(r), create: (r, c) => createTimetableEntry(r, c),
    update: (r, c, [id]) => updateTimetableEntry(r, c, id), remove: (r, c, [id]) => deleteTimetableEntry(r, c, id),
  }),
  ...resource("/club-schedule", {
    list: (r) => listClubSchedule(r), create: (r, c) => createClubScheduleEntry(r, c),
    update: (r, c, [id]) => updateClubScheduleEntry(r, c, id), remove: (r, c, [id]) => deleteClubScheduleEntry(r, c, id),
  }),
  ...resource("/vacations", {
    list: (r) => listVacations(r), create: (r, c) => createVacation(r, c),
    update: (r, c, [id]) => updateVacation(r, c, id), remove: (r, c, [id]) => deleteVacation(r, c, id),
  }),

  { path: "/league", handlers: { GET: (r) => leagueOverview(r) } },
  { path: "/league/export", handlers: { GET: (r, c) => exportLeague(r, c) } },
  { path: "/league/achievements", handlers: { POST: (r, c) => createAchievement(r, c) } },
  { path: /^\/league\/achievements\/([0-9a-f-]+)$/i, params: uuidParam, handlers: {
    PATCH: (r, c, [id]) => updateAchievement(r, c, id),
    DELETE: (r, c, [id]) => deleteAchievement(r, c, id),
  } },
  { path: /^\/league\/achievements\/([0-9a-f-]+)\/revoke$/i, params: uuidParam, handlers: { POST: (r, c, [id]) => revokeAchievement(r, c, id) } },
  { path: "/league/teacher-choice", handlers: { GET: (r) => teacherChoiceOptions(r), POST: (r, c) => createTeacherChoice(r, c) } },
  { path: "/league/summaries", handlers: { PUT: (r, c) => updateLeagueSummary(r, c) } },
  { path: "/league/subject-month", handlers: { PUT: (r, c) => updateSubjectMonth(r, c) } },
  { path: "/achievements", handlers: { GET: (r) => userAchievements(r) } },
  { path: "/achievements/export", handlers: { GET: (r, c) => exportAchievements(r, c) } },
  { path: "/achievements/users", handlers: { GET: (r) => achievementUsers(r) } },
  { path: "/conduct", handlers: { GET: (r) => conductOverview(r) } },
  { path: "/conduct/nominations", handlers: { PUT: (r, c) => saveConductNominations(r, c) } },
  { path: "/conduct/nominators", handlers: { POST: (r, c) => grantConductNominator(r, c) } },
  { path: "/conduct/nominators/homeroom", handlers: { POST: (r, c) => grantHomeroomNominators(r, c) } },
  { path: /^\/conduct\/nominators\/([0-9a-f-]+)$/i, params: uuidParam, handlers: { DELETE: (r, c, [id]) => revokeConductNominator(r, c, id) } },
  { path: "/portfolio/students", handlers: { GET: (r) => portfolioStudents(r) } },
  { path: "/portfolio/export", handlers: { GET: (r, c) => exportPortfolio(r, c) } },
  { path: "/portfolio", handlers: { GET: (r) => portfolio(r), PATCH: (r, c) => updatePortfolio(r, c) } },

  ...resource("/podcasts", {
    list: (r) => listPodcasts(r), create: (r, c) => createPodcast(r, c),
    update: (r, c, [id]) => updatePodcast(r, c, id), remove: (r, c, [id]) => deletePodcast(r, c, id),
  }),
  ...resource("/news", {
    list: (r) => listNews(r), create: (r, c) => createNews(r, c),
    update: (r, c, [id]) => updateNews(r, c, id), remove: (r, c, [id]) => deleteNews(r, c, id),
  }),
  ...resource("/team", {
    list: (r) => listTeam(r), create: (r, c) => createTeamMember(r, c),
    update: (r, c, [id]) => updateTeamMember(r, c, id), remove: (r, c, [id]) => deleteTeamMember(r, c, id),
  }),
  { path: /^\/media\/(media\/(?:news|podcasts|team|achievements|requests|certificates)\/[0-9a-f-]+\.(?:jpg|png|webp))$/i, handlers: { GET: (r, _c, [key]) => getMedia(r, key) } },

  { path: "/backups", handlers: { GET: (r) => listBackups(r), POST: (r, c) => createBackup(r, c) } },
  { path: "/backups/export", handlers: { GET: (r, c) => exportData(r, c) } },
  { path: "/backups/recovery-export", handlers: { POST: (r, c) => exportRecoveryBackup(r, c) } },
  { path: "/backups/upload", handlers: { POST: (r) => beginRecoveryUpload(r) } },
  { path: /^\/backups\/transfers\/([0-9a-f-]+)$/i, params: uuidParam, handlers: { DELETE: (r, _c, [id]) => removeRecoveryTransfer(r, id) } },
  { path: /^\/backups\/transfers\/([0-9a-f-]+)\/(\d+)$/i, params: uuidParam, handlers: {
    GET: (r, _c, [id, index]) => recoveryChunk(r, id, Number(index)), PUT: (r, _c, [id, index]) => recoveryChunk(r, id, Number(index)),
  } },
  { path: "/backups/verifications", handlers: { GET: (r) => verifiedBackups(r) } },
  { path: "/backups/verify", handlers: { POST: (r, c) => restoreRecoveryBackup(r, c) } },
  { path: "/backups/restore", handlers: { POST: (r, c) => restoreRecoveryBackup(r, c) } },
]

export type RouteMatch =
  | { kind: "found"; handler: Handler; params: string[] }
  | { kind: "method-not-allowed"; allow: HttpMethod[] }
  | { kind: "not-found" }

export function matchRoute(path: string, method: string, routes: readonly RouteDefinition[] = ROUTES): RouteMatch {
  let allowed: HttpMethod[] | null = null
  for (const route of routes) {
    let params: string[]
    if (typeof route.path === "string") {
      if (route.path !== path) continue
      params = []
    } else {
      const match = route.path.exec(path)
      if (!match) continue
      params = match.slice(1)
      if (route.params && !route.params(params)) continue
    }
    const handler = route.handlers[method.toUpperCase() as HttpMethod]
    if (handler) return { kind: "found", handler, params }
    allowed = [...(allowed ?? []), ...(Object.keys(route.handlers) as HttpMethod[]).filter((name) => route.handlers[name])]
  }
  return allowed ? { kind: "method-not-allowed", allow: [...new Set(allowed)] } : { kind: "not-found" }
}
