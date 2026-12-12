import { isStrongPassword, passwordRequirement } from "../../shared/password-policy"
import { prefixedUsernameStarter } from "../../shared/school-codes"
import { useEffect, useState } from "react"
import { canDeleteAccount, canManageAccount } from "../../shared/admin-policy"
import { Award, Copy, Eye, EyeOff, KeyRound, LogOut, MoreHorizontal, Pencil, Plus, Search, Trash2, UserRound, UsersRound, WandSparkles } from "lucide-react"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useSearchParams } from "react-router-dom"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, ApiError } from "@/lib/api"
import { useDebouncedValue } from "@/lib/use-debounced-value"
import { roleLabels, staffPositionOptions, type References, type Role, type User, type UserStatus } from "@/types"

import { tr } from "../../shared/text"
type UserForm = {
  username: string
  fullName: string
  role: Role
  status: UserStatus
  classId: string | null
  studentCode: string
  position: string
  phone: string
  email: string
  subjectIds: string[]
  password: string
  birthDate: string
  pinfl: string
  country: string
  region: string
  district: string
  address: string
  institutionName: string
  bio: string
  futureGoal: string
}

const emptyForm: UserForm = {
  username: "",
  fullName: "",
  role: "STUDENT",
  status: "ACTIVE",
  classId: null,
  studentCode: "",
  position: "",
  phone: "",
  email: "",
  subjectIds: [],
  password: "",
  birthDate: "", pinfl: "", country: "", region: "", district: "", address: "", institutionName: "", bio: "", futureGoal: "",
}
const customPositionValue = "__CUSTOM__"

export function UsersPage() {
  const { user: currentUser, logout, refresh } = useAuth()
  const isAdmin = currentUser?.role === "ADMIN"
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState(() => (searchParams.get("search") ?? "").slice(0, 80))
  const [role, setRole] = useState(searchParams.get("role") === "STUDENT" ? "STUDENT" : "ALL")
  const [classId, setClassId] = useState(searchParams.get("classId") ?? "")
  const [temporaryOnly, setTemporaryOnly] = useState(searchParams.get("temporary") === "1")
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingChief, setEditingChief] = useState(false)
  const [editingAdmin, setEditingAdmin] = useState(false)
  const [form, setForm] = useState<UserForm>(emptyForm)
  const [credentials, setCredentials] = useState<{ username: string; password: string } | null>(null)
  const [passwordUser, setPasswordUser] = useState<User | null>(null)
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const debouncedSearch = useDebouncedValue(search)

  const users = useQuery({
    queryKey: ["users", debouncedSearch, role, classId, temporaryOnly, page],
    queryFn: () => api<{ users: User[]; page: number; pageSize: number; total: number }>(`/users?search=${encodeURIComponent(debouncedSearch)}&role=${role === "ALL" ? "" : role}&classId=${classId}${temporaryOnly ? "&temporary=1" : ""}&page=${page}`),
    placeholderData: keepPreviousData,
  })
  const refs = useQuery({ queryKey: ["references"], queryFn: () => api<References>("/references") })
  const schoolQuery = useQuery({ queryKey: ["school"], queryFn: () => api<{ school: { loginPrefix?: string } }>("/school"), enabled: isAdmin })
  const schoolPrefix = schoolQuery.data?.school?.loginPrefix ?? ""

  const save = useMutation({
    mutationFn: async () => {
      const { password, ...baseForm } = form
      const payload = {
        ...baseForm,
        classId: form.role === "STUDENT" ? form.classId : null,
        studentCode: form.role === "STUDENT" ? form.studentCode : null,
        position: form.role === "STAFF" || form.role === "COORDINATOR" ? (form.position.trim() || null) : null,
        subjectIds: form.role === "TEACHER" || form.role === "STAFF" ? form.subjectIds : [],
        ...(password ? { password } : {}),
      }
      return editingId
        ? api<{ temporaryPassword?: string }>(`/users/${editingId}`, { method: "PATCH", body: JSON.stringify(payload) })
        : api<{ userId: string; temporaryPassword: string }>("/users", { method: "POST", body: JSON.stringify(payload) })
    },
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["users"] })
      void queryClient.invalidateQueries({ queryKey: ["references"] })
      setOpen(false)
      toast.success(form.password ? tr("Profil va yangi parol saqlandi.") : editingId ? tr("Foydalanuvchi yangilandi.") : tr("Yangi akkaunt yaratildi."))
      if ((!editingId && result.temporaryPassword) || form.password) setCredentials({ username: form.username, password: result.temporaryPassword ?? form.password })
      if (editingId === currentUser?.id && form.password) {
        void logout().then(() => navigate("/login", { replace: true })).catch((error) => toast.error(error.message))
      } else if (editingId === currentUser?.id) {
        void refresh()
      }
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Foydalanuvchi saqlanmadi.")),
  })

  const resetPassword = useMutation({
    mutationFn: ({ user, password }: { user: User; password: string }) => api<{ message: string }>(`/users/${user.id}/reset-password`, { method: "POST", body: JSON.stringify({ password }) }).then((result) => ({ user, password, ...result })),
    onSuccess: ({ user, password, message }) => {
      setPasswordUser(null)
      setNewPassword("")
      setConfirmPassword("")
      toast.success(message)
      if (user.id === currentUser?.id) {
        void logout().finally(() => navigate("/login", { replace: true }))
      } else {
        setCredentials({ username: user.username, password })
      }
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Parol tiklanmadi.")),
  })

  const forceLogout = useMutation({
    mutationFn: (target: User) => api<{ message: string }>(`/users/${target.id}/logout`, { method: "POST" }),
    onSuccess: (result) => toast.success(result.message),
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Sessiyalar yopilmadi.")),
  })
  const removeUser = useMutation({
    mutationFn: (user: User) => api<{ message: string }>(`/users/${user.id}`, { method: "DELETE" }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["users"] })
      void queryClient.invalidateQueries({ queryKey: ["references"] })
      toast.success(result.message)
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Foydalanuvchi o‘chirilmadi.")),
  })

  function newUser() {
    setEditingChief(false); setEditingAdmin(false); setEditingId(null)
    const starter = prefixedUsernameStarter(schoolPrefix, "STUDENT")
    setForm({ ...emptyForm, username: starter })
    setOpen(true)
  }
  function editUser(user: User) {
    if (!currentUser || !canManageAccount(currentUser, user)) return
    setEditingChief(Boolean(user.isSuperAdmin))
    setEditingAdmin(user.role === "ADMIN")
    setEditingId(user.id)
    setForm({ username: user.username, fullName: user.fullName, role: user.role, status: user.status, classId: user.classId, studentCode: user.studentCode ?? "", position: user.position ?? "", phone: user.phone, email: user.email, subjectIds: user.subjectIds ?? [], password: "", birthDate: user.birthDate ?? "", pinfl: user.pinfl ?? "", country: user.country ?? "", region: user.region ?? "", district: user.district ?? "", address: user.address ?? "", institutionName: user.institutionName ?? "", bio: user.bio ?? "", futureGoal: user.futureGoal ?? "" })
    setOpen(true)
  }

  useEffect(() => {
    if (!isAdmin) {
      if (searchParams.has("edit")) setSearchParams({}, { replace: true })
      return
    }
    // Deep link from the teachers page: open the form for a new teacher.
    if (searchParams.get("new") === "TEACHER") {
      newUser()
      setForm({ ...emptyForm, role: "TEACHER" })
      setSearchParams({}, { replace: true })
      return
    }
    const requestedId = searchParams.get("edit")
    if (!requestedId || !users.data?.users.length) return
    const requestedUser = users.data.users.find((item) => item.id === requestedId)
    if (requestedUser) editUser(requestedUser)
    setSearchParams({}, { replace: true })
  }, [isAdmin, searchParams, setSearchParams, users.data?.users])

  const passwordIsValid = !form.password || isStrongPassword(form.password)
  const newPasswordIsValid = isStrongPassword(newPassword)
  const formInvalid = form.fullName.trim().length < 3
    || !/^[a-zA-Z0-9._-]{3,50}$/.test(form.username.trim())
    || !passwordIsValid
    || (form.role === "STUDENT" && (!form.classId || form.studentCode.trim().length < 2))
    || (form.role === "STAFF" && (!form.position.trim() || form.position === customPositionValue))
    || (form.role === "TEACHER" && form.subjectIds.length === 0)

  function userActions(user: User) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={tr("{fullName} uchun amallar", { fullName: user.fullName })}><MoreHorizontal className="size-4 text-muted-foreground" /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="bg-card border-border">
          {currentUser && canManageAccount(currentUser, user) && <DropdownMenuItem onSelect={() => editUser(user)}><Pencil className="size-4 mr-2" />{tr("Profil va loginni tahrirlash")}</DropdownMenuItem>}
          <DropdownMenuItem onSelect={() => navigate(`/achievements?userId=${user.id}`)}><Award className="size-4 mr-2" />{tr("XP boshqarish")}</DropdownMenuItem>
          {user.role === "STUDENT" && <DropdownMenuItem onSelect={() => navigate(`/portfolio?studentId=${user.id}`)}><UserRound className="size-4 mr-2" />{tr("Portfolioni ochish")}</DropdownMenuItem>}
          {currentUser && canManageAccount(currentUser, user) && <DropdownMenuItem onSelect={() => { setPasswordUser(user); setNewPassword(""); setConfirmPassword(""); setShowPassword(false) }}><KeyRound className="size-4 mr-2" />{tr("Parolni almashtirish")}</DropdownMenuItem>}
          {isAdmin && user.id !== currentUser?.id && <DropdownMenuItem onSelect={() => {
            if (window.confirm(tr("{fullName} barcha qurilmalardan chiqarilsinmi?", { fullName: user.fullName }))) forceLogout.mutate(user)
          }}><LogOut className="size-4 mr-2" />{tr("Barcha qurilmalardan chiqarish")}</DropdownMenuItem>}
          {currentUser && canDeleteAccount(currentUser, user) && <DropdownMenuItem className="text-red-600 dark:text-red-300 focus:text-red-700" onSelect={() => {
            if (window.confirm(tr("{fullName} akkauntini o‘chirishni tasdiqlaysizmi?", { fullName: user.fullName }))) removeUser.mutate(user)
          }}><Trash2 className="size-4 mr-2" />{tr("Foydalanuvchini o‘chirish")}</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  return (
    <>
      <PageHeader
        title={tr("Foydalanuvchilar")}
        description={isAdmin
          ? (currentUser?.isSuperAdmin
            ? tr("O‘quvchi, o‘qituvchi, maktab ma’muriyati, koordinator va administrator akkauntlarini boshqaring.")
            : tr("O‘quvchi, o‘qituvchi, koordinator va maktab ma’muriyati akkauntlarini boshqaring."))
          : tr("Akkauntlar va biriktirilgan ma’lumotlarni ko‘ring. Shaxsiy ma’lumot, login va parolni faqat administrator o‘zgartiradi.")}
        action={isAdmin ? (
          <Button onClick={newUser} className="bg-primary hover:bg-primary/90 text-primary-foreground">
            <Plus />{tr("Yangi foydalanuvchi")}</Button>
        ) : undefined}
      />

      <div className="mt-6 flex flex-col gap-3 rounded-lg border border-border bg-card p-4 sm:flex-row shadow-xs">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => { setSearch(event.target.value); setPage(1) }}
            placeholder={tr("Ism, login yoki o‘quvchi kodi…")}
            className="pl-9 bg-muted border-input"
          />
        </div>
        {temporaryOnly && (
          <button
            type="button"
            onClick={() => {
              setTemporaryOnly(false)
              setPage(1)
              const next = new URLSearchParams(searchParams)
              next.delete("temporary")
              setSearchParams(next, { replace: true })
            }}
            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-md border border-warning/40 bg-warning-soft px-3 text-[0.8125rem] font-semibold text-warning transition-colors hover:border-warning"
            aria-label={tr("Vaqtinchalik parol filtrini olib tashlash")}
          >{tr("Faqat vaqtinchalik parolda")}<span aria-hidden="true">×</span>
          </button>
        )}
        <Select value={role} onValueChange={(value) => { setRole(value); if (value !== "STUDENT") setClassId(""); setPage(1) }}>
          <SelectTrigger className="w-full sm:w-52 bg-muted border-input">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="bg-card">
            {["ALL", "ADMIN", "STAFF", "COORDINATOR", "TEACHER", "STUDENT"].map((value) => (
              <SelectItem key={value} value={value}>
                {value === "ALL" ? tr("Barcha rollar") : roleLabels[value as Role]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {role === "STUDENT" && (
          <Select value={classId || "ALL"} onValueChange={(value) => { setClassId(value === "ALL" ? "" : value); setPage(1) }}>
            <SelectTrigger className="w-full sm:w-52 bg-muted border-input">
              <SelectValue placeholder={tr("Barcha sinflar")} />
            </SelectTrigger>
            <SelectContent className="bg-card">
              <SelectItem value="ALL">{tr("Barcha sinflar")}</SelectItem>
              {refs.data?.classes.map((item) => <SelectItem key={item.id} value={item.id}>{tr(item.name)} · {item.track === "EXACT" ? tr("Aniq") : tr("Tabiiy")}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      </div>
      {users.data && users.data.total > users.data.pageSize && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>{tr("{total} ta foydalanuvchi · {page}-sahifa", { total: users.data.total, page: users.data.page })}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>{tr("Oldingi")}</Button>
            <Button size="sm" variant="outline" disabled={page * users.data.pageSize >= users.data.total} onClick={() => setPage((current) => current + 1)}>{tr("Keyingi")}</Button>
          </div>
        </div>
      )}

      <div className="mt-4 rounded-lg border border-border bg-card shadow-xs md:max-h-[720px] md:overflow-auto">
        {users.isLoading ? (
          <LoadingBlock />
        ) : users.isError ? (
          <EmptyState icon={UsersRound} title={tr("Foydalanuvchilar yuklanmadi")} description={users.error instanceof ApiError ? users.error.message : tr("Server bilan bog‘lanib bo‘lmadi.")} />
        ) : users.data?.users.length === 0 ? (
          <EmptyState icon={UsersRound} title={tr("Foydalanuvchi topilmadi")} description={tr("Qidiruvni o‘zgartiring yoki yangi akkaunt yarating.")} />
        ) : (
          <>
          <div className="divide-y divide-border md:hidden">
            {users.data?.users.map((user) => (
              <article key={user.id} className="p-4 transition-colors hover:bg-muted/60">
                <div className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-xs font-extrabold text-primary">
                    {initials(user.fullName)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-foreground">{user.fullName}</p>
                    <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{[user.username && `@${user.username}`, user.studentCode].filter(Boolean).join(" · ")}</p>
                  </div>
                  {userActions(user)}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 pl-[52px]">
                  <Badge variant="outline" className="border-border text-foreground">{user.isSuperAdmin ? tr("Super admin") : roleLabels[user.role]}</Badge>
                  <Badge variant={user.status === "ACTIVE" ? "secondary" : "destructive"} className={user.status === "ACTIVE" ? "border-emerald-500/25 bg-emerald-500/10 font-semibold text-emerald-700 dark:text-emerald-300" : ""}>
                    {user.status === "ACTIVE" ? tr("Faol") : tr("Nofaol")}
                  </Badge>
                  {(user.className || user.position) && <span className="text-[11px] font-semibold text-muted-foreground">{user.className ?? tr(user.position ?? "")}</span>}
                </div>
              </article>
            ))}
          </div>
          <div className="hidden md:block">
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-muted/60 border-b border-border">
              <TableRow>
                <TableHead className="pl-5 text-xs font-semibold text-muted-foreground">{tr("Foydalanuvchi")}</TableHead>
                <TableHead className="text-xs font-semibold text-muted-foreground">{tr("Rol")}</TableHead>
                <TableHead className="text-xs font-semibold text-muted-foreground">{tr("Sinf / lavozim")}</TableHead>
                <TableHead className="text-xs font-semibold text-muted-foreground">{tr("Holat")}</TableHead>
                <TableHead className="w-12" />
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-border">
              {users.data?.users.map((user) => (
                <TableRow key={user.id} className="hover:bg-muted/60 transition">
                  <TableCell className="pl-5 py-3.5">
                    <div className="flex items-center gap-3">
                      <span className="grid size-9 place-items-center rounded-full bg-secondary text-xs font-bold text-primary">
                        {initials(user.fullName)}
                      </span>
                      <div>
                        <p className="font-semibold text-sm text-foreground">{user.fullName}</p>
                        <p className="text-xs text-muted-foreground font-mono">{[user.username && `@${user.username}`, user.studentCode].filter(Boolean).join(" · ")}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell><Badge variant="outline" className="border-border text-foreground">{user.isSuperAdmin ? tr("Super admin") : roleLabels[user.role]}</Badge></TableCell>
                  <TableCell className="text-xs font-medium text-muted-foreground">{user.className ?? (user.position ? tr(user.position) : "—")}</TableCell>
                  <TableCell>
                    <Badge variant={user.status === "ACTIVE" ? "secondary" : "destructive"} className={user.status === "ACTIVE" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-semibold border-emerald-500/25" : ""}>
                      {user.status === "ACTIVE" ? tr("Faol") : tr("Nofaol")}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {userActions(user)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
          </>
        )}
      </div>

      {/* User Create/Edit Dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl bg-card">
          <DialogHeader>
            <DialogTitle className="text-primary">{editingId ? tr("Foydalanuvchini tahrirlash") : tr("Yangi foydalanuvchi")}</DialogTitle>
            <DialogDescription>{tr("Login orqali kiradi; ochiq registratsiya mavjud emas.")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label={tr("F.I.Sh.")} value={form.fullName} onChange={(value) => setForm({ ...form, fullName: value })} />
            <TextField label={tr("Login")} disabled={editingChief} value={form.username} onChange={(value) => setForm({ ...form, username: value })} />
            <SelectField
              label={tr("Rol")}
              disabled={editingChief || (editingAdmin && !currentUser?.isSuperAdmin)}
              value={form.role}
              onChange={(value) => {
                const nextRole = value as Role
                const prevDefault = prefixedUsernameStarter(schoolPrefix, form.role)
                const nextDefault = prefixedUsernameStarter(schoolPrefix, nextRole)
                const nextUsername = !editingId && nextDefault && (!form.username || form.username === prevDefault) ? nextDefault : form.username
                setForm({ ...form, role: nextRole, username: nextUsername, classId: nextRole === "STUDENT" ? form.classId : null })
              }}
              options={((currentUser?.isSuperAdmin || (editingId && form.role === "ADMIN")
                ? ["ADMIN", "STAFF", "COORDINATOR", "TEACHER", "STUDENT"]
                : ["STAFF", "COORDINATOR", "TEACHER", "STUDENT"]) as Role[]).map((value) => [value, roleLabels[value]])}
            />
            <div className="flex items-end">
              <label className="flex h-10 w-full items-center justify-between rounded-lg border border-input bg-muted px-3 text-xs font-semibold text-foreground">
                <span>{tr("Akkaunt faol")}</span>
                <Switch disabled={editingChief || (editingAdmin && !currentUser?.isSuperAdmin)} checked={form.status === "ACTIVE"} onCheckedChange={(checked) => setForm({ ...form, status: checked ? "ACTIVE" : "INACTIVE" })} />
              </label>
            </div>
            {form.role === "COORDINATOR" && (
              <div className="sm:col-span-2">
                <TextField label={tr("Koordinator lavozimi (ixtiyoriy)")} value={form.position} onChange={(value) => setForm({ ...form, position: value })} />
              </div>
            )}
            {form.role === "STUDENT" && (
              <>
                <SelectField label={tr("Sinf")} value={form.classId ?? "NONE"} onChange={(value) => setForm({ ...form, classId: value === "NONE" ? null : value })} options={[["NONE", tr("Sinfni tanlang")], ...(refs.data?.classes.filter((item) => item.isActive).map((item) => [item.id, `${tr(item.name)} · ${item.track === "EXACT" ? tr("Aniq") : tr("Tabiiy")}`]) ?? [])]} />
                <TextField label={tr("O‘quvchi kodi")} value={form.studentCode} onChange={(value) => setForm({ ...form, studentCode: value })} />
              </>
            )}
            {form.role === "STAFF" && (
              <>
                <SelectField
                  label={tr("Ma’muriyatdagi aniq lavozimi")}
                  value={staffPositionOptions.includes(form.position as typeof staffPositionOptions[number]) ? form.position : form.position ? "OTHER" : "NONE"}
                  onChange={(value) => setForm({ ...form, position: value === "NONE" ? "" : value === "OTHER" ? customPositionValue : value })}
                  options={[
                    ["NONE", tr("Lavozimni tanlang")],
                    ...staffPositionOptions.map((position) => [position, tr(position)]),
                    ["OTHER", tr("Boshqa lavozim")],
                  ]}
                />
                {(form.position === customPositionValue || (form.position && !staffPositionOptions.includes(form.position as typeof staffPositionOptions[number]))) && (
                  <TextField label={tr("Boshqa lavozim nomi")} value={form.position === customPositionValue ? "" : form.position} onChange={(value) => setForm({ ...form, position: value || customPositionValue })} />
                )}
              </>
            )}
            <TextField label={tr("Telefon")} value={form.phone} onChange={(value) => setForm({ ...form, phone: value })} />
            <TextField label={tr("Email (ixtiyoriy)")} type="email" value={form.email} onChange={(value) => setForm({ ...form, email: value })} />
            {([['birthDate', tr("Tug‘ilgan sana")], ['pinfl', tr("PINFL (14 raqam)")], ['country', tr("Davlat")], ['region', tr("Viloyat")], ['district', tr("Tuman")], ['address', tr("Manzil")], ['institutionName', tr("Ta’lim muassasasi")], ['bio', tr("Bio")], ['futureGoal', tr("Kelajak maqsadlari")]] as const).map(([key, label]) => (
              <TextField key={key} label={tr("{label} — ixtiyoriy", { label: label })} type={key === 'birthDate' ? 'date' : 'text'} value={form[key]} onChange={(value) => setForm({ ...form, [key]: value })} />
            ))}
            <div className="sm:col-span-2">
              <TextField label={editingId ? tr("Yangi vaqtinchalik parol (o‘zgartirmaslik uchun bo‘sh qoldiring)") : tr("Vaqtinchalik parol (bo‘sh qoldirilsa avtomatik yaratiladi)")} type="password" value={form.password} onChange={(value) => setForm({ ...form, password: value })} />
              {form.password && !passwordIsValid && <p className="mt-2 text-xs text-red-600 dark:text-red-300">{passwordRequirement}</p>}
            </div>
            {(form.role === "TEACHER" || form.role === "STAFF") && (
              <div className="sm:col-span-2">
                <Label className="text-xs">{form.role === "TEACHER" ? tr("Biriktirilgan fanlar") : tr("Biriktirilgan fanlar (ixtiyoriy)")}</Label>
                <div className="mt-2 grid gap-2 rounded-xl border border-border bg-muted/60 p-3 sm:grid-cols-2">
                  {refs.data?.subjects.filter((subject) => subject.isActive).map((subject) => (
                    <label key={subject.id} className="flex items-center gap-2 text-xs font-medium text-foreground">
                      <input type="checkbox" checked={form.subjectIds.includes(subject.id)} onChange={() => setForm({ ...form, subjectIds: form.subjectIds.includes(subject.id) ? form.subjectIds.filter((id) => id !== subject.id) : [...form.subjectIds, subject.id] })} />
                      {tr(subject.name)}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>{tr("Bekor qilish")}</Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending || formInvalid} className="bg-primary hover:bg-primary/90 text-primary-foreground">
              {save.isPending ? tr("Saqlanmoqda…") : tr("Saqlash")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(credentials)} onOpenChange={(value) => !value && setCredentials(null)}>
        <DialogContent className="bg-card">
          <DialogHeader>
            <DialogTitle className="text-primary">{tr("Kirish ma’lumotlari")}</DialogTitle>
            <DialogDescription>{tr("Parol faqat hozir ko‘rsatiladi. Uni foydalanuvchiga xavfsiz yuboring.")}</DialogDescription>
          </DialogHeader>
          {credentials && (
            <div className="rounded-xl border border-border bg-muted/60 p-4 font-mono text-xs space-y-1">
              <p>{tr("Login:")}{" "}<strong className="text-foreground">{credentials.username}</strong></p>
              <p>{tr("Parol:")}{" "}<strong className="text-foreground">{credentials.password}</strong></p>
            </div>
          )}
          <DialogFooter>
            <Button onClick={() => { if (credentials) void navigator.clipboard.writeText(`Login: ${credentials.username}\nParol: ${credentials.password}`); toast.success(tr("Nusxalandi.")) }} className="bg-primary hover:bg-primary/90 text-primary-foreground">
              <Copy />{tr("Nusxalash")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(passwordUser)} onOpenChange={(value) => { if (!value && !resetPassword.isPending) { setPasswordUser(null); setNewPassword(""); setConfirmPassword(""); setShowPassword(false) } }}>
        <DialogContent className="bg-card sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-primary"><KeyRound className="size-5" />{tr("Parolni almashtirish")}</DialogTitle>
            <DialogDescription>
              <strong className="text-foreground">{passwordUser?.fullName}</strong>{" "}{tr("uchun yangi parolni admin belgilaydi. Saqlangach foydalanuvchining eski sessiyalari yopiladi.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-xl border border-blue-500/25 bg-blue-500/10 p-3 text-xs text-blue-800 dark:text-blue-300">{tr("Login:")}{" "}<strong className="font-mono">@{passwordUser?.username}</strong>
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="admin-new-password" className="text-xs">{tr("Yangi parol")}</Label>
                <Button type="button" variant="ghost" size="sm" onClick={() => { const generated = generateStrongPassword(); setNewPassword(generated); setConfirmPassword(generated); setShowPassword(true) }} className="h-7 gap-1.5 px-2 text-[11px] text-primary">
                  <WandSparkles className="size-3.5" />{tr("Kuchli parol taklif qilish")}</Button>
              </div>
              <div className="relative">
                <Input id="admin-new-password" type={showPassword ? "text" : "password"} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" className="border-input bg-muted pr-10 font-mono" />
                <button type="button" onClick={() => setShowPassword((value) => !value)} className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-card" aria-label={showPassword ? tr("Parolni yashirish") : tr("Parolni ko‘rsatish")}>
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="admin-confirm-password" className="text-xs">{tr("Parolni takrorlang")}</Label>
              <Input id="admin-confirm-password" type={showPassword ? "text" : "password"} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" className="border-input bg-muted font-mono" />
            </div>
            <div className={`rounded-xl border p-3 text-[11px] leading-5 ${newPassword && newPasswordIsValid && newPassword === confirmPassword ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-border bg-muted/60 text-muted-foreground"}`}>
              {passwordRequirement} {confirmPassword && newPassword !== confirmPassword ? <span className="font-semibold text-red-600 dark:text-red-300">{tr("Parollar bir xil emas.")}</span> : null}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPasswordUser(null)} disabled={resetPassword.isPending}>{tr("Bekor qilish")}</Button>
            <Button onClick={() => passwordUser && resetPassword.mutate({ user: passwordUser, password: newPassword })} disabled={resetPassword.isPending || !newPasswordIsValid || newPassword !== confirmPassword} className="bg-primary text-primary-foreground hover:bg-primary/90">
              {resetPassword.isPending ? tr("Saqlanmoqda…") : tr("Yangi parolni saqlash")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function initials(name: string) { return name.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase() }
function generateStrongPassword() {
  // i18n-data: password alphabet
  const alphabet = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%_-"
  const bytes = crypto.getRandomValues(new Uint32Array(14))
  // i18n-data: a generated password, not text
  return `Aa7!${Array.from(bytes, (value) => alphabet[value % alphabet.length]).join("")}`
}
function TextField({ label, value, onChange, type = "text", disabled }: { label: string; value: string; onChange: (value: string) => void; type?: string; disabled?: boolean }) { return <div className="space-y-1.5"><Label className="text-xs">{label}</Label><Input disabled={disabled} type={type} value={value} onChange={(event) => onChange(event.target.value)} className="bg-muted border-input" /></div> }
function SelectField({ label, value, onChange, options, disabled }: { label: string; value: string; onChange: (value: string) => void; options: string[][]; disabled?: boolean }) { return <div className="space-y-1.5"><Label className="text-xs">{label}</Label><Select disabled={disabled} value={value} onValueChange={onChange}><SelectTrigger className="w-full bg-muted border-input"><SelectValue /></SelectTrigger><SelectContent className="bg-card">{options.map(([itemValue, labelText]) => <SelectItem key={itemValue} value={itemValue}>{labelText}</SelectItem>)}</SelectContent></Select></div> }
