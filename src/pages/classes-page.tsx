import { useState } from "react"
import { pendingCredentialOperation, finishCredentialOperation } from "@/lib/credential-operation"
import { createPortal } from "react-dom"
import { FlaskConical, KeyRound, Pencil, Plus, Printer, Sigma, UsersRound } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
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
import { api, ApiError, getErrorMessage } from "@/lib/api"
import { formatDateTimeValue } from "@/lib/format"
import { useTranslation } from "@/i18n/language-context"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { ClassGroup, References, User } from "@/types"

import { CLASS_SECTIONS, type ClassSection } from "../../shared/school-codes"
import { tr } from "../../shared/text"
type ClassForm = { grade: number; section: ClassSection; track: "EXACT" | "NATURAL"; academicYear: string; room: string; isActive: boolean }
const initialForm: ClassForm = { grade: 9, section: "A", track: "EXACT", academicYear: "2026–2027", room: "", isActive: true }

type ClassCredentials = { className: string; issuedAt: string; students: { fullName: string; username: string; password: string }[] }

export function ClassesPage() {
  const { user } = useAuth()
  const { language } = useTranslation()
  const isAdmin = user?.role === "ADMIN"
  const canAssignTeacher = user?.role === "ADMIN" || user?.role === "STAFF"
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  // Saqlangan parollarni o‘qib bo‘lmaydi, shuning uchun ro‘yxat yangi vaqtinchalik
  // parollar bilan beriladi: eski parollar shu zahoti ishlamay qoladi.
  const issueCredentials = useMutation({
    mutationFn: (classId: string) => api<ClassCredentials>(`/classes/${classId}/credentials`, { method: "POST", body: JSON.stringify({ currentPassword: credentialsPassword, operationId: credentialsOperation }) }),
    onSuccess: (data, classId) => { finishCredentialOperation(user!.id, `class:${classId}`); setCredentials(data); setCredentialsClass(null); setCredentialsPassword("") },
    onError: (error, classId) => {
      if (error instanceof ApiError && error.code === 'OPERATION_EXPIRED') { finishCredentialOperation(user!.id, `class:${classId}`); setCredentialsClass(null); setCredentialsPassword("") }
      toast.error(getErrorMessage(error, tr("Login va parollar tayyorlanmadi.")))
    },
  })
  // A retry with the same operation id returns the list already issued, never new passwords.
  const [credentialsPassword, setCredentialsPassword] = useState("")
  const [credentialsOperation, setCredentialsOperation] = useState("")
  function askCredentials(item: ClassGroup) { setCredentialsOperation(pendingCredentialOperation(user!.id, `class:${item.id}`)); setCredentialsPassword(""); setCredentialsClass(item) }

  const query = useQuery({ queryKey: ["classes"], queryFn: () => api<{ classes: ClassGroup[] }>("/classes") })
  const refs = useQuery({ queryKey: ["references"], queryFn: () => api<References>("/references"), enabled: canAssignTeacher })
  const assignTeacher = useMutation({
    mutationFn: ({ classId, teacherId }: { classId: string; teacherId: string | null }) =>
      api<{ message: string }>(`/classes/${classId}/teacher`, { method: "PUT", body: JSON.stringify({ teacherId }) }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["classes"] })
      void queryClient.invalidateQueries({ queryKey: ["skills"] })
      toast.success(result.message)
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Sinf rahbari saqlanmadi.")),
  })
  const [open, setOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<ClassForm>(initialForm)
  const [studentsClass, setStudentsClass] = useState<ClassGroup | null>(null)
  const [credentialsClass, setCredentialsClass] = useState<ClassGroup | null>(null)
  const [credentials, setCredentials] = useState<ClassCredentials | null>(null)

  const students = useQuery({
    queryKey: ["class-students", studentsClass?.id],
    queryFn: () => api<{ users: User[]; total: number }>(`/users?role=STUDENT&classId=${studentsClass?.id ?? ""}&page=1`),
    enabled: Boolean(studentsClass?.id),
  })

  const save = useMutation({
    mutationFn: () => api(editingId ? `/classes/${editingId}` : "/classes", { method: editingId ? "PATCH" : "POST", body: JSON.stringify(form) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["classes"] })
      void queryClient.invalidateQueries({ queryKey: ["references"] })
      setOpen(false)
      toast.success(tr("Sinf saqlandi."))
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Sinf saqlanmadi.")),
  })

  // The sheet lives in the page, not in the dialog: printing a dialog prints its
  // overlay as well. The body class hides everything else while the sheet prints.
  function printCredentials() {
    document.body.classList.add("printing-credentials")
    const done = () => { document.body.classList.remove("printing-credentials"); window.removeEventListener("afterprint", done) }
    window.addEventListener("afterprint", done)
    window.print()
  }

  function add() { setEditingId(null); setForm(initialForm); setOpen(true) }
  function edit(item: ClassGroup) {
    setEditingId(item.id)
    setForm({ grade: item.grade, section: item.section, track: item.track, academicYear: item.academicYear, room: item.room, isActive: item.isActive })
    setOpen(true)
  }

  return (
    <>
      <PageHeader
        title={tr("Sinflar")}
        description={tr("Sinflarni qo‘shish, tahrirlash va ularning yo‘nalishini (aniq/tabiiy fanlar) belgilash.")}
        action={isAdmin ? (
          <Button onClick={add} className="bg-primary hover:bg-primary/90 text-primary-foreground">
            <Plus />{tr("Yangi sinf")}</Button>
        ) : undefined}
      />

      {query.isError ? (
        <div className="mt-6"><EmptyState icon={UsersRound} title={tr("Sinflar yuklanmadi")} description={query.error instanceof ApiError ? query.error.message : tr("Qayta urinib ko‘ring.")} /></div>
      ) : query.isLoading ? (
        <div className="mt-6"><LoadingBlock /></div>
      ) : (
        <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {query.data?.classes.map((item) => {
            const exact = item.track === "EXACT"
            const Icon = exact ? Sigma : FlaskConical
            return (
              <Card key={item.id} className="rounded-lg border border-border bg-card shadow-xs hover:border-primary/40 transition">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between">
                    <span className={`grid size-11 place-items-center rounded-xl ${exact ? "bg-secondary text-primary" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"}`}>
                      <Icon className="size-5" />
                    </span>
                    {isAdmin && <Button variant="ghost" size="icon-sm" onClick={() => edit(item)} aria-label={tr("Tahrirlash")}>
                      <Pencil className="size-4 text-muted-foreground" />
                    </Button>}
                  </div>
                  <h2 className="mt-5 text-2xl font-bold text-foreground">{tr(item.name)}</h2>
                  <p className="mt-0.5 text-xs font-medium text-muted-foreground">{exact ? tr("Aniq fanlar yo‘nalishi") : tr("Tabiiy fanlar yo‘nalishi")}</p>
                  <div className="mt-3 space-y-1">
                    <Label htmlFor={`homeroom-${item.id}`} className="text-xs text-muted-foreground">{tr("Sinf rahbari")}</Label>
                    {canAssignTeacher && item.isActive ? (
                      <select
                        id={`homeroom-${item.id}`}
                        className="h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground dark:bg-field"
                        value={item.homeroomTeacherId ?? ""}
                        disabled={assignTeacher.isPending || refs.isLoading}
                        onChange={(event) => assignTeacher.mutate({ classId: item.id, teacherId: event.target.value || null })}
                      >
                        <option value="">{tr("Biriktirilmagan")}</option>
                        {(refs.data?.teachers ?? []).map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.fullName}</option>)}
                        {item.homeroomTeacherId && !refs.data?.teachers.some((teacher) => teacher.id === item.homeroomTeacherId) && (
                          <option value={item.homeroomTeacherId}>{item.homeroomTeacherName ?? tr("Nofaol ustoz")}</option>
                        )}
                      </select>
                    ) : (
                      <p id={`homeroom-${item.id}`} className="text-sm font-medium text-foreground">{item.homeroomTeacherName ?? tr("Biriktirilmagan")}</p>
                    )}
                  </div>
                  <div className="mt-4 flex items-center justify-between border-t border-border/70 pt-3">
                    <Button variant="ghost" size="sm" onClick={() => setStudentsClass(item)} className="h-8 -ml-2 gap-1.5 px-2 text-xs text-primary hover:bg-secondary hover:text-primary">
                      <UsersRound className="size-3.5" />{item.studentCount}{" "}{tr("o‘quvchi")}</Button>
                    {isAdmin && item.isActive && item.studentCount > 0 && (
                      <Button variant="ghost" size="sm" onClick={() => askCredentials(item)} className="h-8 gap-1.5 text-muted-foreground hover:text-primary">
                        <KeyRound className="size-3.5" />{tr("Login/parol")}</Button>
                    )}
                    <Badge variant={item.isActive ? "secondary" : "destructive"} className={item.isActive ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25" : ""}>
                      {item.isActive ? tr("Faol") : tr("Nofaol")}
                    </Badge>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => navigate(`/timetable?classId=${item.id}`)} className="mt-3 w-full border-input text-xs font-semibold text-primary">{tr("Sinf dars jadvalini ochish")}</Button>
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="bg-card">
          <DialogHeader>
            <DialogTitle className="text-primary">{editingId ? tr("Sinfni tahrirlash") : tr("Yangi sinf")}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className="text-xs">{tr("Daraja (1–11)")}</Label>
              <Input type="number" min={1} max={11} value={form.grade} onChange={(event) => setForm({ ...form, grade: Number(event.target.value) })} className="bg-muted border-input" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr("Harf")}</Label>
              <Select value={form.section} onValueChange={(value) => setForm({ ...form, section: value as ClassForm["section"] })}>
                <SelectTrigger className="w-full bg-muted border-input"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-card">
                  {CLASS_SECTIONS.map((value) => <SelectItem key={value} value={value}>{value}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr("Yo‘nalish")}</Label>
              <Select value={form.track} onValueChange={(value) => setForm({ ...form, track: value as ClassForm["track"] })}>
                <SelectTrigger className="w-full bg-muted border-input"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-card">
                  <SelectItem value="EXACT">{tr("Aniq fanlar yo‘nalishi")}</SelectItem>
                  <SelectItem value="NATURAL">{tr("Tabiiy fanlar yo‘nalishi")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr("O‘quv yili")}</Label>
              <Input value={form.academicYear} onChange={(event) => setForm({ ...form, academicYear: event.target.value })} className="bg-muted border-input" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr("Xona")}</Label>
              <Input value={form.room} onChange={(event) => setForm({ ...form, room: event.target.value })} className="bg-muted border-input" />
            </div>
            <label className="flex items-center justify-between rounded-xl border border-input bg-muted p-3 text-xs font-semibold text-foreground">
              <span>{tr("Faol sinf")}</span>
              <Switch checked={form.isActive} onCheckedChange={(checked) => setForm({ ...form, isActive: checked })} />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>{tr("Bekor qilish")}</Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending || form.grade < 1 || form.grade > 11 || form.academicYear.trim().length < 4} className="bg-primary hover:bg-primary/90 text-primary-foreground">{tr("Saqlash")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(credentialsClass)} onOpenChange={(isOpen) => !isOpen && setCredentialsClass(null)}>
        <DialogContent className="bg-card sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-primary">{tr("{name} sinfi uchun login va parollar", { name: credentialsClass?.name })}</DialogTitle>
            <DialogDescription>{tr("Saqlangan parollarni hech kim o‘qiy olmaydi, shuning uchun ro‘yxat yangi vaqtinchalik parollar bilan tayyorlanadi.")}</DialogDescription>
          </DialogHeader>
          <ul className="space-y-2 rounded-xl border border-amber-500/25 bg-amber-500/10 p-4 text-sm leading-6 text-amber-900 dark:text-amber-100">
            <li>{tr("Sinfdagi {count} o‘quvchining eski paroli shu zahoti ishlamay qoladi.", { count: credentialsClass?.studentCount })}</li>
            <li>{tr("Har bir o‘quvchi birinchi kirishda o‘z parolini almashtiradi.")}</li>
            <li>{tr("Ro‘yxatni tarqatib bo‘lgach, qog‘ozni saqlab qo‘ymang.")}</li>
          </ul>
          <div className="space-y-1.5">
            <Label htmlFor="class-credentials-password">{tr("Tasdiqlash uchun o‘z parolingiz")}</Label>
            <Input id="class-credentials-password" type="password" autoComplete="current-password" value={credentialsPassword} onChange={(event) => setCredentialsPassword(event.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCredentialsClass(null)}>{tr("Bekor qilish")}</Button>
            <Button
              disabled={issueCredentials.isPending || !credentialsPassword}
              onClick={() => credentialsClass && issueCredentials.mutate(credentialsClass.id)}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              <KeyRound />{issueCredentials.isPending ? tr("Tayyorlanmoqda…") : tr("Yangi parollar yaratish")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Varaq <body> ostiga chiqariladi: chop etishda sahifaning qolgan qismi
          yashiriladi, shuning uchun u sahifa daraxtining ichida qolmasligi kerak. */}
      {credentials && createPortal(
        <section className="credentials-sheet hidden" aria-hidden="true">
          <h1>{tr("{name} sinfi — login va parollar", { name: credentials.className })}</h1>
          <p>{tr("Tayyorlangan sana: {date}", { date: formatDateTimeValue(credentials.issuedAt, language) })}</p>
          <table>
            <thead>
              <tr><th>#</th><th>{tr("F.I.Sh.")}</th><th>{tr("Login")}</th><th>{tr("Vaqtinchalik parol")}</th></tr>
            </thead>
            <tbody>
              {credentials.students.map((student, index) => (
                <tr key={student.username}>
                  <td>{index + 1}</td><td>{student.fullName}</td>
                  <td className="mono">{student.username}</td><td className="mono">{student.password}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="note">{tr("Har bir o‘quvchi birinchi kirishda parolini almashtiradi. Ro‘yxatni tarqatib bo‘lgach yo‘q qiling.")}</p>
        </section>,
        document.body,
      )}

      <Dialog open={Boolean(credentials)} onOpenChange={(isOpen) => !isOpen && setCredentials(null)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto bg-card sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-primary">{tr("{name} sinfi — login va parollar", { name: credentials?.className })}</DialogTitle>
            <DialogDescription>{tr("Ro‘yxatni chop eting yoki PDF sifatida saqlang: chop etish oynasida «PDF sifatida saqlash»ni tanlang.")}</DialogDescription>
          </DialogHeader>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                <th className="py-2 pr-2">#</th><th className="py-2 pr-2">{tr("F.I.Sh.")}</th>
                <th className="py-2 pr-2">{tr("Login")}</th><th className="py-2">{tr("Vaqtinchalik parol")}</th>
              </tr>
            </thead>
            <tbody>
              {(credentials?.students ?? []).map((student, index) => (
                <tr key={student.username} className="border-b border-border/60">
                  <td className="py-1.5 pr-2 tabular-nums text-muted-foreground">{index + 1}</td>
                  <td className="py-1.5 pr-2 font-medium text-foreground">{student.fullName}</td>
                  <td className="py-1.5 pr-2 font-mono text-foreground">{student.username}</td>
                  <td className="py-1.5 font-mono font-bold text-foreground">{student.password}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCredentials(null)}>{tr("Yopish")}</Button>
            <Button onClick={printCredentials} className="bg-primary text-primary-foreground hover:bg-primary/90">
              <Printer />{tr("Chop etish / PDF")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(studentsClass)} onOpenChange={(isOpen) => !isOpen && setStudentsClass(null)}>
        <DialogContent className="max-h-[85svh] overflow-y-auto bg-card sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-primary">{tr("{name} sinfi o‘quvchilari", { name: studentsClass?.name })}</DialogTitle>
            <DialogDescription>{isAdmin ? tr("O‘quvchini tanlang va uning profil, sinf, login yoki parol ma’lumotlarini tahrirlang.") : tr("Sinfga biriktirilgan o‘quvchilar va akkaunt holatini ko‘ring.")}</DialogDescription>
          </DialogHeader>
          {students.isLoading ? <LoadingBlock /> : students.isError ? (
            <EmptyState icon={UsersRound} title={tr("O‘quvchilar yuklanmadi")} description={students.error instanceof ApiError ? students.error.message : tr("Qayta urinib ko‘ring.")} />
          ) : students.data?.users.length === 0 ? (
            <EmptyState icon={UsersRound} title={tr("O‘quvchi yo‘q")} description={tr("Bu sinfga hali faol o‘quvchi biriktirilmagan.")} />
          ) : (
            <div className="overflow-hidden rounded-xl border border-border">
              <Table>
                <TableHeader className="bg-muted/60">
                  <TableRow>
                    <TableHead>{tr("O‘quvchi")}</TableHead>
                    <TableHead>{tr("Login / kod")}</TableHead>
                    {isAdmin && <TableHead className="w-28 text-right">{tr("Amal")}</TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {students.data?.users.map((student) => (
                    <TableRow key={student.id} className="hover:bg-muted/60">
                      <TableCell>
                        <p className="font-semibold text-foreground">{student.fullName}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{student.status === "ACTIVE" ? tr("Faol akkaunt") : tr("Nofaol akkaunt")}</p>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{student.username && <><span className="font-mono">@{student.username}</span><br /></>}{student.studentCode ?? "—"}</TableCell>
                      {isAdmin && <TableCell className="text-right">
                        <Button size="sm" variant="outline" onClick={() => navigate(`/users?role=STUDENT&classId=${studentsClass?.id}&edit=${student.id}`)} className="gap-1.5 border-input text-primary">
                          <Pencil className="size-3.5" />{tr("Tahrirlash")}</Button>
                      </TableCell>}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
