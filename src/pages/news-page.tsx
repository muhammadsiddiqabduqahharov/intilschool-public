import { useEffect, useRef, useState } from "react"
import { BellRing, CalendarDays, Eye, Newspaper, Pencil, Pin, Plus, Sparkles, Trash2, Upload } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useTranslation } from "@/i18n/language-context"
import { api, ApiError } from "@/lib/api"
import { formatDateValue } from "@/lib/format"
import { prepareImageUpload } from "@/lib/image-upload"
import type { NewsPost } from "@/types"

import { tr } from "../../shared/text"
const defaultNewsImage = "data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1200' height='675' viewBox='0 0 1200 675'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0%25' y1='0%25' x2='100%25' y2='100%25'%3E%3Cstop offset='0%25' stop-color='%231e2a4a'/%3E%3Cstop offset='50%25' stop-color='%23303e6d'/%3E%3Cstop offset='100%25' stop-color='%231e2a4a'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='1200' height='675' fill='url(%23g)'/%3E%3Ctext x='80' y='360' fill='%23ffffff' font-family='sans-serif' font-size='56' font-weight='700'%3EINTILSCHOOL%3C/text%3E%3Ctext x='80' y='420' fill='%23cbd5e1' font-family='sans-serif' font-size='26'%3EMaktab yangiliklari va muhim eʼlonlar%3C/text%3E%3C/svg%3E"

type NewsForm = { title: string; excerpt: string; content: string; category: NewsPost["category"]; audience: NewsPost["audience"]; status: NewsPost["status"]; isPinned: boolean; isPublic: boolean; coverImageUrl: string; publishedAt: string }
const emptyForm: NewsForm = { title: "", excerpt: "", content: "", category: "NEWS", audience: "ALL", status: "PUBLISHED", isPinned: false, isPublic: false, coverImageUrl: "", publishedAt: "" }
const categoryLabels: Record<NewsPost["category"], string> = { NEWS: tr("Yangilik"), ANNOUNCEMENT: tr("E’lon"), EVENT: tr("Tadbir"), ACHIEVEMENT: tr("Yutuq") }
const audienceLabels: Record<NewsPost["audience"], string> = { ALL: tr("Barcha uchun"), STUDENTS: tr("O‘quvchilar uchun"), TEACHERS: tr("O‘qituvchilar uchun"), STAFF: tr("Ma’muriyat uchun") }
const statusLabels = { DRAFT: tr("Qoralama"), PUBLISHED: tr("E’lon qilingan"), ARCHIVED: tr("Arxivlangan") }

export function NewsPage() {
  const { user } = useAuth()
  const { t, language } = useTranslation()
  const queryClient = useQueryClient()
  const canManage = user?.role === "ADMIN" || user?.role === "STAFF" || user?.role === "COORDINATOR"
  const [editorOpen, setEditorOpen] = useState(false)
  const [selected, setSelected] = useState<NewsPost | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deletingItem, setDeletingItem] = useState<NewsPost | null>(null)
  const [form, setForm] = useState<NewsForm>(emptyForm)
  const [imagePreparing, setImagePreparing] = useState(false)
  const imageInputRef = useRef<HTMLInputElement>(null)

  const query = useQuery({ queryKey: ["news"], queryFn: () => api<{ posts: NewsPost[] }>("/news") })

  const save = useMutation({
    mutationFn: () => api(editingId ? `/news/${editingId}` : "/news", { method: editingId ? "PATCH" : "POST", body: JSON.stringify({ ...form, publishedAt: form.status === "PUBLISHED" ? (form.publishedAt ? new Date(form.publishedAt).toISOString() : new Date().toISOString()) : null }) }),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["news"] }); setEditorOpen(false); toast.success(t.common.saved) },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : t.common.errorOccurred),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api(`/news/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["news"] })
      setDeletingItem(null)
      setEditorOpen(false)
      setSelected(null)
      toast.success(tr("Yangilik o‘chirildi."))
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Yangilik o‘chirilmadi.")),
  })

  function add() { setEditingId(null); setForm(emptyForm); setEditorOpen(true) }
  function edit(item: NewsPost) { setEditingId(item.id); setForm({ title: item.title, excerpt: item.excerpt ?? "", content: item.content, category: item.category, audience: item.audience, status: item.status, isPinned: item.isPinned, isPublic: Boolean(item.isPublic), coverImageUrl: item.coverImageUrl ?? "", publishedAt: item.publishedAt ? new Date(item.publishedAt).toISOString().slice(0, 16) : "" }); setEditorOpen(true) }

  const posts = query.data?.posts ?? []
  const featured = posts.find((item) => item.isPinned) ?? posts[0]
  const remaining = posts.filter((item) => item.id !== featured?.id)
  const valid = form.title.trim().length >= 3 && form.content.trim().length >= 10

  async function selectCoverImage(file?: File) {
    if (!file) return
    setImagePreparing(true)
    try {
      const coverImageUrl = await prepareImageUpload(file, { maxDimension: 1600 })
      setForm((current) => ({ ...current, coverImageUrl }))
      toast.success(tr("Rasm tayyorlandi."))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tr("Rasm yuklanmadi."))
    } finally {
      setImagePreparing(false)
      if (imageInputRef.current) imageInputRef.current.value = ""
    }
  }

  return (
    <>
      <PageHeader
        title={tr("Yangiliklar va e’lonlar")}
        description={tr("Maktab yangiliklari, muhim e’lonlar, tadbirlar va o‘quvchilar yutuqlari bir joyda.")}
        action={canManage ? <Button onClick={add} className="bg-primary hover:bg-primary/90 text-primary-foreground"><Plus />{tr("Yangilik yaratish")}</Button> : undefined}
      />
      {query.isLoading ? (
        <div className="mt-6"><LoadingBlock /></div>
      ) : query.isError ? (
        <div className="mt-6"><EmptyState icon={Newspaper} title={tr("Yangiliklar yuklanmadi")} description={query.error instanceof ApiError ? query.error.message : tr("Server bilan bog‘lanib bo‘lmadi.")} /></div>
      ) : posts.length === 0 ? (
        <div className="mt-6"><EmptyState icon={Newspaper} title={tr("Yangiliklar hali yo‘q")} description={canManage ? tr("Birinchi yangilik yoki e’lonni yarating.") : tr("Yangi xabarlar shu yerda paydo bo‘ladi.")} /></div>
      ) : (
        <>
          {featured && (
            <section className="mt-6 overflow-hidden rounded-lg border border-primary/30 bg-gov-navy text-white shadow-md">
              <div className="grid lg:has-[img]:grid-cols-[1.2fr_.8fr]">
                <div className="flex flex-col justify-end p-7 sm:p-10">
                  <div className="flex flex-wrap gap-2">
                    <CategoryBadge category={featured.category} />
                    {featured.isPinned && <Badge className="border-white/15 bg-white/10 text-white"><Pin />{tr("Muhim")}</Badge>}
                    {canManage && <StatusBadge status={featured.status} />}
                  </div>
                  <h2 className="mt-5 max-w-3xl text-3xl font-bold tracking-tight sm:text-4xl text-white">{featured.title}</h2>
                  <p className="mt-4 max-w-2xl text-sm leading-6 text-white/80">{featured.excerpt || featured.content.slice(0, 240)}</p>
                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    <Button variant="secondary" onClick={() => setSelected(featured)}><Eye className="size-4 mr-1.5" />{tr("Batafsil o‘qish")}</Button>
                    {canManage && (
                      <div className="flex items-center gap-2">
                        <Button variant="outline" className="border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={() => edit(featured)}>
                          <Pencil className="size-4 mr-1.5" />{tr("Tahrirlash")}</Button>
                        <Button variant="outline" className="border-red-400/40 bg-red-500/20 text-red-100 hover:bg-red-500/30 hover:text-white" onClick={() => setDeletingItem(featured)}>
                          <Trash2 className="size-4 mr-1.5" />{tr("O‘chirish")}</Button>
                      </div>
                    )}
                    <NewsMeta item={featured} language={language} dark />
                  </div>
                </div>
                <NewsCover item={featured} featured />
              </div>
            </section>
          )}
          {remaining.length > 0 && (
            <section className="mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {remaining.map((item) => (
                <Card key={item.id} className="group overflow-hidden rounded-lg border border-border bg-card shadow-xs hover:border-primary/40 transition">
                  <NewsCover item={item} />
                  <CardContent className="p-5">
                    <div className="flex items-center justify-between gap-3">
                      <CategoryBadge category={item.category} />
                      {canManage && <StatusBadge status={item.status} />}
                    </div>
                    <h2 className="mt-4 line-clamp-2 text-base font-bold text-foreground">{item.title}</h2>
                    <p className="mt-2 line-clamp-3 text-xs leading-5 text-muted-foreground">{item.excerpt || item.content}</p>
                    <div className="mt-5 flex items-center justify-between gap-3 pt-3 border-t border-border/70">
                      <NewsMeta item={item} language={language} />
                      <div className="flex items-center gap-1">
                        {canManage && (
                          <>
                            <Button variant="ghost" size="icon-sm" onClick={() => edit(item)} aria-label={tr("Tahrirlash")}><Pencil className="size-4" /></Button>
                            <Button variant="ghost" size="icon-sm" onClick={() => setDeletingItem(item)} aria-label={tr("O‘chirish")} className="hover:bg-red-500/10 text-red-600 dark:text-red-300"><Trash2 className="size-4" /></Button>
                          </>
                        )}
                        <Button variant="outline" size="sm" onClick={() => setSelected(item)} className="text-xs font-semibold text-primary">{tr("O‘qish")}</Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </section>
          )}
        </>
      )}

      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-3xl bg-card">
          <DialogHeader>
            <DialogTitle className="text-primary">{editingId ? tr("Yangilikni tahrirlash") : tr("Yangi yangilik yaratish")}</DialogTitle>
            <DialogDescription>{tr("Sarlavha, mazmun, auditoriya va e’lon holatini boshqaring.")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr("Sarlavha")} wide><Input value={form.title} maxLength={180} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder={tr("Masalan: Yangi o‘quv yili boshlandi")} className="bg-muted border-input" /></Field>
            <Field label={tr("Qisqa mazmun")} wide><Textarea value={form.excerpt} maxLength={400} onChange={(event) => setForm({ ...form, excerpt: event.target.value })} placeholder={tr("Kartada ko‘rinadigan 2–3 jumla")} className="bg-muted border-input" /></Field>
            <Field label={tr("To‘liq matn")} wide><Textarea className="min-h-52 bg-muted border-input" value={form.content} maxLength={20000} onChange={(event) => setForm({ ...form, content: event.target.value })} placeholder={tr("Yangilik yoki e’lonning to‘liq matni…")} /></Field>
            <SelectField label={tr("Kategoriya")} value={form.category} onChange={(category) => setForm({ ...form, category: category as NewsPost["category"] })} items={Object.entries(categoryLabels)} />
            <SelectField label={tr("Kimlar ko‘radi")} value={form.audience} onChange={(audience) => setForm({ ...form, audience: audience as NewsPost["audience"] })} items={Object.entries(audienceLabels)} />
            <SelectField label={tr("Holat")} value={form.status} onChange={(status) => setForm({ ...form, status: status as NewsPost["status"] })} items={Object.entries(statusLabels)} />
            <Field label={tr("E’lon vaqti")}><Input type="datetime-local" value={form.publishedAt} disabled={form.status !== "PUBLISHED"} onChange={(event) => setForm({ ...form, publishedAt: event.target.value })} className="bg-muted border-input" /></Field>
            <Field label={tr("Muqova rasmi")} wide>
              <div className="overflow-hidden rounded-xl border border-border bg-muted/60">
                <img src={form.coverImageUrl || defaultNewsImage} alt={tr("Yangilik muqovasi")} className="aspect-[16/7] w-full object-cover" />
                <div className="flex flex-col gap-3 border-t border-border p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-semibold text-foreground">{form.coverImageUrl ? tr("Tanlangan rasm") : tr("Standart INTILSCHOOL rasmi")}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{tr("JPG, PNG yoki WebP · 10 MB gacha.")}</p>
                  </div>
                  <div className="flex gap-2">
                    <input ref={imageInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => void selectCoverImage(event.target.files?.[0])} />
                    <Button type="button" variant="outline" onClick={() => imageInputRef.current?.click()} disabled={imagePreparing} className="text-xs">
                      <Upload className="size-4 mr-1.5" />{imagePreparing ? tr("Tayyorlanmoqda…") : form.coverImageUrl ? tr("Almashtirish") : tr("Rasm yuklash")}
                    </Button>
                    {form.coverImageUrl && (
                      <Button type="button" variant="ghost" onClick={() => setForm({ ...form, coverImageUrl: "" })} aria-label={tr("Rasmni olib tashlash")}>
                        <Trash2 className="size-4 text-red-500" />
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </Field>
            <div className="sm:col-span-2">
              <label className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-input bg-muted p-3 text-sm">
                <span>{tr("Mehmonlarga ko‘rsatish")}<small className="block text-muted-foreground">{tr("Faqat e’lon qilingan va barcha uchun yangiliklar ochiq sahifaga chiqadi.")}</small></span>
                <Switch checked={form.isPublic && form.audience === 'ALL'} disabled={form.audience !== 'ALL'} onCheckedChange={isPublic=>setForm({...form,isPublic})} />
              </label>
              <label className="flex items-center justify-between rounded-xl border border-input bg-muted p-3 text-xs font-semibold text-foreground">
                <span>
                  <strong className="block text-foreground">{tr("Muhim yangilik")}</strong>
                  <span className="mt-0.5 block text-muted-foreground font-normal">{tr("Yuqoridagi katta blokda birinchi ko‘rsatiladi.")}</span>
                </span>
                <Switch checked={form.isPinned} onCheckedChange={(isPinned) => setForm({ ...form, isPinned })} />
              </label>
            </div>
          </div>
          <DialogFooter className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2">
            {editingId ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  const target = posts.find((p) => p.id === editingId)
                  if (target) setDeletingItem(target)
                }}
                className="text-red-600 dark:text-red-300 hover:bg-red-500/10 hover:text-red-700 justify-start sm:justify-center"
              >
                <Trash2 className="size-4 mr-1.5" />{tr("Yangilikni o‘chirish")}</Button>
            ) : (
              <div />
            )}
            <div className="flex items-center justify-end gap-2">
              <Button variant="outline" onClick={() => setEditorOpen(false)}>{tr("Bekor qilish")}</Button>
              <Button disabled={save.isPending || imagePreparing || !valid} onClick={() => save.mutate()} className="bg-primary hover:bg-primary/90 text-primary-foreground">
                {save.isPending ? tr("Saqlanmoqda…") : form.status === "PUBLISHED" ? tr("Saqlash va e’lon qilish") : tr("Qoralamani saqlash")}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(selected)} onOpenChange={(open) => !open && setSelected(null)}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-3xl bg-card">
          {selected && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap gap-2">
                  <CategoryBadge category={selected.category} />
                  {selected.isPinned && <Badge variant="outline"><Pin />{tr("Muhim")}</Badge>}
                </div>
                <DialogTitle className="pt-3 text-2xl font-bold leading-tight text-foreground">{selected.title}</DialogTitle>
                <DialogDescription className="text-xs">{audienceLabels[selected.audience]} · {selected.authorName}</DialogDescription>
              </DialogHeader>
              <div className="overflow-hidden rounded-xl"><NewsCover item={selected} /></div>
              <div className="whitespace-pre-wrap text-sm leading-7 text-foreground">{selected.content}</div>
              <DialogFooter className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-border/70 pt-3">
                <NewsMeta item={selected} language={language} />
                <div className="flex items-center gap-2">
                  {canManage && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => { const item = selected; setSelected(null); edit(item) }}>
                        <Pencil className="size-3.5 mr-1" />{tr("Tahrirlash")}</Button>
                      <Button variant="outline" size="sm" className="border-red-500/25 text-red-600 dark:text-red-300 hover:bg-red-500/10 hover:text-red-700" onClick={() => setDeletingItem(selected)}>
                        <Trash2 className="size-3.5 mr-1" />{tr("O‘chirish")}</Button>
                    </>
                  )}
                  <Button variant="outline" size="sm" onClick={() => setSelected(null)}>{tr("Yopish")}</Button>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* 🗑️ News Delete Confirmation Dialog */}
      <Dialog open={Boolean(deletingItem)} onOpenChange={(isOpen) => !isOpen && setDeletingItem(null)}>
        <DialogContent className="sm:max-w-md bg-card">
          <DialogHeader>
            <DialogTitle className="text-red-600 dark:text-red-300 flex items-center gap-2">
              <Trash2 className="size-5" />{tr("Yangilikni o‘chirish")}</DialogTitle>
            <DialogDescription className="pt-2 text-muted-foreground">{tr("Haqiqatan ham")}{" "}<strong className="text-foreground">«{deletingItem?.title}»</strong>{" "}{tr("yangiligini o‘chirmoqchimisiz? Ushbu amalni ortga qaytarib bo‘lmaydi.")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0 mt-4">
            <Button variant="outline" onClick={() => setDeletingItem(null)} disabled={remove.isPending}>{tr("Bekor qilish")}</Button>
            <Button
              variant="destructive"
              className="bg-red-600 hover:bg-red-700 text-white"
              disabled={remove.isPending}
              onClick={() => deletingItem && remove.mutate(deletingItem.id)}
            >
              {remove.isPending ? tr("O‘chirilmoqda…") : tr("Ha, o‘chirilsin")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function Field({ label, wide = false, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return <div className={`space-y-1.5 ${wide ? "sm:col-span-2" : ""}`}><Label className="text-xs">{label}</Label>{children}</div>
}

function SelectField({ label, value, onChange, items }: { label: string; value: string; onChange: (value: string) => void; items: string[][] }) {
  return (
    <Field label={label}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full bg-muted border-input"><SelectValue /></SelectTrigger>
        <SelectContent className="bg-card">{items.map(([id, text]) => <SelectItem key={id} value={id}>{text}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
  )
}

function CategoryBadge({ category }: { category: NewsPost["category"] }) {
  const Icon = category === "ANNOUNCEMENT" ? BellRing : category === "EVENT" ? CalendarDays : category === "ACHIEVEMENT" ? Sparkles : Newspaper
  return (
    <Badge variant="secondary" className="bg-secondary text-primary font-semibold border-none">
      <Icon />{categoryLabels[category]}
    </Badge>
  )
}

function StatusBadge({ status }: { status: NewsPost["status"] }) {
  return <Badge variant={status === "PUBLISHED" ? "secondary" : status === "ARCHIVED" ? "destructive" : "outline"}>{statusLabels[status]}</Badge>
}

function NewsMeta({ item, language, dark = false }: { item: NewsPost; language: "uz" | "ru" | "en" | "kaa"; dark?: boolean }) {
  const date = item.publishedAt ?? item.createdAt
  return (
    <span className={`flex items-center gap-1 text-xs ${dark ? "text-slate-300" : "text-muted-foreground"}`}>
      <CalendarDays className="size-3.5" />
      {formatDateValue(date, language)}
    </span>
  )
}

function NewsCover({ item, featured = false }: { item: NewsPost; featured?: boolean }) {
  const [imageFailed, setImageFailed] = useState(false)

  useEffect(() => setImageFailed(false), [item.coverImageUrl])

  if (!item.coverImageUrl || imageFailed) return null
  return (
    <div className={`relative overflow-hidden bg-slate-900 ${featured ? "min-h-64 lg:min-h-full" : "h-48"}`}>
      <img
        src={item.coverImageUrl}
        alt=""
        className="absolute inset-0 size-full object-cover transition duration-500"
        onError={() => setImageFailed(true)}
      />
      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/40 to-transparent" />
    </div>
  )
}

