import { useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Flag, ImagePlus, Pencil, Plus, Trash2, Upload, UserRound, UsersRound } from "lucide-react"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { currentLanguage } from "@/i18n/runtime"
import type { Language } from "@/i18n/types"
import { api, ApiError } from "@/lib/api"
import { prepareImageUpload } from "@/lib/image-upload"
import type { TeamMember } from "@/types"

import { tr } from "../../shared/text"

type TeamForm = {
  fullName: string
  roleTitle: string
  bio: string
  bioEn: string
  bioRu: string
  bioKaa: string
  futureGoals: string
  futureGoalsEn: string
  futureGoalsRu: string
  futureGoalsKaa: string
  photo: string
  displayOrder: number
  isVisible: boolean
}

const emptyForm: TeamForm = {
  fullName: "",
  roleTitle: "",
  bio: "",
  bioEn: "",
  bioRu: "",
  bioKaa: "",
  futureGoals: "",
  futureGoalsEn: "",
  futureGoalsRu: "",
  futureGoalsKaa: "",
  photo: "",
  displayOrder: 0,
  isVisible: true,
}

function localizedField(
  primary: string,
  en?: string,
  ru?: string,
  kaa?: string,
  lang: Language = currentLanguage(),
): string {
  if (lang === "en" && en && en.trim()) return en
  if (lang === "ru" && ru && ru.trim()) return ru
  if (lang === "kaa" && kaa && kaa.trim()) return kaa
  return primary
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toLocaleUpperCase("uz-UZ")
}

export function TeamPage() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const canManage = user?.role === "ADMIN" || user?.role === "STAFF"
  const imageInput = useRef<HTMLInputElement>(null)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editorLang, setEditorLang] = useState<"uz" | "en" | "ru" | "kaa">("uz")
  const [form, setForm] = useState<TeamForm>(emptyForm)
  const [imagePreparing, setImagePreparing] = useState(false)

  const query = useQuery({
    queryKey: ["team"],
    queryFn: () => api<{ members: TeamMember[] }>("/team"),
  })

  const save = useMutation({
    mutationFn: () => api(editingId ? `/team/${editingId}` : "/team", {
      method: editingId ? "PATCH" : "POST",
      body: JSON.stringify(form),
    }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["team"] })
      setEditorOpen(false)
      toast.success(editingId ? tr("Jamoa a’zosi yangilandi.") : tr("Jamoa a’zosi qo‘shildi."))
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Ma’lumot saqlanmadi.")),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api(`/team/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["team"] })
      toast.success(tr("Jamoa a’zosi o‘chirildi."))
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("O‘chirish amalga oshmadi.")),
  })

  function addMember() {
    setEditingId(null)
    setForm(emptyForm)
    setEditorLang("uz")
    setEditorOpen(true)
  }

  function editMember(member: TeamMember) {
    setEditingId(member.id)
    setForm({
      fullName: member.fullName,
      roleTitle: member.roleTitle,
      bio: member.bio,
      bioEn: member.bioEn ?? "",
      bioRu: member.bioRu ?? "",
      bioKaa: member.bioKaa ?? "",
      futureGoals: member.futureGoals,
      futureGoalsEn: member.futureGoalsEn ?? "",
      futureGoalsRu: member.futureGoalsRu ?? "",
      futureGoalsKaa: member.futureGoalsKaa ?? "",
      photo: member.photo,
      displayOrder: member.displayOrder,
      isVisible: member.isVisible,
    })
    setEditorLang("uz")
    setEditorOpen(true)
  }

  async function selectPhoto(file?: File) {
    if (!file) return
    setImagePreparing(true)
    try {
      const photo = await prepareImageUpload(file, { maxDimension: 1200 })
      setForm((current) => ({ ...current, photo }))
      toast.success(tr("Rasm tayyorlandi."))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tr("Rasm yuklanmadi."))
    } finally {
      setImagePreparing(false)
      if (imageInput.current) imageInput.current.value = ""
    }
  }

  function confirmRemove(member: TeamMember) {
    if (window.confirm(tr("{fullName}ni jamoa ro‘yxatidan o‘chirasizmi?", { fullName: member.fullName }))) remove.mutate(member.id)
  }

  const members = query.data?.members ?? []
  const activeLang = currentLanguage()

  return (
    <>
      <PageHeader
        title={tr("Bizning jamoa")}
        description={tr("Maktab taraqqiyoti uchun bir maqsad yo‘lida ishlayotgan jamoamiz bilan tanishing.")}
        action={canManage ? <Button onClick={addMember} className="bg-primary text-primary-foreground hover:bg-primary/90"><Plus />{tr("A’zo qo‘shish")}</Button> : undefined}
      />

      {query.isLoading ? (
        <div className="mt-6"><LoadingBlock /></div>
      ) : query.isError ? (
        <div className="mt-6"><EmptyState icon={UsersRound} title={tr("Jamoa yuklanmadi")} description={query.error instanceof ApiError ? query.error.message : tr("Server bilan bog‘lanib bo‘lmadi.")} /></div>
      ) : members.length === 0 ? (
        <div className="mt-6"><EmptyState icon={UsersRound} title={tr("Jamoa a’zolari hali kiritilmagan")} description={canManage ? tr("Birinchi jamoa a’zosini qo‘shing. Barcha qo‘shimcha maydonlar ixtiyoriy.") : tr("Jamoa tarkibi tez orada joylanadi.")} /></div>
      ) : (
        <section className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4" aria-label={tr("Jamoa a’zolari")}>
          {members.map((member) => (
            <Card key={member.id} className="group overflow-hidden rounded-lg border border-border bg-card py-0 shadow-xs transition duration-200 hover:border-primary/25 hover:shadow-md">
              <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                {member.photo ? (
                  <img src={member.photo} alt={member.fullName} loading="lazy" decoding="async" className="h-full w-full object-cover transition duration-300" />
                ) : (
                  <div className="grid h-full place-items-center">
                    <span className="grid size-24 place-items-center rounded-full bg-gov-navy text-3xl font-extrabold text-white shadow-lg ring-8 ring-white/45">
                      {initials(member.fullName) || <UserRound className="size-10" />}
                    </span>
                  </div>
                )}
                {canManage && !member.isVisible && <Badge className="absolute left-3 top-3 bg-slate-900/75 text-white backdrop-blur-sm">{tr("Yashirilgan")}</Badge>}
                {canManage && (
                  <div className="absolute right-3 top-3 flex gap-1.5 opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                    <Button size="icon-sm" variant="secondary" onClick={() => editMember(member)} aria-label={tr("{fullName}ni tahrirlash", { fullName: member.fullName })}><Pencil className="size-3.5" /></Button>
                    <Button size="icon-sm" variant="destructive" disabled={remove.isPending} onClick={() => confirmRemove(member)} aria-label={tr("{fullName}ni o‘chirish", { fullName: member.fullName })}><Trash2 className="size-3.5" /></Button>
                  </div>
                )}
              </div>
              <CardContent className="p-5">
                <h2 className="text-lg font-extrabold tracking-tight text-foreground">{member.fullName}</h2>
                {member.roleTitle && <p className="mt-1 text-xs font-bold uppercase tracking-[0.1em] text-muted-foreground">{tr(member.roleTitle)}</p>}
                {member.bio && <p className="mt-4 whitespace-pre-line text-sm leading-6 text-muted-foreground">{localizedField(member.bio, member.bioEn, member.bioRu, member.bioKaa, activeLang)}</p>}
                {member.futureGoals && (
                  <div className="mt-4 rounded-xl border border-border bg-muted/50 p-3.5">
                    <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground"><Flag className="size-3.5" />{tr("Kelajakdagi maqsadi")}</p>
                    <p className="mt-2 whitespace-pre-line text-xs leading-5 text-muted-foreground">{localizedField(member.futureGoals, member.futureGoalsEn, member.futureGoalsRu, member.futureGoalsKaa, activeLang)}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </section>
      )}

      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-h-[92svh] overflow-y-auto bg-card sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingId ? tr("Jamoa a’zosini tahrirlash") : tr("Jamoa a’zosini qo‘shish")}</DialogTitle>
            <DialogDescription>{tr("Ismdan boshqa barcha ma’lumotlarni keyin ham to‘ldirish mumkin.")}</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="team-full-name">{tr("F.I.Sh.")}{" "}<span className="text-red-500">*</span></Label>
              <Input id="team-full-name" value={form.fullName} maxLength={120} onChange={(event) => setForm({ ...form, fullName: event.target.value })} placeholder={tr("Masalan: Aziza Karimova")} autoFocus />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="team-role">{tr("Lavozim yoki jamoadagi vazifasi")}{" "}<span className="font-normal text-muted-foreground">{tr("(ixtiyoriy)")}</span></Label>
              <Input id="team-role" value={form.roleTitle} maxLength={120} onChange={(event) => setForm({ ...form, roleTitle: event.target.value })} placeholder={tr("Masalan: Loyiha rahbari")} />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>{tr("Rasm")}{" "}<span className="font-normal text-muted-foreground">{tr("(ixtiyoriy)")}</span></Label>
              <div className="flex items-center gap-4 rounded-xl border border-input bg-muted/60 p-4">
                <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-secondary text-lg font-bold text-primary">
                  {form.photo ? <img src={form.photo} alt={tr("Rasm ko‘rinishi")} className="h-full w-full object-cover" /> : initials(form.fullName) || <ImagePlus className="size-7" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-muted-foreground">{tr("JPG, PNG yoki WebP · 10 MB gacha. Rasm avtomatik siqiladi.")}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <input ref={imageInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => void selectPhoto(event.target.files?.[0])} />
                    <Button type="button" variant="outline" size="sm" disabled={imagePreparing} onClick={() => imageInput.current?.click()}><Upload />{imagePreparing ? tr("Tayyorlanmoqda…") : form.photo ? tr("Almashtirish") : tr("Rasm yuklash")}</Button>
                    {form.photo && <Button type="button" variant="ghost" size="sm" onClick={() => setForm({ ...form, photo: "" })}><Trash2 />{tr("Olib tashlash")}</Button>}
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-3 sm:col-span-2 rounded-xl border border-border bg-muted/30 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{tr("Matn tili:")}</span>
                <div className="flex flex-wrap gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={editorLang === "uz" ? "default" : "outline"}
                    className={`h-7 px-2.5 text-xs ${editorLang === "uz" ? "bg-primary text-primary-foreground" : ""}`}
                    onClick={() => setEditorLang("uz")}
                  >
                    <span className="mr-1">🇺🇿</span>
                    {tr("O‘zbekcha")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={editorLang === "en" ? "default" : "outline"}
                    className={`h-7 px-2.5 text-xs ${editorLang === "en" ? "bg-primary text-primary-foreground" : ""}`}
                    onClick={() => setEditorLang("en")}
                  >
                    <span className="mr-1">🇬🇧</span>
                    {tr("English")}
                    {Boolean(form.bioEn || form.futureGoalsEn) && <span className="ml-1 text-[10px] text-emerald-500">●</span>}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={editorLang === "ru" ? "default" : "outline"}
                    className={`h-7 px-2.5 text-xs ${editorLang === "ru" ? "bg-primary text-primary-foreground" : ""}`}
                    onClick={() => setEditorLang("ru")}
                  >
                    <span className="mr-1">🇷🇺</span>
                    {tr("Русский")}
                    {Boolean(form.bioRu || form.futureGoalsRu) && <span className="ml-1 text-[10px] text-emerald-500">●</span>}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={editorLang === "kaa" ? "default" : "outline"}
                    className={`h-7 px-2.5 text-xs ${editorLang === "kaa" ? "bg-primary text-primary-foreground" : ""}`}
                    onClick={() => setEditorLang("kaa")}
                  >
                    <span className="mr-1">🇺🇿</span>
                    {tr("Qaraqalpaqsha")}
                    {Boolean(form.bioKaa || form.futureGoalsKaa) && <span className="ml-1 text-[10px] text-emerald-500">●</span>}
                  </Button>
                </div>
              </div>

              {editorLang === "uz" && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="team-bio">{tr("Bio")}{" "}<span className="font-normal text-muted-foreground">{tr("(O‘zbekcha - asosiy)")}</span></Label>
                    <Textarea id="team-bio" className="min-h-28" value={form.bio} maxLength={3000} onChange={(event) => setForm({ ...form, bio: event.target.value })} placeholder={tr("Tajriba, qiziqishlar va jamoaga qo‘shgan hissasi…")} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="team-goals">{tr("Kelajakdagi maqsadlar")}{" "}<span className="font-normal text-muted-foreground">{tr("(O‘zbekcha - asosiy)")}</span></Label>
                    <Textarea id="team-goals" className="min-h-24" value={form.futureGoals} maxLength={3000} onChange={(event) => setForm({ ...form, futureGoals: event.target.value })} placeholder={tr("Kelajakdagi rejalari va maqsadlari…")} />
                  </div>
                </>
              )}

              {editorLang === "en" && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="team-bio-en">{tr("Bio (English)")}{" "}<span className="font-normal text-muted-foreground">{tr("(ixtiyoriy)")}</span></Label>
                    <Textarea id="team-bio-en" className="min-h-28" value={form.bioEn} maxLength={3000} onChange={(event) => setForm({ ...form, bioEn: event.target.value })} placeholder={tr("Experience, interests and contribution to the team…")} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="team-goals-en">{tr("Kelajakdagi maqsadlar (English)")}{" "}<span className="font-normal text-muted-foreground">{tr("(ixtiyoriy)")}</span></Label>
                    <Textarea id="team-goals-en" className="min-h-24" value={form.futureGoalsEn} maxLength={3000} onChange={(event) => setForm({ ...form, futureGoalsEn: event.target.value })} placeholder={tr("Future plans and aspirations…")} />
                  </div>
                </>
              )}

              {editorLang === "ru" && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="team-bio-ru">{tr("Bio (Русский)")}{" "}<span className="font-normal text-muted-foreground">{tr("(ixtiyoriy)")}</span></Label>
                    <Textarea id="team-bio-ru" className="min-h-28" value={form.bioRu} maxLength={3000} onChange={(event) => setForm({ ...form, bioRu: event.target.value })} placeholder={tr("Опыт, интересы и вклад в развитие команды…")} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="team-goals-ru">{tr("Kelajakdagi maqsadlar (Русский)")}{" "}<span className="font-normal text-muted-foreground">{tr("(ixtiyoriy)")}</span></Label>
                    <Textarea id="team-goals-ru" className="min-h-24" value={form.futureGoalsRu} maxLength={3000} onChange={(event) => setForm({ ...form, futureGoalsRu: event.target.value })} placeholder={tr("Планы и цели на будущее…")} />
                  </div>
                </>
              )}

              {editorLang === "kaa" && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="team-bio-kaa">{tr("Bio (Qaraqalpaqsha)")}{" "}<span className="font-normal text-muted-foreground">{tr("(ixtiyoriy)")}</span></Label>
                    <Textarea id="team-bio-kaa" className="min-h-28" value={form.bioKaa} maxLength={3000} onChange={(event) => setForm({ ...form, bioKaa: event.target.value })} placeholder={tr("Тәжирийбе, қызығыўшылықlar ҳәм командаға қосқан үлеси…")} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="team-goals-kaa">{tr("Kelajakdagi maqsadlar (Qaraqalpaqsha)")}{" "}<span className="font-normal text-muted-foreground">{tr("(ixtiyoriy)")}</span></Label>
                    <Textarea id="team-goals-kaa" className="min-h-24" value={form.futureGoalsKaa} maxLength={3000} onChange={(event) => setForm({ ...form, futureGoalsKaa: event.target.value })} placeholder={tr("Келешектеги режелери ҳәм мақсетлери…")} />
                  </div>
                </>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="team-order">{tr("Ko‘rinish tartibi")}{" "}<span className="font-normal text-muted-foreground">{tr("(ixtiyoriy)")}</span></Label>
              <Input id="team-order" type="number" min={0} max={10000} value={form.displayOrder} onChange={(event) => setForm({ ...form, displayOrder: Number(event.target.value) || 0 })} />
            </div>
            <label className="flex items-center justify-between gap-3 rounded-xl border border-input bg-muted/60 px-4 py-3 text-sm font-semibold">
              <span><span className="block">{tr("Saytda ko‘rsatish")}</span><span className="mt-0.5 block text-[11px] font-normal text-muted-foreground">{tr("O‘chirib turish mumkin")}</span></span>
              <Switch checked={form.isVisible} onCheckedChange={(isVisible) => setForm({ ...form, isVisible })} />
            </label>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditorOpen(false)}>{tr("Bekor qilish")}</Button>
            <Button className="bg-primary text-primary-foreground hover:bg-primary/90" disabled={save.isPending || imagePreparing || form.fullName.trim().length < 2} onClick={() => save.mutate()}>
              {save.isPending ? tr("Saqlanmoqda…") : tr("Saqlash")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
