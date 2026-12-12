import {
  CERTIFICATE_STATUS_LABELS,
  CERTIFICATE_VALIDITY_LABELS,
  SKILL_LEVELS,
  certificateValidity,
  skillLevelName,
  type CertificateStatus,
} from "../../../shared/skills"

import { tr } from "../../../shared/text"
export const fieldClass = "h-10 w-full min-w-0 rounded-md border border-input bg-card dark:bg-field px-3 text-sm text-foreground outline-none transition-[border-color,box-shadow] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-50"

/** Five segments, filled to the level — a scale of mastery, not a mark. */
export function LevelMeter({ level }: { level: number | null }) {
  return (
    <span className="inline-flex items-center gap-2" aria-label={level ? tr("{level}-daraja: {value}", { level: level, value: skillLevelName(level) }) : tr("Kuzatilmagan")}>
      <span className="flex gap-0.5" aria-hidden="true">
        {SKILL_LEVELS.map((item) => (
          <span key={item.level} className={`h-2 w-5 rounded-sm ${level && item.level <= level ? "bg-primary" : "bg-muted ring-1 ring-inset ring-border"}`} />
        ))}
      </span>
      <span className={`text-xs font-semibold ${level ? "text-foreground" : "text-muted-foreground"}`} aria-hidden="true">
        {level ? skillLevelName(level) : tr("Kuzatilmagan")}
      </span>
    </span>
  )
}

const statusTone: Record<CertificateStatus, string> = {
  PENDING: "border-warning/40 bg-warning-soft text-warning",
  VERIFIED: "border-success/40 bg-success-soft text-success",
  REJECTED: "border-destructive/40 bg-destructive/10 text-destructive",
  REVOKED: "border-border bg-muted text-muted-foreground line-through decoration-1",
}

export function CertificateStatusBadge({ status }: { status: CertificateStatus }) {
  return <span className={`inline-flex items-center rounded-sm border px-2 py-0.5 text-xs font-semibold ${statusTone[status]}`}>{CERTIFICATE_STATUS_LABELS[status]}</span>
}

export function ValidityBadge({ expiresOn, today }: { expiresOn: string | null; today: string }) {
  const validity = certificateValidity(expiresOn, today)
  const tone = validity === "EXPIRED" ? "text-destructive" : validity === "EXPIRING" ? "text-warning" : "text-muted-foreground"
  return <span className={`text-xs font-semibold ${tone}`}>{CERTIFICATE_VALIDITY_LABELS[validity]}</span>
}
