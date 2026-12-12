import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Calendar, CalendarOff, Edit2, Palmtree, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiError, getErrorMessage } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { formatDateValue } from '@/lib/format'
import { tr } from '../../../shared/text'

export type Vacation = {
  id: string
  title: string
  startDate: string
  endDate: string
  isActive: boolean
  description: string
  createdAt: string
  updatedAt: string
  creatorName: string | null
  status: 'CURRENT' | 'UPCOMING' | 'PAST'
  statusLabel: string
}

type VacationFormData = {
  title: string
  startDate: string
  endDate: string
  isActive: boolean
  description: string
}

const emptyForm: VacationFormData = {
  title: '',
  startDate: '',
  endDate: '',
  isActive: true,
  description: '',
}

export function VacationsManager() {
  const queryClient = useQueryClient()
  const [openDialog, setOpenDialog] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<VacationFormData>(emptyForm)

  const query = useQuery({
    queryKey: ['vacations'],
    queryFn: () => api<{ vacations: Vacation[]; currentVacation: Vacation | null }>('/vacations'),
  })

  const saveMutation = useMutation({
    mutationFn: async (data: VacationFormData) => {
      if (editingId) {
        return api(`/vacations/${editingId}`, { method: 'PATCH', body: JSON.stringify(data) })
      }
      return api('/vacations', { method: 'POST', body: JSON.stringify(data) })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['vacations'] })
      void queryClient.invalidateQueries({ queryKey: ['school-day'] })
      void queryClient.invalidateQueries({ queryKey: ['timetable'] })
      void queryClient.invalidateQueries({ queryKey: ['public-timetable'] })
      toast.success(editingId ? tr('Ta’til ma’lumotlari yangilandi.') : tr('Yangi ta’til qo‘shildi.'))
      setOpenDialog(false)
      setEditingId(null)
      setForm(emptyForm)
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : tr('Saqlashda xatolik yuz berdi.'))
    },
  })

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api(`/vacations/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['vacations'] })
      void queryClient.invalidateQueries({ queryKey: ['school-day'] })
      void queryClient.invalidateQueries({ queryKey: ['timetable'] })
      void queryClient.invalidateQueries({ queryKey: ['public-timetable'] })
      toast.success(tr('Ta’til holati yangilandi.'))
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, tr('Holatni o‘zgartirib bo‘lmadi.')))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api(`/vacations/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['vacations'] })
      void queryClient.invalidateQueries({ queryKey: ['school-day'] })
      void queryClient.invalidateQueries({ queryKey: ['timetable'] })
      void queryClient.invalidateQueries({ queryKey: ['public-timetable'] })
      toast.success(tr('Ta’til o‘chirildi.'))
    },
    onError: (err) => {
      toast.error(getErrorMessage(err, tr('O‘chirishda xatolik yuz berdi.')))
    },
  })

  function handleOpenCreate() {
    setEditingId(null)
    setForm(emptyForm)
    setOpenDialog(true)
  }

  function handleOpenEdit(vacation: Vacation) {
    setEditingId(vacation.id)
    setForm({
      title: vacation.title,
      startDate: vacation.startDate,
      endDate: vacation.endDate,
      isActive: vacation.isActive,
      description: vacation.description,
    })
    setOpenDialog(true)
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title.trim()) {
      toast.error(tr('Ta’til nomini kiriting.'))
      return
    }
    if (!form.startDate || !form.endDate) {
      toast.error(tr('Boshlanish va tugash sanalarini to‘liq tanlang.'))
      return
    }
    if (form.endDate < form.startDate) {
      toast.error(tr('Tugash sanasi boshlanish sanasidan oldin bo‘lishi mumkin emas.'))
      return
    }
    saveMutation.mutate(form)
  }

  const vacations = query.data?.vacations ?? []
  const currentVacation = query.data?.currentVacation ?? null

  return (
    <Card className="mt-6 rounded-2xl border border-border/80 bg-card shadow-sm">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 border-b border-border/70 py-4 px-6">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <Palmtree className="size-5" />
          </span>
          <div>
            <CardTitle className="text-base font-bold text-foreground">
              {tr('Ta’tillar va kanikullar')}
            </CardTitle>
            <CardDescription className="text-xs">
              {tr('Ta’til yoqilgan davrda barcha darslar to‘xtatiladi va davomat olinmaydi.')}
            </CardDescription>
          </div>
        </div>
        <Button onClick={handleOpenCreate} size="sm" className="rounded-xl font-semibold gap-1.5 shadow-xs">
          <Plus className="size-4" />
          {tr('Yangi ta’til qo‘shish')}
        </Button>
      </CardHeader>

      <CardContent className="p-6 space-y-4">
        {currentVacation && (
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-800 dark:text-emerald-200">
            <div className="flex items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                <Palmtree className="size-5" />
              </span>
              <div>
                <p className="text-sm font-bold flex items-center gap-2">
                  <span>🏖️ {tr('Hozir maktabda ta’til davom etmoqda:')}</span>
                  <span className="underline decoration-emerald-500 font-extrabold">{currentVacation.title}</span>
                </p>
                <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">{tr("{date} dan {date2} gacha · Darslar vaqtincha to‘xtatilgan.", { date: formatDateValue(currentVacation.startDate), date2: formatDateValue(currentVacation.endDate) })}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold">{tr('Ta’til faol:')}</span>
              <Switch
                checked={currentVacation.isActive}
                onCheckedChange={(checked) => toggleMutation.mutate({ id: currentVacation.id, isActive: checked })}
              />
            </div>
          </div>
        )}

        {query.isLoading ? (
          <p className="text-sm text-muted-foreground py-4 text-center">{tr('Yuklanmoqda…')}</p>
        ) : vacations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-8 text-center">
            <CalendarOff className="mx-auto size-8 text-muted-foreground/60" />
            <p className="mt-2 text-sm font-semibold text-foreground">{tr('Hozircha ta’tillar belgilanmagan')}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {tr('Kuzgi, qishki, bahorgi yoki yozgi kanikullarni qo‘shib, darslarni to‘xtatishingiz mumkin.')}
            </p>
            <Button onClick={handleOpenCreate} variant="outline" size="sm" className="mt-4 rounded-xl">
              <Plus className="size-4 mr-1.5" />
              {tr('Birinchi ta’tilni qo‘shish')}
            </Button>
          </div>
        ) : (
          <div className="divide-y divide-border/60 rounded-xl border border-border/70 overflow-hidden">
            {vacations.map((vacation) => {
              const days = Math.round((new Date(vacation.endDate).getTime() - new Date(vacation.startDate).getTime()) / (1000 * 60 * 60 * 24)) + 1
              return (
                <div key={vacation.id} className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 transition-colors hover:bg-muted/40">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <span className={`grid size-9 shrink-0 place-items-center rounded-xl text-sm ${
                      vacation.status === 'CURRENT'
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 ring-2 ring-emerald-500/30'
                        : vacation.status === 'UPCOMING'
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        : 'bg-muted text-muted-foreground'
                    }`}>
                      <Palmtree className="size-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-bold text-foreground truncate">{vacation.title}</h4>
                        <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ${
                          vacation.status === 'CURRENT'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : vacation.status === 'UPCOMING'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'bg-muted text-muted-foreground'
                        }`}>
                          {vacation.status === 'CURRENT' ? '🏖️ ' + tr('Hozir davom etmoqda') : vacation.status === 'UPCOMING' ? '📅 ' + tr('Yaqinlashmoqda') : '✓ ' + tr('Yakunlangan')}
                        </span>
                        {!vacation.isActive && (
                          <span className="inline-flex items-center rounded-full bg-red-500/10 px-2 py-0.5 text-[11px] font-semibold text-red-600 dark:text-red-400">
                            {tr('O‘chirilgan (Darslar bo‘ladi)')}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                        <Calendar className="size-3.5" />
                        <span>{formatDateValue(vacation.startDate)} — {formatDateValue(vacation.endDate)}</span>
                        <span className="font-semibold text-foreground/80">({tr('{count} kun', { count: days })})</span>
                      </p>
                      {vacation.description && (
                        <p className="mt-1 text-xs text-muted-foreground/90 line-clamp-2 italic">{vacation.description}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold">
                      <span className="text-muted-foreground hidden sm:inline">{vacation.isActive ? tr('Yoqilgan') : tr('O‘chirilgan')}</span>
                      <Switch
                        checked={vacation.isActive}
                        onCheckedChange={(checked) => toggleMutation.mutate({ id: vacation.id, isActive: checked })}
                      />
                    </label>
                    <Button variant="ghost" size="icon" onClick={() => handleOpenEdit(vacation)} className="size-8 rounded-lg">
                      <Edit2 className="size-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        if (confirm(tr('«{title}» ta’tilini o‘chirishni tasdiqlaysizmi?', { title: vacation.title }))) {
                          deleteMutation.mutate(vacation.id)
                        }
                      }}
                      className="size-8 rounded-lg text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </CardContent>

      <Dialog open={openDialog} onOpenChange={setOpenDialog}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold flex items-center gap-2">
              <Palmtree className="size-5 text-amber-500" />
              {editingId ? tr('Ta’tilni tahrirlash') : tr('Yangi ta’til qo‘shish')}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {tr('Ta’til vaqtida tizim dars jadvalini to‘xtatadi va davomat olishni talab qilmaydi.')}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">{tr('Ta’til nomi')} *</Label>
              <Input
                placeholder={tr('Masalan: Kuzgi ta’til, Qishki ta’til, Navro‘z ta’tili')}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                required
                className="h-10 rounded-xl"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">{tr('Boshlanish sanasi')} *</Label>
                <Input
                  type="date"
                  value={form.startDate}
                  onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                  required
                  className="h-10 rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">{tr('Tugash sanasi')} *</Label>
                <Input
                  type="date"
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  required
                  className="h-10 rounded-xl"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">{tr('Izoh yoki e’lon (ixtiyoriy)')}</Label>
              <Textarea
                placeholder={tr('Ta’til tafsilotlari yoki maktab ma’muriyati ko‘rsatmalari…')}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                rows={3}
                className="rounded-xl"
              />
            </div>

            <label className="flex items-center justify-between gap-3 rounded-xl border border-input bg-muted/50 p-3.5 cursor-pointer">
              <div className="space-y-0.5">
                <span className="block text-xs font-bold text-foreground">{tr('Ta’tilni faollashtirish')}</span>
                <span className="block text-[11px] text-muted-foreground">{tr('Yoqilgan bo‘lsa shu kunlarda darslar bo‘lmaydi.')}</span>
              </div>
              <Switch
                checked={form.isActive}
                onCheckedChange={(checked) => setForm({ ...form, isActive: checked })}
              />
            </label>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setOpenDialog(false)} className="rounded-xl">
                {tr('Bekor qilish')}
              </Button>
              <Button type="submit" disabled={saveMutation.isPending} className="rounded-xl font-bold">
                {saveMutation.isPending ? tr('Saqlanmoqda…') : tr('Saqlash')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
