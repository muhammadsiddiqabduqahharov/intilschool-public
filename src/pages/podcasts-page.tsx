import { useState, useRef } from "react"
import { Calendar, Clock3, ExternalLink, Eye, Film, Mic2, Pencil, Play, Plus, Radio, Sparkles, Trash2, Upload, UserCheck, Video } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useTranslation } from "@/i18n/language-context"
import { api, ApiError } from "@/lib/api"
import { formatMonthKey } from "@/lib/format"
import { prepareImageUpload } from "@/lib/image-upload"
import type { Podcast } from "@/types"

import { tr } from "../../shared/text"
import { schoolDate } from "../../shared/school-date"
type PodcastForm = {
  monthKey: string
  title: string
  summary: string
  guestName: string
  durationMinutes: string
  status: Podcast["status"]
  publishedUrl: string
  coverImage: string
  recordedAt: string
}

// A function, so a tab left open across midnight still starts on the current school month.
const emptyForm = (): PodcastForm => ({
  monthKey: schoolDate().slice(0, 7),
  title: "",
  summary: "",
  guestName: "",
  durationMinutes: "",
  status: "PUBLISHED",
  publishedUrl: "",
  coverImage: "",
  recordedAt: "",
})

const statusLabels: Record<Podcast["status"], string> = {
  PLANNED: tr("Rejada"),
  RECORDED: tr("Yozib olingan"),
  PUBLISHED: tr("E’lon qilingan"),
}

function getYoutubeEmbedUrl(url: string | null | undefined): string | null {
  if (!url) return null
  const trimmed = url.trim()
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/
  const match = trimmed.match(regExp)
  const videoId = match && match[2].length === 11 ? match[2] : null
  return videoId ? `https://www.youtube-nocookie.com/embed/${videoId}` : null
}

function getYoutubeThumbnail(url: string | null | undefined): string | null {
  if (!url) return null
  const trimmed = url.trim()
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/
  const match = trimmed.match(regExp)
  const videoId = match && match[2].length === 11 ? match[2] : null
  return videoId ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg` : null
}

export function PodcastsPage() {
  const { user } = useAuth()
  const { language } = useTranslation()
  const queryClient = useQueryClient()
  const canManage = user?.role === "ADMIN" || user?.role === "STAFF"
  const fileInputRef = useRef<HTMLInputElement>(null)
  
  const [open, setOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deletingItem, setDeletingItem] = useState<Podcast | null>(null)
  const [form, setForm] = useState<PodcastForm>(emptyForm)
  const [previewItem, setPreviewItem] = useState<Podcast | null>(null)
  const [showLivePreviewInDialog, setShowLivePreviewInDialog] = useState(true)
  const [statusFilter, setStatusFilter] = useState<"PUBLISHED" | "DRAFT" | "ALL">("PUBLISHED")
  const [imagePreparing, setImagePreparing] = useState(false)

  async function selectCoverImage(file?: File) {
    if (!file) return
    setImagePreparing(true)
    try {
      const coverImage = await prepareImageUpload(file, { maxDimension: 1200 })
      setForm((current) => ({ ...current, coverImage }))
      toast.success(tr("Rasm yuklandi."))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tr("Rasm yuklanmadi."))
    } finally {
      setImagePreparing(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  const query = useQuery({ queryKey: ["podcasts"], queryFn: () => api<{ podcasts: Podcast[] }>("/podcasts") })

  const save = useMutation({
    mutationFn: () => {
      let validDate: string | null = null
      if (form.recordedAt) {
        const d = new Date(form.recordedAt)
        if (!isNaN(d.getTime())) validDate = d.toISOString()
      }
      return api(editingId ? `/podcasts/${editingId}` : "/podcasts", {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify({
          ...form,
          title: form.title.trim(),
          guestName: form.guestName.trim(),
          summary: form.summary.trim(),
          publishedUrl: form.publishedUrl.trim(),
          coverImage: form.coverImage.trim(),
          durationMinutes: form.durationMinutes ? Number(form.durationMinutes) : null,
          recordedAt: validDate,
        }),
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["podcasts"] })
      setOpen(false)
      toast.success(tr("Podcast muvaffaqiyatli saqlandi."))
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Podcast saqlanmadi.")),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api(`/podcasts/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["podcasts"] })
      setDeletingItem(null)
      setOpen(false)
      toast.success(tr("Podcast muvaffaqiyatli o‘chirildi."))
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Podcast o‘chirilmadi.")),
  })

  function add() {
    setEditingId(null)
    setForm(emptyForm())
    setOpen(true)
  }

  function edit(item: Podcast) {
    setEditingId(item.id)
    setForm({
      monthKey: item.monthKey,
      title: item.title,
      summary: item.summary,
      guestName: item.guestName,
      durationMinutes: item.durationMinutes?.toString() ?? "",
      status: item.status,
      publishedUrl: item.publishedUrl || "",
      coverImage: item.coverImage || "",
      recordedAt: item.recordedAt ? new Date(item.recordedAt).toISOString().slice(0, 16) : "",
    })
    setOpen(true)
  }

  const allPodcasts = query.data?.podcasts ?? []
  
  // Filter podcasts based on user directive:
  // Strictly only show PUBLISHED by default (hiding PLANNED and RECORDED), with admin filter tabs
  const displayedPodcasts = allPodcasts.filter((p) => {
    if (!canManage) return p.status === "PUBLISHED"
    if (statusFilter === "PUBLISHED") return p.status === "PUBLISHED"
    if (statusFilter === "DRAFT") return p.status === "PLANNED" || p.status === "RECORDED"
    return true
  })

  const formThumb = form.coverImage || getYoutubeThumbnail(form.publishedUrl)
  const formEmbedUrl = getYoutubeEmbedUrl(form.publishedUrl)

  const publishedCount = allPodcasts.filter(p => p.status === "PUBLISHED").length
  const draftsCount = allPodcasts.filter(p => p.status === "PLANNED" || p.status === "RECORDED").length

  return (
    <>
      <PageHeader
        title={tr("Podcastlar")}
        description={tr("Maktab hayoti, o‘quvchilar yutuqlari, ustozlar tajribasi va oy qahramonlari haqidagi video va audio epizodlar.")}
        action={
          canManage ? (
            <Button onClick={add} className="bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm font-semibold">
              <Plus className="size-4 mr-1.5" />{tr("Podcast qo‘shish")}</Button>
          ) : undefined
        }
      />

      {/* 🔘 Filter tabs for Admin / Staff */}
      {canManage && allPodcasts.length > 0 && (
        <div className="mt-5 flex flex-wrap items-center gap-2 border-b border-input pb-3">
          <Button
            variant={statusFilter === "PUBLISHED" ? "default" : "outline"}
            size="sm"
            onClick={() => setStatusFilter("PUBLISHED")}
            className={statusFilter === "PUBLISHED" ? "bg-primary text-primary-foreground" : "border-input text-foreground bg-card hover:bg-muted"}
          >{tr("E’lon qilinganlar ({publishedCount})", { publishedCount: publishedCount })}</Button>
          {draftsCount > 0 && (
            <Button
              variant={statusFilter === "DRAFT" ? "default" : "outline"}
              size="sm"
              onClick={() => setStatusFilter("DRAFT")}
              className={statusFilter === "DRAFT" ? "bg-primary text-primary-foreground" : "border-input text-foreground bg-card hover:bg-muted"}
            >{tr("Reja & Yozuvdagi qoralamalar ({draftsCount})", { draftsCount: draftsCount })}</Button>
          )}
          <Button
            variant={statusFilter === "ALL" ? "default" : "outline"}
            size="sm"
            onClick={() => setStatusFilter("ALL")}
            className={statusFilter === "ALL" ? "bg-primary text-primary-foreground" : "border-input text-foreground bg-card hover:bg-muted"}
          >{tr("Barchasi ({length})", { length: allPodcasts.length })}</Button>
        </div>
      )}

      {query.isLoading ? (
        <div className="mt-6"><LoadingBlock /></div>
      ) : query.isError ? (
        <div className="mt-6"><EmptyState icon={Mic2} title={tr("Podcastlar yuklanmadi")} description={query.error instanceof ApiError ? query.error.message : tr("Server bilan bog‘lanib bo‘lmadi.")} /></div>
      ) : displayedPodcasts.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={Film}
            title={statusFilter === "PUBLISHED" ? tr("E’lon qilingan podcastlar mavjud emas") : tr("Podcastlar topilmadi")}
            description={canManage ? tr("Yangi podcast qo‘shib, unga havola va o‘z rasmingizni yuklang.") : tr("Yangi e’lon qilingan epizodlar tez orada chiqadi.")}
          />
        </div>
      ) : (
        <div className="mt-6 grid gap-5 lg:grid-cols-2">
          {displayedPodcasts.map((item) => {
            const thumb = item.coverImage || getYoutubeThumbnail(item.publishedUrl)

            return (
              <Card key={item.id} className="group overflow-hidden border border-input bg-card shadow-sm hover:border-primary/50 hover:shadow-md transition-colors duration-200 flex flex-col justify-between">
                <div>
                  
                  <button type="button" onClick={() => setPreviewItem(item)} aria-label={item.title}
                    className={`relative flex w-full items-center justify-center overflow-hidden bg-gov-navy text-white ${thumb ? "aspect-video" : "min-h-20"}`}>
                    {thumb && <img src={thumb} alt="" className="absolute inset-0 size-full object-cover" />}
                    <span className="relative grid size-11 place-items-center rounded-full bg-black/65"><Play className="size-5 fill-current" aria-hidden="true" /></span>
                    <span className="absolute bottom-2 right-2 rounded bg-black/80 px-2 py-0.5 text-xs">
                      {item.durationMinutes ? tr("{minutes} daqiqa", { minutes: item.durationMinutes }) : tr("Video")}
                    </span>
                  </button>

                  <CardHeader className="pt-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-2 ml-auto">
                        <Status status={item.status} />
                        {canManage && (
                          <div className="flex items-center gap-1">
                            <Button variant="ghost" size="icon-sm" onClick={() => edit(item)} aria-label={tr("Tahrirlash")} className="hover:bg-muted">
                              <Pencil className="size-4" />
                            </Button>
                            <Button variant="ghost" size="icon-sm" onClick={() => setDeletingItem(item)} aria-label={tr("O‘chirish")} className="hover:bg-red-500/10 text-red-600 dark:text-red-300">
                              <Trash2 className="size-4" />
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                    <CardTitle className="mt-2 text-xl font-bold text-primary line-clamp-1">{item.title}</CardTitle>
                    <CardDescription className="text-muted-foreground line-clamp-2">
                      {item.summary || tr("Epizod tafsilotlari tez orada qo‘shiladi.")}
                    </CardDescription>
                  </CardHeader>
                </div>

                <CardContent>
                  <div className="flex flex-wrap gap-3 text-xs text-muted-foreground pb-2">
                    <span className="flex items-center gap-1.5 font-medium"><Calendar className="size-3.5 text-primary" />{formatMonthKey(item.monthKey, language)}</span>
                    {item.guestName && <span className="flex items-center gap-1.5 font-medium"><Mic2 className="size-3.5 text-primary" />{item.guestName}</span>}
                    {item.durationMinutes && <span className="flex items-center gap-1.5 font-medium"><Clock3 className="size-3.5 text-primary" />{tr("{minutes} daqiqa", { minutes: item.durationMinutes })}</span>}
                  </div>

                  <div className="mt-4 flex items-center gap-2.5 pt-2 border-t border-border">
                    <Button
                      className="bg-primary hover:bg-primary/90 text-primary-foreground flex-1 font-medium"
                      onClick={() => setPreviewItem(item)}
                    >
                      <Eye className="size-4 mr-1.5" />{tr("Tomosha qilish")}</Button>
                    {item.publishedUrl && (
                      <Button variant="outline" asChild className="border-input hover:bg-muted">
                        <a href={item.publishedUrl} target="_blank" rel="noreferrer" title={tr("Tashqi havolani ochish")}>
                          <ExternalLink className="size-4" />
                        </a>
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      {/* 🎬 Media Preview Modal */}
      <Dialog open={Boolean(previewItem)} onOpenChange={(isOpen) => !isOpen && setPreviewItem(null)}>
        <DialogContent className="sm:max-w-3xl bg-card p-0 overflow-hidden border border-input shadow-2xl">
          {previewItem && (
            <div>
              {/* Media Embed / Player Header */}
              {getYoutubeEmbedUrl(previewItem.publishedUrl) ? (
                <div className="aspect-video w-full bg-black">
                  <iframe
                    src={`${getYoutubeEmbedUrl(previewItem.publishedUrl)}?autoplay=1`}
                    title={previewItem.title}
                    className="size-full border-0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                    allowFullScreen
                  />
                </div>
              ) : previewItem.coverImage ? (
                <div className="relative aspect-video w-full bg-slate-950 overflow-hidden">
                  <img src={previewItem.coverImage} alt={previewItem.title} className="size-full object-contain" />
                </div>
              ) : previewItem.publishedUrl ? (
                <div className="p-8 bg-gov-navy text-white text-center">
                  <Video className="size-12 mx-auto text-primary mb-3" />
                  <h3 className="text-xl font-bold">{previewItem.title}</h3>
                  <p className="text-sm text-primary mt-1 max-w-md mx-auto">{tr("Tashqi platforma havolasi biriktirilgan.")}</p>
                  <Button asChild className="mt-4 bg-card text-primary hover:bg-muted font-semibold">
                    <a href={previewItem.publishedUrl} target="_blank" rel="noreferrer">
                      <ExternalLink className="size-4 mr-1.5" />{tr("Havolani to‘liq ochish")}</a>
                  </Button>
                </div>
              ) : (
                <div className="p-8 bg-muted text-center border-b border-input">
                  <Radio className="size-12 mx-auto text-primary mb-2" />
                  <p className="text-sm font-medium text-muted-foreground">{tr("Ushbu podcast epizodi tafsilotlari.")}</p>
                </div>
              )}

              {/* Podcast Details Section */}
              <div className="p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                  <div className="flex items-center gap-2">
                    <Status status={previewItem.status} />
                    <Badge variant="outline" className="bg-muted text-primary border-input">
                      <Calendar className="size-3 mr-1" />
                      {formatMonthKey(previewItem.monthKey, language)}
                    </Badge>
                    {previewItem.durationMinutes && (
                      <Badge variant="outline" className="bg-muted text-foreground border-input">
                        <Clock3 className="size-3 mr-1" />
                        {tr("{minutes} daqiqa", { minutes: previewItem.durationMinutes })}
                      </Badge>
                    )}
                  </div>
                  {previewItem.guestName && (
                    <span className="flex items-center gap-1 text-sm font-semibold text-primary bg-muted px-2.5 py-1 rounded-md">
                      <UserCheck className="size-3.5" />{tr("Mehmon:")}{" "}{previewItem.guestName}
                    </span>
                  )}
                </div>

                <div>
                  <h2 className="text-2xl font-bold text-primary">{previewItem.title}</h2>
                  <p className="mt-2 text-foreground whitespace-pre-wrap leading-relaxed text-sm">
                    {previewItem.summary || tr("Epizod haqida to‘liq tafsilotlar kiritilmagan.")}
                  </p>
                </div>

                <div className="pt-3 flex items-center justify-between border-t border-border">
                  <div className="text-xs text-muted-foreground">{tr("INTILSCHOOL media markazi")}</div>
                  <Button variant="outline" onClick={() => setPreviewItem(null)} className="border-input">{tr("Yopish")}</Button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ✏️ Add / Edit Dialog with Local Image Upload & Live Preview */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl bg-card max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-primary flex items-center gap-2 text-xl font-bold">
              {editingId ? tr("Podcastni tahrirlash") : tr("Yangi podcast qo‘shish")}
            </DialogTitle>
            <DialogDescription>{tr("Epizod ma’lumotlarini to‘ldiring, o‘z kompyuteringizdan rasm yuklang va pastdagi jonli preview orqali tekshiring.")}</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={tr("Oy")}><Input type="month" value={form.monthKey} onChange={(event) => setForm({ ...form, monthKey: event.target.value })} className="bg-muted border-input" /></Field>
            <Field label={tr("Holat")}>
              <Select value={form.status} onValueChange={(status: Podcast["status"]) => setForm({ ...form, status })}>
                <SelectTrigger className="w-full bg-muted border-input"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-card">{Object.entries(statusLabels).map(([id, label]) => <SelectItem key={id} value={id}>{label}</SelectItem>)}</SelectContent>
              </Select>
            </Field>

            <Field label={tr("Sarlavha")} wide><Input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder={tr("Masalan: 1-son. Maktab hayoti va yutuqlar")} className="bg-muted border-input" /></Field>
            <Field label={tr("Mehmon")}><Input value={form.guestName} onChange={(event) => setForm({ ...form, guestName: event.target.value })} placeholder={tr("F.I.Sh. yoki guruh")} className="bg-muted border-input" /></Field>
            <Field label={tr("Davomiyligi")}><Input type="number" min="1" max="600" value={form.durationMinutes} onChange={(event) => setForm({ ...form, durationMinutes: event.target.value })} placeholder={tr("Daqiqa (masalan: 25)")} className="bg-muted border-input" /></Field>
            
            {/* 📸 Local Cover Image Uploader */}
            <div className="sm:col-span-2 space-y-2">
              <Label className="text-xs font-semibold text-foreground">{tr("Muqova rasmi (Kompyuteringizdan yuklang)")}</Label>
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                <input
                  type="file"
                  ref={fileInputRef}
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(event) => void selectCoverImage(event.target.files?.[0])}
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={imagePreparing}
                  className="border-input bg-muted hover:bg-accent text-primary font-medium"
                >
                  <Upload className="size-4 mr-1.5" />
                  {imagePreparing ? tr("Tayyorlanmoqda…") : tr("Rasm tanlash (Local fayl)")}
                </Button>

                {form.coverImage && (
                  <div className="flex items-center gap-2">
                    <img
                      src={form.coverImage}
                      alt={tr("Muqova preview")}
                      className="size-10 rounded-md object-cover border border-input"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setForm({ ...form, coverImage: "" })}
                      className="text-red-600 dark:text-red-300 hover:bg-red-500/10 h-8 px-2"
                    >
                      <Trash2 className="size-3.5 mr-1" />{tr("O‘chirish")}</Button>
                  </div>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">{tr("Agar o‘z rasmingizni yuklamasangiz, YouTube videosining muqova rasmi avtomatik ishlatiladi.")}</p>
            </div>

            <Field label={tr("Yozib olingan vaqt")}><Input type="datetime-local" value={form.recordedAt} onChange={(event) => setForm({ ...form, recordedAt: event.target.value })} className="bg-muted border-input" /></Field>
            <Field label={tr("Podcast havolasi (YouTube / video)")}><Input type="url" value={form.publishedUrl} onChange={(event) => setForm({ ...form, publishedUrl: event.target.value })} placeholder="https://youtu.be/... yoki https://www.youtube.com/watch?v=..." className="bg-muted border-input" /></Field>
            <Field label={tr("Qisqa tavsif")} wide><Textarea value={form.summary} onChange={(event) => setForm({ ...form, summary: event.target.value })} placeholder={tr("Podcast haqida qisqacha ma’lumot...")} className="bg-muted border-input" rows={3} /></Field>
          </div>

          {/* 🌟 Live Preview inside Form */}
          <div className="mt-3 rounded-xl border border-input bg-muted/40 p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-primary flex items-center gap-1.5">
                <Sparkles className="size-3.5 text-amber-500" />{tr("Jonli Preview (Haqiqiy ko‘rinish)")}</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-xs h-7 px-2 text-primary"
                onClick={() => setShowLivePreviewInDialog(!showLivePreviewInDialog)}
              >
                {showLivePreviewInDialog ? tr("Yashirish") : tr("Ko‘rsatish")}
              </Button>
            </div>

            {showLivePreviewInDialog && (
              <div className="space-y-3 pt-1">
                {formThumb ? (
                  <div className="aspect-video w-full rounded-lg overflow-hidden border border-input bg-black relative">
                    <img src={formThumb} alt={tr("Preview")} className="size-full object-cover" />
                    <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                      <div className="size-12 rounded-full bg-white/90 text-primary flex items-center justify-center shadow-lg">
                        <Play className="size-5 fill-current translate-x-0.5" />
                      </div>
                    </div>
                  </div>
                ) : formEmbedUrl ? (
                  <div className="aspect-video w-full rounded-lg overflow-hidden border border-input bg-black">
                    <iframe
                      src={formEmbedUrl}
                      title={tr("Video preview")}
                      className="size-full border-0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    />
                  </div>
                ) : null}

                <div className="rounded-lg bg-card p-3.5 border border-input shadow-sm">
                  <div className="flex items-center gap-2 mb-1">
                    <Status status={form.status} />
                    <span className="text-xs text-muted-foreground">{form.monthKey ? formatMonthKey(form.monthKey, language) : tr("Oy tanlanmagan")}</span>
                    {form.durationMinutes && <span className="text-xs text-muted-foreground">· {tr("{minutes} daqiqa", { minutes: form.durationMinutes })}</span>}
                  </div>
                  <h4 className="text-base font-bold text-primary">{form.title || tr("Podcast sarlavhasi…")}</h4>
                  {form.guestName && <p className="text-xs font-medium text-primary mt-0.5">{tr("Mehmon: {guestName}", { guestName: form.guestName })}</p>}
                  <p className="text-xs text-muted-foreground mt-1.5">{form.summary || tr("Tavsif kiritilmagan…")}</p>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="mt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2">
            {editingId ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  const target = allPodcasts.find((p) => p.id === editingId)
                  if (target) setDeletingItem(target)
                }}
                className="text-red-600 dark:text-red-300 hover:bg-red-500/10 hover:text-red-700 justify-start sm:justify-center"
              >
                <Trash2 className="size-4 mr-1.5" />{tr("Podcastni o‘chirish")}</Button>
            ) : (
              <div />
            )}
            <div className="flex items-center justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>{tr("Bekor qilish")}</Button>
              <Button
                onClick={() => save.mutate()}
                disabled={save.isPending || imagePreparing || !form.monthKey || form.title.trim().length < 1 || (form.status === "PUBLISHED" && !form.publishedUrl)}
                className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold"
              >
                {save.isPending ? tr("Saqlanmoqda…") : tr("Saqlash")}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 🗑️ Delete Confirmation Dialog */}
      <Dialog open={Boolean(deletingItem)} onOpenChange={(isOpen) => !isOpen && setDeletingItem(null)}>
        <DialogContent className="sm:max-w-md bg-card">
          <DialogHeader>
            <DialogTitle className="text-red-600 dark:text-red-300 flex items-center gap-2">
              <Trash2 className="size-5" />{tr("Podcastni o‘chirish")}</DialogTitle>
            <DialogDescription className="pt-2 text-muted-foreground">{tr("Haqiqatan ham")}{" "}<strong className="text-foreground">«{deletingItem?.title}»</strong>{" "}{tr("podcastini o‘chirmoqchimisiz? Ushbu amalni ortga qaytarib bo‘lmaydi.")}</DialogDescription>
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

function Status({ status }: { status: Podcast["status"] }) {
  return (
    <Badge
      variant={status === "PUBLISHED" ? "secondary" : "outline"}
      className={
        status === "PUBLISHED"
          ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-400/35 font-medium"
          : status === "RECORDED"
            ? "bg-blue-500/15 text-blue-800 dark:text-blue-300 border-blue-300 dark:border-blue-400/35 font-medium"
            : "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-400/35 font-medium"
      }
    >
      {statusLabels[status]}
    </Badge>
  )
}

function Field({ label, wide = false, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return <div className={`space-y-1.5 ${wide ? "sm:col-span-2" : ""}`}><Label className="text-xs font-semibold text-foreground">{label}</Label>{children}</div>
}
