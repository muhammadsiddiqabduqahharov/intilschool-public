import { useState } from "react"
import { BarChart3 } from "lucide-react"
import { Link } from "react-router-dom"

import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { ApiError } from "@/lib/api"
import { CERTIFICATE_CATEGORIES } from "../../../shared/skills"
import { useSkillOverview, type Certificate } from "./api"
import { CertificateCards, CertificateImageDialog } from "./certificates-panel"

import { tr } from "../../../shared/text"
const percent = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—")

export function SkillsOverviewPanel() {
  const overview = useSkillOverview(true)
  const [viewing, setViewing] = useState<Certificate | null>(null)

  if (overview.isLoading) return <LoadingBlock />
  if (overview.isError || !overview.data) {
    return <EmptyState icon={BarChart3} title={tr("Tahlil yuklanmadi")} description={overview.error instanceof ApiError ? overview.error.message : tr("Qayta urinib ko‘ring.")} />
  }
  const { totals, domains, classes, expiring, certificateTypes } = overview.data

  const kpis = [
    { label: tr("Kuzatuv qamrovi"), value: percent(totals.assessedStudents, totals.students), hint: tr("{assessed} / {total} o‘quvchi", { assessed: totals.assessedStudents, total: totals.students }) },
    { label: tr("Oxirgi 30 kun kuzatuvlari"), value: String(totals.assessmentsLast30Days), hint: tr("yangi yozuvlar") },
    { label: tr("Tasdiqlangan sertifikatlar"), value: String(totals.verifiedCertificates), hint: tr("{expiredCertificates} tasi muddati tugagan", { expiredCertificates: totals.expiredCertificates }) },
    { label: tr("Tekshiruvda"), value: String(totals.pendingCertificates), hint: tr("ko‘rib chiqishni kutmoqda"), to: "/skills?tab=certificates&status=PENDING" },
    { label: tr("Muddati yaqin"), value: String(totals.expiringCertificates), hint: tr("60 kun ichida tugaydi"), to: "/skills?tab=certificates&status=EXPIRING" },
  ]

  return (
    <div className="space-y-6">
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5" aria-label={tr("Asosiy ko‘rsatkichlar")}>
        {kpis.map((kpi) => {
          const body = (
            <>
              <p className="text-[0.8125rem] font-medium text-muted-foreground">{kpi.label}</p>
              <p className="mt-2 text-[1.75rem] font-bold leading-none tabular-nums text-foreground">{kpi.value}</p>
              <p className="mt-2 text-xs text-muted-foreground">{kpi.hint}</p>
            </>
          )
          return kpi.to
            ? <Link key={kpi.label} to={kpi.to} className="metric-card block p-5">{body}</Link>
            : <div key={kpi.label} className="metric-card p-5">{body}</div>
        })}
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <section className="rounded-lg border border-border bg-card p-5 shadow-[var(--shadow-card)]" aria-labelledby="domain-averages">
          <h3 id="domain-averages" className="section-title">{tr("Yo‘nalishlar bo‘yicha o‘rtacha daraja")}</h3>
          <ul className="space-y-3">
            {domains.map((domain) => (
              <li key={domain.id}>
                <div className="flex items-center justify-between gap-3 text-[0.8125rem]">
                  <span className="font-medium text-foreground">{tr(domain.name)}</span>
                  <span className="tabular-nums text-muted-foreground">{domain.average ?? "—"} <span className="text-xs">{tr("· {students} o‘quvchi", { students: domain.students })}</span></span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <div className="h-full rounded-full" style={{ width: `${((domain.average ?? 0) / 5) * 100}%`, backgroundColor: domain.color }} />
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="overflow-hidden rounded-lg border border-border bg-card shadow-[var(--shadow-card)]" aria-labelledby="class-coverage">
          <h3 id="class-coverage" className="border-b border-border px-5 py-3.5 text-[0.9375rem] font-bold text-foreground">{tr("Sinflar kesimida")}</h3>
          <div className="overflow-x-auto">
            <table className="data-table w-full min-w-[34rem] text-[0.8125rem]">
              <thead>
                <tr><th scope="col">{tr("Sinf")}</th><th scope="col">{tr("O‘quvchilar")}</th><th scope="col">{tr("Kuzatilgan")}</th><th scope="col">{tr("O‘rtacha daraja")}</th><th scope="col">{tr("Sertifikatli")}</th></tr>
              </thead>
              <tbody>
                {classes.map((item) => (
                  <tr key={item.id}>
                    <td className="font-semibold text-foreground">{tr(item.name)}</td>
                    <td className="tabular-nums">{item.students}</td>
                    <td className="tabular-nums">{percent(item.assessedStudents, item.students)}</td>
                    <td className="tabular-nums">{item.average ?? "—"}</td>
                    <td className="tabular-nums">{percent(item.certifiedStudents, item.students)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section aria-labelledby="expiring-certificates">
          <h3 id="expiring-certificates" className="section-title">{tr("Muddati tugayotgan sertifikatlar")}</h3>
          {expiring.length === 0
            ? <p className="rounded-lg border border-dashed border-input bg-card px-5 py-6 text-sm text-muted-foreground">{tr("Yaqin 60 kunda muddati tugaydigan sertifikat yo‘q.")}</p>
            : <CertificateCards certificates={expiring} showHolder onViewImage={setViewing} />}
        </section>
        <section className="overflow-hidden rounded-lg border border-border bg-card shadow-[var(--shadow-card)]" aria-labelledby="certificate-types">
          <h3 id="certificate-types" className="border-b border-border px-5 py-3.5 text-[0.9375rem] font-bold text-foreground">{tr("Eng ko‘p sertifikatlar")}</h3>
          {certificateTypes.length === 0 ? (
            <p className="px-5 py-6 text-sm text-muted-foreground">{tr("Tasdiqlangan sertifikat hali yo‘q.")}</p>
          ) : (
            <ul className="divide-y divide-border">
              {certificateTypes.map((type) => (
                <li key={tr(type.name)} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[0.8125rem]">
                  <span><span className="font-medium text-foreground">{tr(type.name)}</span><span className="block text-xs text-muted-foreground">{CERTIFICATE_CATEGORIES[type.category]}</span></span>
                  <span className="font-bold tabular-nums text-foreground">{type.count}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <CertificateImageDialog certificate={viewing} onClose={() => setViewing(null)} />
    </div>
  )
}
