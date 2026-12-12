import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { api } from "@/lib/api"
import type { XpScale } from "../../../shared/certificate-xp"
import type { AssessmentSource, CertificateAudience, CertificateCategory, CertificateStatus } from "../../../shared/skills"

export type Skill = { id: string; code: string; name: string; description: string }
export type SkillDomain = { id: string; code: string; name: string; description: string; color: string; skills: Skill[] }
export type CertificateType = {
  id: string
  code: string
  name: string
  category: CertificateCategory
  levelHint: string
  validityMonths: number | null
  skillId: string | null
  skillName: string | null
  defaultXp: number
  audience: CertificateAudience
  xpScale?: unknown
}
export type SkillFramework = { domains: SkillDomain[]; certificateTypes: CertificateType[] }

export type Certificate = {
  id: string
  holderId: string
  holderName: string
  holderRole: "STUDENT" | "TEACHER"
  className: string | null
  typeId: string
  typeName: string
  category: CertificateCategory
  skillId: string | null
  title: string
  issuer: string
  result: string
  typeCode: string
  /** A national certificate's subject. */
  subjectId: string | null
  subjectName: string | null
  credentialId: string
  issuedOn: string
  expiresOn: string | null
  status: CertificateStatus
  reviewNote: string
  hasImage: boolean
  xpSuggested: number
  xpAwarded: number | null
  xpNote: string
  achievementId: string | null
  submittedById: string
  submittedByName: string
  reviewedByName: string | null
  reviewedAt: string | null
  revokedByName: string | null
  revokedAt: string | null
  revokeReason: string
  createdAt: string
  /** Present on list responses: what this viewer may do with the row. */
  canReview?: boolean
  canRevoke?: boolean
  canEdit?: boolean
  canDelete?: boolean
}

export type CertificateHolder = { id: string; fullName: string; role: "STUDENT" | "TEACHER"; classId: string | null; className: string | null; studentCode: string | null }

export type SkillProfile = {
  student: { id: string; fullName: string; studentCode: string | null; className: string | null }
  currentLevels: { skillId: string; level: number; assessedOn: string }[]
  history: {
    id: string
    skillId: string
    skillName: string
    domainName: string
    level: number
    evidence: string
    source: AssessmentSource
    assessedOn: string
    assessorName: string
    certificateId: string | null
  }[]
  certificates: Certificate[]
}

export type SkillRoster = {
  classes: { id: string; name: string; isHomeroom: boolean }[]
  classId: string | null
  canEnterCertificates: boolean
  students: { id: string; fullName: string; studentCode: string | null; assessedSkills: number; lastAssessedOn: string | null; verifiedCertificates: number }[]
}

export type SkillOverview = {
  totals: {
    students: number
    assessedStudents: number
    assessmentsLast30Days: number
    verifiedCertificates: number
    pendingCertificates: number
    expiringCertificates: number
    expiredCertificates: number
  }
  domains: { id: string; name: string; color: string; average: number | null; students: number }[]
  classes: { id: string; name: string; students: number; assessedStudents: number; average: number | null; certifiedStudents: number }[]
  expiring: Certificate[]
  certificateTypes: { name: string; category: CertificateCategory; count: number }[]
}

export type CertificateFilter = "" | CertificateStatus | "EXPIRING"

export function useSkillFramework() {
  return useQuery({ queryKey: ["skills", "framework"], queryFn: () => api<SkillFramework>("/skills/framework"), staleTime: 10 * 60_000, retry: false })
}

export function useSkillRoster(classId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["skills", "roster", classId],
    queryFn: () => api<SkillRoster>(`/skills/roster?classId=${encodeURIComponent(classId)}`),
    enabled,
  })
}

export function useSkillProfile(studentId: string | null, enabled = true) {
  return useQuery({
    queryKey: ["skills", "profile", studentId ?? "self"],
    queryFn: () => api<SkillProfile>(studentId ? `/skills/profile?studentId=${encodeURIComponent(studentId)}` : "/skills/profile"),
    enabled,
  })
}

export type HolderScope = "" | "STUDENT" | "TEACHER"

export function useCertificates(status: CertificateFilter, holderRole: HolderScope = "", holderId?: string | null) {
  const params = new URLSearchParams({ status })
  if (holderRole) params.set("holderRole", holderRole)
  if (holderId) params.set("holderId", holderId)
  return useQuery({
    queryKey: ["skills", "certificates", status, holderRole, holderId ?? ""],
    queryFn: () => api<{ certificates: Certificate[] }>(`/certificates?${params}`),
  })
}

/** People the viewer may enter certificates for (admin: everyone; class teacher: own classes and self). */
export function useCertificateHolders(enabled: boolean) {
  return useQuery({
    queryKey: ["skills", "holders"],
    queryFn: () => api<{ holders: CertificateHolder[]; homeroomClasses: { id: string; name: string }[] }>("/certificates/holders"),
    enabled,
    staleTime: 60_000,
  })
}

export function useSkillOverview(enabled: boolean) {
  return useQuery({ queryKey: ["skills", "overview"], queryFn: () => api<SkillOverview>("/skills/overview"), enabled })
}

export type CertificateXpScaleItem = {
  id: string
  code: string
  name: string
  category: CertificateCategory
  defaultScale: XpScale
  currentScale: XpScale
  isCustom: boolean
}

export function useCertificateXpScales(enabled: boolean) {
  return useQuery({
    queryKey: ["skills", "xp-scales"],
    queryFn: () => api<{ scales: CertificateXpScaleItem[] }>("/certificates/xp-scales"),
    enabled,
    staleTime: 60_000,
  })
}

export function useUpdateCertificateXpScale() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ code, scale }: { code: string; scale: XpScale | null }) =>
      api<{ message: string; scale: XpScale; isCustom: boolean; recalculated: number }>(`/certificates/xp-scales/${code}`, {
        method: "PUT",
        body: JSON.stringify({ scale }),
      }),
    onSuccess: (data) => {
      // Recalculated certificates change XP everywhere: league, profiles, history.
      void queryClient.invalidateQueries(data.recalculated ? undefined : { queryKey: ["skills"] })
    },
  })
}
