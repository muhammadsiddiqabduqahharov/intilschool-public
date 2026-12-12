import { useMemo, useState } from "react"
import { FileBadge, Search, Target, UserRound } from "lucide-react"
import { useSearchParams } from "react-router-dom"

import { useAuth } from "@/auth/auth-context"
import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { AssessmentDialog } from "@/features/skills/assessment-dialog"
import { CertificateDialog } from "@/features/skills/certificate-dialog"
import { CertificatesPanel } from "@/features/skills/certificates-panel"
import { CertificateXpScalesPanel } from "@/features/skills/xp-scales-panel"
import { SkillsOverviewPanel } from "@/features/skills/overview-panel"
import { fieldClass } from "@/features/skills/skill-badges"
import { StudentSkillProfile } from "@/features/skills/student-skill-profile"
import { useSkillFramework, useSkillProfile, useSkillRoster, type CertificateFilter, type SkillFramework } from "@/features/skills/api"
import { formatDateValue } from "@/lib/format"
import { ApiError } from "@/lib/api"

import { tr } from "../../shared/text"
type Tab = "overview" | "assess" | "profile" | "certificates" | "xp-scales"

const CERTIFICATE_FILTERS: readonly CertificateFilter[] = ["", "PENDING", "VERIFIED", "REJECTED", "EXPIRING"]

export function SkillsPage() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const framework = useSkillFramework()
  const role = user?.role
  const management = role === "ADMIN" || role === "STAFF" || role === "COORDINATOR"
  const privileged = role === "ADMIN" || role === "COORDINATOR"

  const tabs: Array<[Tab, string]> = role === "STUDENT"
    ? [["profile", tr("Mening ko‘nikmalarim")], ["certificates", tr("Sertifikatlarim")]]
    : role === "ADMIN"
      ? [["overview", tr("Umumiy tahlil")], ["assess", tr("Ko‘nikmalarni kuzatish")], ["certificates", tr("Sertifikatlar")], ["xp-scales", tr("XP mezonlari")]]
      : management
        ? [["overview", tr("Umumiy tahlil")], ["assess", tr("Ko‘nikmalarni kuzatish")], ["certificates", tr("Sertifikatlar")]]
        : [["assess", tr("Ko‘nikmalarni kuzatish")], ["certificates", tr("Sertifikatlar")]]
  const requested = searchParams.get("tab") as Tab | null
  const tab = tabs.some(([id]) => id === requested) ? (requested as Tab) : tabs[0][0]
  const statusParam = searchParams.get("status") ?? ""
  const initialStatus = (CERTIFICATE_FILTERS.includes(statusParam as CertificateFilter) ? statusParam : "") as CertificateFilter

  function openTab(next: Tab) {
    const params = new URLSearchParams(searchParams)
    params.set("tab", next)
    params.delete("status")
    setSearchParams(params, { replace: true })
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={tr("Ko‘nikmalar va sertifikatlar")}
        description={tr("Baho emas: dalilga asoslangan ko‘nikma kuzatuvi, qobiliyatlar xaritasi va tasdiqlangan sertifikatlar.")}
      />

      <div className="pill-tabs" role="tablist" aria-label={tr("Bo‘limlar")}>
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`pill-tab ${tab === id ? "pill-tab-active" : ""}`} onClick={() => openTab(id)}>
            {label}
          </button>
        ))}
      </div>

      {framework.isLoading ? <LoadingBlock /> : framework.isError || !framework.data ? (
        <EmptyState
          icon={Target}
          title={tr("Bo‘lim hozircha ishlamayapti")}
          description={framework.error instanceof ApiError ? framework.error.message : tr("Qayta urinib ko‘ring.")}
        />
      ) : (
        <>
          {tab === "overview" && management && <SkillsOverviewPanel />}
          {tab === "assess" && role !== "STUDENT" && <AssessPanel framework={framework.data} admin={privileged} />}
          {tab === "profile" && role === "STUDENT" && <OwnProfile framework={framework.data} />}
          {tab === "certificates" && (
            <CertificatesPanel framework={framework.data} role={role!} userId={user!.id} initialStatus={initialStatus} />
          )}
          {tab === "xp-scales" && role === "ADMIN" && <CertificateXpScalesPanel />}
        </>
      )}
    </div>
  )
}

function OwnProfile({ framework }: { framework: SkillFramework }) {
  const profile = useSkillProfile(null)
  if (profile.isLoading) return <LoadingBlock />
  if (profile.isError || !profile.data) {
    return <EmptyState icon={UserRound} title={tr("Profil yuklanmadi")} description={profile.error instanceof ApiError ? profile.error.message : tr("Qayta urinib ko‘ring.")} />
  }
  return <StudentSkillProfile profile={profile.data} framework={framework} />
}

function AssessPanel({ framework, admin }: { framework: SkillFramework; admin: boolean }) {
  const [searchParams, setSearchParams] = useSearchParams()
  const classParam = searchParams.get("classId") ?? ""
  const studentId = searchParams.get("student")
  const [search, setSearch] = useState("")
  const [assessing, setAssessing] = useState(false)
  const [addingCertificate, setAddingCertificate] = useState(false)
  const roster = useSkillRoster(classParam, true)
  const profile = useSkillProfile(studentId, Boolean(studentId))

  const students = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("uz")
    return (roster.data?.students ?? []).filter((student) => !query || student.fullName.toLocaleLowerCase("uz").includes(query) || student.studentCode?.toLocaleLowerCase("uz").includes(query))
  }, [roster.data, search])

  function update(key: string, value: string | null) {
    const params = new URLSearchParams(searchParams)
    if (value) params.set(key, value)
    else params.delete(key)
    if (key === "classId") params.delete("student")
    setSearchParams(params, { replace: true })
  }

  if (roster.isLoading) return <LoadingBlock />
  if (roster.isError || !roster.data) {
    return <EmptyState icon={Target} title={tr("Ro‘yxat yuklanmadi")} description={roster.error instanceof ApiError ? roster.error.message : tr("Qayta urinib ko‘ring.")} />
  }
  if (roster.data.classes.length === 0) {
    return <EmptyState icon={Target} title={tr("Sinf topilmadi")} description={tr("Dars jadvalida sizga biriktirilgan sinf yo‘q. Jadval kiritilgach o‘quvchilar shu yerda chiqadi.")} />
  }

  const selectedStudent = roster.data.students.find((student) => student.id === studentId)

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
      <aside className="overflow-hidden rounded-lg border border-border bg-card shadow-[var(--shadow-card)] lg:sticky lg:top-[calc(var(--header-height)+1rem)]" aria-label={tr("O‘quvchilar")}>
        <div className="space-y-2 border-b border-border p-3">
          <label htmlFor="skills-class" className="sr-only">{tr("Sinf")}</label>
          <select id="skills-class" className={fieldClass} value={roster.data.classId ?? ""} onChange={(event) => update("classId", event.target.value)}>
            {roster.data.classes.map((item) => <option key={item.id} value={item.id}>{tr(item.name)}</option>)}
          </select>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tr("O‘quvchini qidirish")} className="pl-9" aria-label={tr("O‘quvchini qidirish")} />
          </div>
        </div>
        <ul className="max-h-[60svh] divide-y divide-border overflow-y-auto">
          {students.length === 0 && <li className="px-4 py-5 text-sm text-muted-foreground">{tr("O‘quvchi topilmadi.")}</li>}
          {students.map((student) => (
            <li key={student.id}>
              <button
                type="button"
                onClick={() => update("student", student.id)}
                aria-current={student.id === studentId}
                className={`list-row flex w-full items-center justify-between gap-3 px-4 py-3 text-left ${student.id === studentId ? "bg-accent" : ""}`}
              >
                <span className="min-w-0">
                  <span className={`block truncate text-[0.8125rem] font-semibold ${student.id === studentId ? "text-accent-foreground" : "text-foreground"}`}>{student.fullName}</span>
                  <span className="block text-xs text-muted-foreground">
                    {student.lastAssessedOn ? tr("Oxirgi kuzatuv: {date}", { date: formatDateValue(student.lastAssessedOn) }) : tr("Kuzatilmagan")}
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                  <span className="block"><Target className="mr-1 inline size-3" aria-hidden="true" />{student.assessedSkills}</span>
                  <span className="block"><FileBadge className="mr-1 inline size-3" aria-hidden="true" />{student.verifiedCertificates}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      <div className="min-w-0">
        {!studentId ? (
          <EmptyState icon={UserRound} title={tr("O‘quvchini tanlang")} description={tr("Chapdagi ro‘yxatdan o‘quvchini tanlang: ko‘nikma xaritasi, kuzatuvlar tarixi va sertifikatlari ochiladi.")} />
        ) : profile.isLoading ? <LoadingBlock /> : profile.isError || !profile.data ? (
          <EmptyState icon={UserRound} title={tr("Profil yuklanmadi")} description={profile.error instanceof ApiError ? profile.error.message : tr("Qayta urinib ko‘ring.")} />
        ) : (
          <StudentSkillProfile
            profile={profile.data}
            framework={framework}
            actions={(
              <>
                <Button onClick={() => setAssessing(true)}><Target aria-hidden="true" />{tr("Kuzatuv qo‘shish")}</Button>
                {/* Only the class teacher or an admin enters a student's certificate. */}
                {roster.data.canEnterCertificates && (
                  <Button variant="outline" onClick={() => setAddingCertificate(true)}><FileBadge aria-hidden="true" />{tr("Sertifikat kiritish")}</Button>
                )}
              </>
            )}
          />
        )}
      </div>

      {profile.data && (
        <>
          <AssessmentDialog open={assessing} onOpenChange={setAssessing} student={{ id: profile.data.student.id, fullName: selectedStudent?.fullName ?? profile.data.student.fullName }} framework={framework} />
          <CertificateDialog open={addingCertificate} onOpenChange={setAddingCertificate} framework={framework} holder={{ id: profile.data.student.id, fullName: profile.data.student.fullName, role: "STUDENT" }} mode={admin ? "admin" : "homeroom"} />
        </>
      )}
    </div>
  )
}
