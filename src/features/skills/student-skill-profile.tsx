import { translateStored } from "@/i18n/runtime"
import { useState, type ReactNode } from "react"
import { FileBadge, History } from "lucide-react"

import { formatDateValue } from "@/lib/format"
import { ASSESSMENT_SOURCES, averageLevel, skillLevelName } from "../../../shared/skills"
import type { Certificate, SkillFramework, SkillProfile } from "./api"
import { CertificateCards, CertificateImageDialog } from "./certificates-panel"
import { LevelMeter } from "./skill-badges"
import { SkillRadar } from "./skill-radar"

import { tr } from "../../../shared/text"
export function StudentSkillProfile({ profile, framework, actions }: { profile: SkillProfile; framework: SkillFramework; actions?: ReactNode }) {
  const [viewing, setViewing] = useState<Certificate | null>(null)
  const levels = new Map(profile.currentLevels.map((item) => [item.skillId, item]))
  const totalSkills = framework.domains.reduce((sum, domain) => sum + domain.skills.length, 0)
  const domains = framework.domains.map((domain) => ({
    ...domain,
    average: averageLevel(domain.skills.map((skill) => levels.get(skill.id)?.level).filter((level): level is number => level != null)),
  }))
  const verified = profile.certificates.filter((certificate) => certificate.status === "VERIFIED")
  const lastAssessed = profile.history[0]?.assessedOn

  const stats = [
    { label: tr("Kuzatilgan ko‘nikmalar"), value: `${profile.currentLevels.length} / ${totalSkills}` },
    { label: tr("O‘rtacha daraja"), value: averageLevel(profile.currentLevels.map((item) => item.level))?.toString() ?? "—" },
    { label: tr("Tasdiqlangan sertifikatlar"), value: String(verified.length) },
    { label: tr("Oxirgi kuzatuv"), value: lastAssessed ? formatDateValue(lastAssessed) : "—" },
  ]

  return (
    <div className="space-y-6">
      <section className="app-page-header relative overflow-hidden rounded-lg border border-border py-5 pl-7 pr-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div className="min-w-0">
            <p className="section-kicker">{tr("Ko‘nikma profili")}</p>
            <h2 className="mt-1 text-xl font-bold text-foreground">{profile.student.fullName}</h2>
            <p className="mt-1 text-[0.8125rem] text-muted-foreground">
              {[profile.student.className, profile.student.studentCode].filter(Boolean).join(" · ") || tr("Sinf biriktirilmagan")}
            </p>
          </div>
          {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border lg:grid-cols-4">
          {stats.map((stat) => (
            <div key={stat.label} className="bg-card px-4 py-3">
              <dt className="text-xs font-medium text-muted-foreground">{stat.label}</dt>
              <dd className="mt-0.5 text-lg font-bold tabular-nums text-foreground">{stat.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <section className="rounded-lg border border-border bg-card p-5 shadow-[var(--shadow-card)]" aria-labelledby="skill-map-title">
          <h3 id="skill-map-title" className="section-title">{tr("Ko‘nikmalar xaritasi")}</h3>
          <SkillRadar title={tr("{fullName}: yo‘nalishlar bo‘yicha o‘rtacha daraja", { fullName: profile.student.fullName })} axes={domains.map((domain) => ({ label: tr(domain.name), value: domain.average, color: domain.color }))} />
          <p className="mt-2 text-center text-xs text-muted-foreground">{tr("Markaz — kuzatilmagan, tashqi chiziq — 5-daraja (namunaviy).")}</p>
        </section>

        <section className="overflow-hidden rounded-lg border border-border bg-card shadow-[var(--shadow-card)]" aria-labelledby="skill-list-title">
          <h3 id="skill-list-title" className="border-b border-border px-5 py-3.5 text-[0.9375rem] font-bold text-foreground">{tr("Yo‘nalishlar va ko‘nikmalar")}</h3>
          <div className="divide-y divide-border">
            {domains.map((domain) => (
              <div key={domain.id} className="px-5 py-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="flex items-center gap-2 font-semibold text-foreground">
                    <span className="size-2.5 rounded-full" style={{ backgroundColor: domain.color }} aria-hidden="true" />{tr(domain.name)}
                  </p>
                  <span className="text-xs font-semibold text-muted-foreground">{domain.average ? tr("O‘rtacha {average}", { average: domain.average }) : tr("Kuzatilmagan")}</span>
                </div>
                <ul className="mt-2.5 space-y-2">
                  {domain.skills.map((skill) => {
                    const current = levels.get(skill.id)
                    return (
                      <li key={skill.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                        <span className="text-[0.8125rem] text-foreground" title={tr(skill.description)}>{tr(skill.name)}</span>
                        <LevelMeter level={current?.level ?? null} />
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="overflow-hidden rounded-lg border border-border bg-card shadow-[var(--shadow-card)]" aria-labelledby="skill-history-title">
        <h3 id="skill-history-title" className="flex items-center gap-2 border-b border-border px-5 py-3.5 text-[0.9375rem] font-bold text-foreground">
          <History className="size-4 text-muted-foreground" aria-hidden="true" />{tr("Kuzatuvlar tarixi")}</h3>
        {profile.history.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted-foreground">{tr("Hali kuzatuv qayd etilmagan.")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="data-table w-full min-w-[46rem] text-[0.8125rem]">
              <thead>
                <tr><th scope="col">{tr("Sana")}</th><th scope="col">{tr("Ko‘nikma")}</th><th scope="col">{tr("Daraja")}</th><th scope="col">{tr("Manba")}</th><th scope="col">{tr("Dalil")}</th><th scope="col">{tr("Kuzatgan")}</th></tr>
              </thead>
              <tbody>
                {profile.history.map((item) => (
                  <tr key={item.id}>
                    <td className="whitespace-nowrap tabular-nums text-muted-foreground">{formatDateValue(item.assessedOn)}</td>
                    <td><span className="font-semibold text-foreground">{tr(item.skillName)}</span><span className="block text-xs text-muted-foreground">{tr(item.domainName)}</span></td>
                    <td className="whitespace-nowrap"><span className="font-bold text-primary">{item.level}</span> <span className="text-muted-foreground">{skillLevelName(item.level)}</span></td>
                    <td className="whitespace-nowrap text-muted-foreground">{ASSESSMENT_SOURCES[item.source]}</td>
                    <td className="max-w-80 text-foreground">{translateStored(item.evidence)}</td>
                    <td className="whitespace-nowrap text-muted-foreground">{item.assessorName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="skill-certificates-title">
        <h3 id="skill-certificates-title" className="section-title flex items-center gap-2"><FileBadge className="size-4 text-muted-foreground" aria-hidden="true" />{tr("Sertifikatlar")}</h3>
        {profile.certificates.length === 0
          ? <p className="rounded-lg border border-dashed border-input bg-card px-5 py-6 text-sm text-muted-foreground">{tr("Sertifikat kiritilmagan.")}</p>
          : <CertificateCards certificates={profile.certificates} showHolder={false} onViewImage={setViewing} />}
      </section>
      <CertificateImageDialog certificate={viewing} onClose={() => setViewing(null)} />
    </div>
  )
}
