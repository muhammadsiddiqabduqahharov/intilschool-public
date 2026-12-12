import { useState } from "react"
import { FileBadge, Plus } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useCertificates, useSkillFramework, type Certificate } from "./api"
import { CertificateDialog } from "./certificate-dialog"
import { CertificateCards, CertificateImageDialog } from "./certificates-panel"

import { tr } from "../../../shared/text"
/**
 * A teacher's own certificates on their profile. Verified ones form the
 * profile; uploads still waiting for (or refused by) the admin are listed
 * apart, visible to the teacher only.
 */
export function MyCertificates({ userId }: { userId: string }) {
  const framework = useSkillFramework()
  const certificates = useCertificates("", "TEACHER", userId)
  const [uploading, setUploading] = useState(false)
  const [viewing, setViewing] = useState<Certificate | null>(null)
  const all = certificates.data?.certificates ?? []
  const verified = all.filter((item) => item.status === "VERIFIED")
  const inReview = all.filter((item) => item.status !== "VERIFIED")

  // The skills module may not be migrated yet on an older database; stay silent then.
  if (framework.isError || certificates.isError) return null

  return (
    <section className="mt-6 rounded-lg border border-border bg-card p-5 shadow-[var(--shadow-card)]" aria-labelledby="my-certificates-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="my-certificates-title" className="flex items-center gap-2 text-base font-bold text-foreground"><FileBadge className="size-4 text-muted-foreground" aria-hidden="true" />{tr("Sertifikatlarim")}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{tr("Admin tasdiqlagach sertifikat profilingizda ko‘rinadi.")}</p>
        </div>
        <Button onClick={() => setUploading(true)} disabled={!framework.data}><Plus aria-hidden="true" />{tr("Sertifikat yuklash")}</Button>
      </div>

      <div className="mt-4 space-y-4">
        {verified.length > 0
          ? <CertificateCards certificates={verified} showHolder={false} onViewImage={setViewing} />
          : <p className="rounded-md border border-dashed border-input px-4 py-5 text-sm text-muted-foreground">{tr("Tasdiqlangan sertifikat hali yo‘q.")}</p>}
        {inReview.length > 0 && (
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.06em] text-muted-foreground">{tr("Yuklamalarim holati (faqat sizga ko‘rinadi)")}</h3>
            <CertificateCards certificates={inReview} showHolder={false} onViewImage={setViewing} />
          </div>
        )}
      </div>

      <CertificateImageDialog certificate={viewing} onClose={() => setViewing(null)} />
      {framework.data && <CertificateDialog open={uploading} onOpenChange={setUploading} framework={framework.data} mode="self" />}
    </section>
  )
}
