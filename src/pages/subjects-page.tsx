import { useState, type CSSProperties } from "react"
import { BookOpenText, Pencil, Plus } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, ApiError } from "@/lib/api"
import type { Subject } from "@/types"

import { tr } from "../../shared/text"
type SubjectForm = { name: string; shortName: string; color: string; isActive: boolean }
const initialForm: SubjectForm = { name: "", shortName: "", color: "#0b3a78", isActive: true }

export function SubjectsPage() {
  const { user } = useAuth()
  const isAdmin = user?.role === "ADMIN"
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ["subjects"], queryFn: () => api<{ subjects: Subject[] }>("/subjects") })
  const [open, setOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState(initialForm)

  const save = useMutation({
    mutationFn: () => api(editingId ? `/subjects/${editingId}` : "/subjects", { method: editingId ? "PATCH" : "POST", body: JSON.stringify(form) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["subjects"] })
      void queryClient.invalidateQueries({ queryKey: ["references"] })
      setOpen(false)
      toast.success(tr("Fan saqlandi."))
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Fan saqlanmadi.")),
  })

  function edit(item: Subject) {
    setEditingId(item.id)
    setForm({ name: item.name, shortName: item.shortName, color: item.color, isActive: item.isActive })
    setOpen(true)
  }

  return (
    <>
      <PageHeader
        title={tr("Fanlar")}
        description={tr("Dars jadvali va “Oy fani” tanlovi uchun fanlar katalogi.")}
        action={isAdmin ? (
          <Button onClick={() => { setEditingId(null); setForm(initialForm); setOpen(true) }} className="bg-primary hover:bg-primary/90 text-primary-foreground">
            <Plus />{tr("Yangi fan")}</Button>
        ) : undefined}
      />

      <div className="mt-6 overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        {query.isError ? (
          <EmptyState icon={BookOpenText} title={tr("Fanlar yuklanmadi")} description={query.error instanceof ApiError ? query.error.message : tr("Qayta urinib ko‘ring.")} />
        ) : query.isLoading ? (
          <LoadingBlock />
        ) : (
          <Table>
            <TableHeader className="bg-muted/60 border-b border-border">
              <TableRow>
                <TableHead className="pl-5 text-xs font-semibold text-muted-foreground">{tr("Fan")}</TableHead>
                <TableHead className="text-xs font-semibold text-muted-foreground">{tr("Kod")}</TableHead>
                <TableHead className="text-xs font-semibold text-muted-foreground">{tr("Holat")}</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-border">
              {query.data?.subjects.map((item) => (
                <TableRow key={item.id} className="hover:bg-muted/60 transition">
                  <TableCell className="pl-5 py-3.5">
                    <div className="flex items-center gap-3">
                      <span className="subject-text grid size-9 place-items-center rounded-xl" style={{ "--subject-color": item.color, backgroundColor: `${item.color}18` } as CSSProperties}>
                        <BookOpenText className="size-4" />
                      </span>
                      <span className="font-semibold text-sm text-foreground">{tr(item.name)}</span>
                    </div>
                  </TableCell>
                  <TableCell><Badge variant="outline" className="border-border text-foreground">{item.shortName}</Badge></TableCell>
                  <TableCell>
                    <Badge variant={item.isActive ? "secondary" : "destructive"} className={item.isActive ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25" : ""}>
                      {item.isActive ? tr("Faol") : tr("Nofaol")}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {isAdmin && <Button variant="ghost" size="icon-sm" onClick={() => edit(item)} aria-label={tr("Tahrirlash")}>
                      <Pencil className="size-4 text-muted-foreground" />
                    </Button>}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-card">
          <DialogHeader>
            <DialogTitle className="text-primary">{editingId ? tr("Fanni tahrirlash") : tr("Yangi fan")}</DialogTitle>
            <DialogDescription>{tr("Fan nomi, qisqa kodi va interfeys rangini kiriting.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs">{tr("Fan nomi")}</Label>
              <Input value={form.name} maxLength={100} onChange={(event) => setForm({ ...form, name: event.target.value })} className="bg-muted border-input" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label className="text-xs">{tr("Qisqa kod")}</Label>
                <Input value={form.shortName} maxLength={20} onChange={(event) => setForm({ ...form, shortName: event.target.value.toUpperCase() })} className="bg-muted border-input" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">{tr("Rang")}</Label>
                <Input type="color" value={form.color} onChange={(event) => setForm({ ...form, color: event.target.value })} className="h-10 bg-muted border-input" />
              </div>
            </div>
            <label className="flex items-center justify-between rounded-xl border border-input bg-muted p-3 text-xs font-semibold text-foreground">
              <span>{tr("Faol fan")}</span>
              <Switch checked={form.isActive} onCheckedChange={(checked) => setForm({ ...form, isActive: checked })} />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>{tr("Bekor qilish")}</Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending || form.name.trim().length < 2 || form.shortName.trim().length < 2} className="bg-primary hover:bg-primary/90 text-primary-foreground">{tr("Saqlash")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
