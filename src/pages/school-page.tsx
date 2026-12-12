import { SchoolsManagement } from "@/components/schools-management"
import { PublicSiteEditor } from '@/features/admin/public-site-editor'
import { VacationsManager } from '@/features/vacations/vacations-manager'
import { useEffect, useState } from "react"
import { Building2, Save } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { api, ApiError } from "@/lib/api"

import { normalizeLoginPrefix } from "../../shared/school-codes"
import { tr } from "../../shared/text"
type SchoolData = { id: string; name: string; shortName: string; loginPrefix?: string; region?: string; address: string; phone: string; email: string; academicYear: string; directorName: string; saturdayLessonsEnabled: boolean; updatedAt: string }

export function SchoolPage() {
  const { user } = useAuth()
  const isAdmin = user?.role === "ADMIN"
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ["school"], queryFn: () => api<{ school: SchoolData }>("/school") })
  const [form, setForm] = useState<SchoolData | null>(null)

  useEffect(() => { if (query.data?.school) setForm(query.data.school) }, [query.data])

  const save = useMutation({
    mutationFn: () => api("/school", { method: "PATCH", body: JSON.stringify(form) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["school"] })
      void queryClient.invalidateQueries({ queryKey: ["managed-schools"] })
      void queryClient.invalidateQueries({ queryKey: ["school-directory"] })
      void queryClient.invalidateQueries({ queryKey: ["references"] })
      void queryClient.invalidateQueries({ queryKey: ["timetable"] })
      toast.success(tr("Maktab ma’lumotlari saqlandi."))
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Ma’lumotlar saqlanmadi.")),
  })

  if (query.isError) return <EmptyState icon={Building2} title={tr("Maktab ma’lumotlari yuklanmadi")} description={query.error instanceof ApiError ? query.error.message : tr("Qayta urinib ko‘ring.")} />
  if (query.isLoading || !form) return <LoadingBlock />

  return (
    <>
      <PageHeader
        title={tr("Maktab ma’lumotlari")}
        description={tr("Ta’lim muassasasi rekvizitlari va aloqa ma’lumotlari.")}
        action={isAdmin ? (
          <Button onClick={() => save.mutate()} disabled={save.isPending || form.name.trim().length < 3 || form.shortName.trim().length < 2 || form.academicYear.trim().length < 4} className="bg-primary hover:bg-primary/90 text-primary-foreground">
            <Save />{save.isPending ? tr("Saqlanmoqda…") : tr("Saqlash")}
          </Button>
        ) : undefined}
      />

      <SchoolsManagement />
      {isAdmin && <VacationsManager />}
      {isAdmin && <PublicSiteEditor />}
      <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_340px]">
        <Card className="rounded-lg border border-border bg-card shadow-xs">
          <CardHeader className="border-b border-border/70 py-4">
            <CardTitle className="text-base font-bold text-primary">{tr("Asosiy ma’lumotlar")}</CardTitle>
            <CardDescription className="text-xs">{tr("Rasmiy rekvizitlar va aloqa kontaktlari.")}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2 pt-6">
            <Field label={tr("Maktabning to‘liq nomi")} value={form.name} onChange={(name) => setForm({ ...form, name })} readOnly={!isAdmin} wide />
            <Field label={tr("Qisqa nomi")} value={form.shortName} onChange={(shortName) => setForm({ ...form, shortName })} readOnly={!isAdmin} />
            <Field label={tr("Login prefiksi")} value={form.loginPrefix ?? ""} onChange={(value) => setForm({ ...form, loginPrefix: normalizeLoginPrefix(value) })} readOnly={!isAdmin} />
            <Field label={tr("Viloyat / hudud")} value={form.region ?? ""} onChange={(region) => setForm({ ...form, region })} readOnly={!isAdmin} />
            <Field label={tr("O‘quv yili")} value={form.academicYear} onChange={(academicYear) => setForm({ ...form, academicYear })} readOnly={!isAdmin} />
            <Field label={tr("Direktor F.I.Sh.")} value={form.directorName} onChange={(directorName) => setForm({ ...form, directorName })} readOnly={!isAdmin} />
            <Field label={tr("Telefon")} value={form.phone} onChange={(phone) => setForm({ ...form, phone })} readOnly={!isAdmin} />
            <Field label={tr("Email")} type="email" value={form.email} onChange={(email) => setForm({ ...form, email })} readOnly={!isAdmin} />
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">{tr("Manzil")}</Label>
              <Textarea value={form.address} readOnly={!isAdmin} onChange={(event) => setForm({ ...form, address: event.target.value })} className="bg-muted border-input" />
            </div>
            <label className="flex items-center justify-between gap-4 rounded-xl border border-input bg-muted p-4 sm:col-span-2">
              <span>
                <span className="block text-xs font-bold text-foreground">{tr("Shanba kuni dars")}</span>
                <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{tr("Yoqilsa dars jadvaliga shanba kuni ham dars qo‘shish mumkin.")}</span>
              </span>
              <Switch checked={form.saturdayLessonsEnabled} disabled={!isAdmin} onCheckedChange={(saturdayLessonsEnabled) => setForm({ ...form, saturdayLessonsEnabled })} />
            </label>
          </CardContent>
        </Card>

        <div className="rounded-lg border border-primary/30 bg-gov-navy p-6 text-white shadow-sm flex flex-col justify-between">
          <div>
            <span className="grid size-12 place-items-center rounded-lg bg-white/10 text-white">
              <Building2 className="size-6" />
            </span>
            <h2 className="mt-5 text-xl font-bold text-white">{form.shortName}</h2>
            {form.region && <p className="mt-1 text-xs font-medium text-white/90">{form.region}</p>}
            <p className="mt-1 text-xs text-white/80">{tr("{academicYear} o‘quv yili", { academicYear: form.academicYear })}</p>
            <div className="mt-6 space-y-3 border-t border-white/15 pt-5 text-xs text-white/80">
              <p><strong className="text-white">{tr("Direktor:")}</strong> {form.directorName || "—"}</p>
              <p><strong className="text-white">{tr("Telefon:")}</strong> {form.phone || "—"}</p>
              <p><strong className="text-white">{tr("Email:")}</strong> {form.email || "—"}</p>
              <p><strong className="text-white">{tr("Manzil:")}</strong> {form.address || "—"}</p>
            </div>
          </div>
          <p className="mt-6 text-[11px] font-medium text-white/70 uppercase tracking-wider">{tr("TA’LIM MUASSASASI")}</p>
        </div>
      </div>
    </>
  )
}

function Field({ label, value, onChange, type = "text", wide = false, readOnly = false }: { label: string; value: string; onChange: (value: string) => void; type?: string; wide?: boolean; readOnly?: boolean }) {
  return (
    <div className={`space-y-1.5 ${wide ? "sm:col-span-2" : ""}`}>
      <Label className="text-xs">{label}</Label>
      <Input type={type} value={value} readOnly={readOnly} onChange={(event) => onChange(event.target.value)} className="bg-muted border-input" />
    </div>
  )
}
