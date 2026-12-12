import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRightLeft, Building2, CheckCircle2, GraduationCap, KeyRound, MapPin, PauseCircle, Pencil, PlayCircle, Plus, School, ShieldCheck, Sparkles, UsersRound } from 'lucide-react'
import { toast } from 'sonner'

import { useAuth } from '@/auth/auth-context'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { api, getErrorMessage } from '@/lib/api'
import { isStrongPassword, passwordRequirement } from '../../shared/password-policy'
import { normalizeLoginPrefix } from '../../shared/school-codes'
import { tr } from '../../shared/text'
import { PRIMARY_SCHOOL, switchActiveSchool } from './school-selector'

type ManagedSchool = {
  id: string
  name: string
  shortName: string
  loginPrefix: string
  region: string
  schemaName: string
  isPrimary: boolean
  academicYear: string
  directorName: string
  maintenanceEnabled: boolean
  classCount: number
  studentCount: number
  teacherCount: number
  staffCount: number
  adminCount: number
  adminUsernames: string[]
  createdAt: string
}

type SuperAdminItem = { id: string; username: string; full_name: string }

// i18n-data: administrative region names stored verbatim in the database.
const REGIONS = [
  'Andijon viloyati',
  'Buxoro viloyati',
  'Farg‘ona viloyati',
  'Jizzax viloyati',
  'Xorazm viloyati',
  'Namangan viloyati',
  'Navoiy viloyati',
  'Qashqadaryo viloyati',
  'Qoraqalpog‘iston Respublikasi',
  'Samarqand viloyati',
  'Sirdaryo viloyati',
  'Surxondaryo viloyati',
  'Toshkent viloyati',
  'Toshkent shahri',
]

function generateStrongPassword() {
  // i18n-data: ASCII password generator prefixes.
  const words = ['Intil', 'Bilim', 'Maktab', 'Zakovat', 'Kelajak', 'Yulduz']
  const tail = 'abcdefghkmnpqrstuvwxyz'
  const array = new Uint32Array(4)
  crypto.getRandomValues(array)
  const word = words[array[0] % words.length]
  const digits = String(1000 + (array[1] % 9000))
  const suffix = tail[array[2] % tail.length] + tail[array[3] % tail.length].toUpperCase()
  return `${word}!${digits}${suffix}`
}

export function SchoolsManagement() {
  const { user } = useAuth()
  const client = useQueryClient()
  const isGlobal = Boolean(user?.isGlobalAdmin)
  const isChief = user?.username === 'admin'
  const activeSchoolId = user?.schoolId || PRIMARY_SCHOOL

  const schoolsQuery = useQuery({
    queryKey: ['managed-schools'],
    queryFn: () => api<{ schools: ManagedSchool[] }>('/schools/manage'),
    enabled: isGlobal,
  })
  const superAdminsQuery = useQuery({
    queryKey: ['super-admins'],
    queryFn: () => api<{ users: SuperAdminItem[] }>('/schools/super-admins'),
    enabled: isGlobal && isChief,
  })

  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState('')
  const [shortName, setShortName] = useState('')
  const [loginPrefix, setLoginPrefix] = useState('')
  const [region, setRegion] = useState('')
  const [directorName, setDirectorName] = useState('')
  const [adminName, setAdminName] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [createdSchool, setCreatedSchool] = useState<{ id: string; name: string; username: string; password: string } | null>(null)

  const [editing, setEditing] = useState<ManagedSchool | null>(null)
  const [editName, setEditName] = useState('')
  const [editShortName, setEditShortName] = useState('')
  const [editLoginPrefix, setEditLoginPrefix] = useState('')
  const [editRegion, setEditRegion] = useState('')
  const [editDirector, setEditDirector] = useState('')
  const [editAcademicYear, setEditAcademicYear] = useState('')
  const [editMaintenance, setEditMaintenance] = useState(false)

  const [superFullName, setSuperFullName] = useState('')
  const [superUsername, setSuperUsername] = useState('')
  const [superPassword, setSuperPassword] = useState('')

  const createSchool = useMutation({
    mutationFn: () => api<{ id: string; name: string }>('/schools/manage', {
      method: 'POST',
      body: JSON.stringify({
        name: name.trim(),
        ...(shortName.trim() ? { shortName: shortName.trim() } : {}),
        loginPrefix: normalizeLoginPrefix(loginPrefix),
        region: region.trim(),
        directorName: directorName.trim(),
        adminName: adminName.trim(),
        adminUsername: username.trim(),
        password,
      }),
    }),
    onSuccess: (created) => {
      setCreatedSchool({ id: created.id, name: created.name, username: username.trim().toLowerCase(), password })
      setName(''); setShortName(''); setLoginPrefix(''); setRegion(''); setDirectorName(''); setAdminName(''); setUsername(''); setPassword('')
      setCreateOpen(false)
      void client.invalidateQueries({ queryKey: ['managed-schools'] })
      void client.invalidateQueries({ queryKey: ['school-directory'] })
      toast.success(tr('Yangi maktab muvaffaqiyatli qo‘shildi.'))
    },
    onError: (error) => toast.error(getErrorMessage(error, tr('Maktab yaratilmadi.'))),
  })

  const updateSchool = useMutation({
    mutationFn: () => api<{ message: string }>(`/schools/manage/${editing!.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        name: editName.trim(),
        shortName: editShortName.trim(),
        loginPrefix: normalizeLoginPrefix(editLoginPrefix),
        region: editRegion.trim(),
        directorName: editDirector.trim(),
        academicYear: editAcademicYear.trim(),
        maintenanceEnabled: editMaintenance,
      }),
    }),
    onSuccess: (result) => {
      setEditing(null)
      void client.invalidateQueries({ queryKey: ['managed-schools'] })
      void client.invalidateQueries({ queryKey: ['school-directory'] })
      void client.invalidateQueries({ queryKey: ['school'] })
      toast.success(result.message)
    },
    onError: (error) => toast.error(getErrorMessage(error, tr('Ma’lumotlar saqlanmadi.'))),
  })

  const createSuperAdmin = useMutation({
    mutationFn: () => api('/schools/super-admins', {
      method: 'POST',
      body: JSON.stringify({ username: superUsername.trim(), fullName: superFullName.trim(), password: superPassword }),
    }),
    onSuccess: () => {
      setSuperFullName(''); setSuperUsername(''); setSuperPassword('')
      void client.invalidateQueries({ queryKey: ['super-admins'] })
      toast.success(tr('Super admin yaratildi.'))
    },
    onError: (error) => toast.error(getErrorMessage(error, tr('Super admin yaratilmadi.'))),
  })

  const maintenance = useMutation({
    mutationFn: (enabled: boolean) => api<{ message: string }>('/admin/maintenance', {
      method: 'PATCH',
      body: JSON.stringify({ enabled, global: true, message: tr('Platformada rejalashtirilgan texnik ishlar olib borilmoqda.') }),
    }),
    onSuccess: (result) => {
      void client.invalidateQueries({ queryKey: ['managed-schools'] })
      toast.success(result.message)
    },
    onError: (error) => toast.error(getErrorMessage(error, tr('Texnik rejimni o‘zgartirib bo‘lmadi.'))),
  })

  if (!isGlobal) return null

  const schools = schoolsQuery.data?.schools ?? []
  const totalStudents = schools.reduce((sum, item) => sum + item.studentCount, 0)
  const totalTeachers = schools.reduce((sum, item) => sum + item.teacherCount, 0)
  const activeSchool = schools.find((item) => item.id === activeSchoolId)

  function openEdit(school: ManagedSchool) {
    setEditing(school)
    setEditName(school.name)
    setEditShortName(school.shortName || school.name)
    setEditLoginPrefix(school.loginPrefix || '')
    setEditRegion(school.region || '')
    setEditDirector(school.directorName || '')
    setEditAcademicYear(school.academicYear || '2026–2027')
    setEditMaintenance(school.maintenanceEnabled)
  }

  return (
    <section className="mt-6 space-y-5">
      <Card className="rounded-lg border-primary/25 bg-card shadow-xs">
        <CardHeader className="flex flex-col gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              <Building2 className="size-5 text-primary" />
              {tr('Ko‘p maktab boshqaruvi')}
              <Badge variant="outline" className="border-primary/30 text-primary">
                {schools.length}
              </Badge>
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              {tr('Har bir maktab alohida ma’lumotlar bazasi sxemasida ishlaydi. Bu yerdan yangi maktab qo‘shishingiz va maktablar o‘rtasida o‘tishingiz mumkin.')}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {activeSchoolId !== PRIMARY_SCHOOL && (
              <Button variant="outline" size="sm" onClick={() => switchActiveSchool(PRIMARY_SCHOOL, '/school')}>
                {tr('Asosiy maktabga qaytish')}
              </Button>
            )}
            <Button size="sm" onClick={() => { setCreatedSchool(null); setCreateOpen(true) }}>
              <Plus />
              {tr('Yangi maktab qo‘shish')}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-5 pt-5">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-border/70 bg-muted/40 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tr('Jami maktablar')}</p>
              <p className="mt-1 text-2xl font-extrabold text-foreground">{schools.length}</p>
            </div>
            <div className="rounded-lg border border-border/70 bg-muted/40 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tr('Jami o‘quvchilar')}</p>
              <p className="mt-1 text-2xl font-extrabold text-foreground">{totalStudents}</p>
            </div>
            <div className="rounded-lg border border-border/70 bg-muted/40 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tr('Jami o‘qituvchilar')}</p>
              <p className="mt-1 text-2xl font-extrabold text-foreground">{totalTeachers}</p>
            </div>
            <div className="rounded-lg border border-primary/25 bg-primary/5 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-primary">{tr('Hozirgi faol maktab')}</p>
              <p className="mt-1 truncate text-sm font-bold text-foreground">{activeSchool?.name ?? tr('Yuklanmoqda…')}</p>
            </div>
          </div>

          {createdSchool && (
            <div className="flex flex-col gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1 text-xs">
                <p className="flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="size-4" />
                  {tr('Yangi maktab tayyor: {name}', { name: createdSchool.name })}
                </p>
                <p className="text-muted-foreground">
                  {tr('Maktab administratori logini:')} <code className="font-mono font-semibold text-foreground">{createdSchool.username}</code> · {tr('Vaqtinchalik parol:')} <code className="font-mono font-semibold text-foreground">{createdSchool.password}</code>
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => switchActiveSchool(createdSchool.id, '/school')}>
                <ArrowRightLeft className="size-3.5" />
                {tr('Shu maktabga kirish')}
              </Button>
            </div>
          )}

          {schoolsQuery.isError ? (
            <p role="alert" className="text-sm text-destructive">{getErrorMessage(schoolsQuery.error, tr('So‘rov bajarilmadi. Qayta urinib ko‘ring.'))}</p>
          ) : schoolsQuery.isLoading ? (
            <p className="text-sm text-muted-foreground">{tr('Yuklanmoqda…')}</p>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {schools.map((school) => {
                const isActive = school.id === activeSchoolId
                return (
                  <div
                    key={school.id}
                    className={`flex flex-col justify-between gap-4 rounded-lg border p-4 transition-colors ${isActive ? 'border-primary bg-primary/[0.03]' : 'border-border bg-card'}`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-bold text-foreground">{school.name}</h3>
                          {school.shortName && school.shortName !== school.name && (
                            <p className="text-xs text-muted-foreground">{school.shortName}</p>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {school.isPrimary && <Badge variant="secondary">{tr('Asosiy')}</Badge>}
                          {isActive && <Badge className="bg-primary text-primary-foreground">{tr('Faol oyna')}</Badge>}
                          {school.maintenanceEnabled && (
                            <Badge variant="outline" className="border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300">
                              {tr('Texnik rejim')}
                            </Badge>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <MapPin className="size-3.5" />
                          {school.region || tr('Hudud ko‘rsatilmagan')}
                        </span>
                        {school.academicYear && <span>{school.academicYear}</span>}
                      </div>

                      <div className="grid grid-cols-3 gap-2 rounded-md border border-border/60 bg-muted/30 p-2.5 text-center text-xs">
                        <div>
                          <span className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground"><School className="size-3" />{tr('Sinflar')}</span>
                          <strong className="text-sm text-foreground">{school.classCount}</strong>
                        </div>
                        <div>
                          <span className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground"><UsersRound className="size-3" />{tr('O‘quvchilar')}</span>
                          <strong className="text-sm text-foreground">{school.studentCount}</strong>
                        </div>
                        <div>
                          <span className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground"><GraduationCap className="size-3" />{tr('Ustozlar')}</span>
                          <strong className="text-sm text-foreground">{school.teacherCount}</strong>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span>{tr('Adminlar:')}</span>
                        {school.adminUsernames.length > 0 ? school.adminUsernames.map((loginName) => (
                          <code key={loginName} className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">@{loginName}</code>
                        )) : <span>—</span>}
                        {school.loginPrefix && (
                          <span className="ml-auto font-mono text-[11px] text-primary">{`${school.loginPrefix}_*`}</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                      <Button
                        size="sm"
                        variant={isActive ? 'secondary' : 'default'}
                        disabled={isActive}
                        onClick={() => switchActiveSchool(school.id, '/school')}
                      >
                        <ArrowRightLeft className="size-3.5" />
                        {isActive ? tr('Tanlangan') : tr('Shu maktabga kirish')}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openEdit(school)}>
                        <Pencil className="size-3.5" />
                        {tr('Tahrirlash')}
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
            <p className="text-xs text-muted-foreground">{tr('Barcha maktablar uchun global texnik rejim boshqaruvi')}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" className="border-amber-500/30 text-amber-800 dark:text-amber-300" disabled={maintenance.isPending} onClick={() => maintenance.mutate(true)}>
                <PauseCircle className="size-4" />
                {tr('Barcha maktablarni to‘xtatish')}
              </Button>
              <Button variant="outline" size="sm" className="border-emerald-500/30 text-emerald-700 dark:text-emerald-300" disabled={maintenance.isPending} onClick={() => maintenance.mutate(false)}>
                <PlayCircle className="size-4" />
                {tr('Barcha maktablarni ishga tushirish')}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {isChief && (
        <Card className="rounded-lg border-border bg-card shadow-xs">
          <CardHeader className="border-b border-border/70 pb-4">
            <CardTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              <ShieldCheck className="size-5 text-primary" />
              {tr('Maktablar va super adminlar')}
            </CardTitle>
            <CardDescription className="text-xs">
              {tr('Super adminlar barcha maktablarni boshqara oladi va yangi maktab qo‘shishi mumkin.')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            {superAdminsQuery.data?.users && superAdminsQuery.data.users.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {superAdminsQuery.data.users.map((item) => (
                  <Badge key={item.id} variant="outline" className="gap-1.5 py-1 text-xs">
                    <span className="font-mono">@{item.username}</span>
                    <span className="text-muted-foreground">· {item.full_name}</span>
                  </Badge>
                ))}
              </div>
            )}
            <form
              className="grid gap-3 sm:grid-cols-3"
              onSubmit={(event) => {
                event.preventDefault()
                createSuperAdmin.mutate()
              }}
            >
              <div className="space-y-1.5">
                <Label className="text-xs">{tr('To‘liq ism')}</Label>
                <Input required minLength={3} maxLength={120} value={superFullName} onChange={(event) => setSuperFullName(event.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">{tr('Login')}</Label>
                <Input required minLength={3} maxLength={50} pattern="[A-Za-z0-9._\-]+" autoComplete="off" value={superUsername} onChange={(event) => setSuperUsername(event.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">{tr('Parol')}</Label>
                <Input required type="password" autoComplete="new-password" value={superPassword} onChange={(event) => setSuperPassword(event.target.value)} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-3">
                <small className="text-xs text-muted-foreground">{passwordRequirement}</small>
                <Button type="submit" size="sm" disabled={createSuperAdmin.isPending || !isStrongPassword(superPassword)}>
                  <KeyRound className="size-3.5" />
                  {createSuperAdmin.isPending ? tr('Saqlanmoqda…') : tr('Super admin yaratish')}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{tr('Yangi maktab qo‘shish')}</DialogTitle>
            <DialogDescription>
              {tr('Yangi maktab uchun alohida baza sxemasi va boshlang‘ich administrator hisobi yaratiladi.')}
            </DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-3.5 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault()
              createSchool.mutate()
            }}
          >
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">{tr('Maktab nomi')}</Label>
              <Input required minLength={3} maxLength={160} placeholder={tr('Masalan: Buloqboshi tumani IM')} value={name} onChange={(event) => setName(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr('Qisqa nomi')}</Label>
              <Input maxLength={80} placeholder={tr('Ixtiyoriy')} value={shortName} onChange={(event) => setShortName(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr('Login prefiksi')}</Label>
              <Input
                maxLength={16}
                placeholder="47"
                autoComplete="off"
                value={loginPrefix}
                onChange={(event) => {
                  const next = normalizeLoginPrefix(event.target.value)
                  const previous = normalizeLoginPrefix(loginPrefix)
                  setLoginPrefix(next)
                  if (!username || username === `${previous}_admin`) {
                    setUsername(next ? `${next}_admin` : '')
                  }
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr('Viloyat / hudud')}</Label>
              <Input list="uzbekistan-regions" maxLength={80} placeholder={tr('Masalan: Andijon viloyati')} value={region} onChange={(event) => setRegion(event.target.value)} />
              <datalist id="uzbekistan-regions">
                {REGIONS.map((item) => <option key={item} value={item} />)}
              </datalist>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr('Direktor F.I.Sh.')}</Label>
              <Input maxLength={120} placeholder={tr('Ixtiyoriy')} value={directorName} onChange={(event) => setDirectorName(event.target.value)} />
            </div>
            <div className="space-y-1.5 sm:col-span-2 border-t border-border/60 pt-2">
              <p className="text-xs font-semibold text-foreground">{tr('Maktab administratori hisobi')}</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr('To‘liq ism')}</Label>
              <Input required minLength={3} maxLength={120} value={adminName} onChange={(event) => setAdminName(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr('Maktab administratori logini')}</Label>
              <Input required minLength={3} maxLength={50} pattern="[A-Za-z0-9._\-]+" autoComplete="off" placeholder="maktab.admin" value={username} onChange={(event) => setUsername(event.target.value)} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs">{tr('Maktab administratori paroli')}</Label>
                <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs text-primary" onClick={() => setPassword(generateStrongPassword())}>
                  <Sparkles className="size-3" />
                  {tr('Parol yaratish')}
                </Button>
              </div>
              <Input required type="text" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
              <p className="text-[11px] text-muted-foreground">{passwordRequirement}</p>
            </div>
            <DialogFooter className="sm:col-span-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>{tr('Bekor qilish')}</Button>
              <Button type="submit" disabled={createSchool.isPending || !isStrongPassword(password)}>
                {createSchool.isPending ? tr('Saqlanmoqda…') : tr('Maktab qo‘shish')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => { if (!open) setEditing(null) }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{tr('Maktabni tahrirlash')}</DialogTitle>
            <DialogDescription>{editing?.name}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-3.5 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault()
              updateSchool.mutate()
            }}
          >
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">{tr('Maktab nomi')}</Label>
              <Input required minLength={3} maxLength={160} value={editName} onChange={(event) => setEditName(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr('Qisqa nomi')}</Label>
              <Input required minLength={2} maxLength={80} value={editShortName} onChange={(event) => setEditShortName(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr('Login prefiksi')}</Label>
              <Input maxLength={16} placeholder="47" value={editLoginPrefix} onChange={(event) => setEditLoginPrefix(normalizeLoginPrefix(event.target.value))} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">{tr('Viloyat / hudud')}</Label>
              <Input list="uzbekistan-regions-edit" maxLength={80} value={editRegion} onChange={(event) => setEditRegion(event.target.value)} />
              <datalist id="uzbekistan-regions-edit">
                {REGIONS.map((item) => <option key={item} value={item} />)}
              </datalist>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr('Direktor F.I.Sh.')}</Label>
              <Input maxLength={120} value={editDirector} onChange={(event) => setEditDirector(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr('O‘quv yili')}</Label>
              <Input required minLength={4} value={editAcademicYear} onChange={(event) => setEditAcademicYear(event.target.value)} />
            </div>
            <label className="flex items-center justify-between gap-4 rounded-lg border border-border bg-muted/40 p-3 sm:col-span-2">
              <div>
                <span className="block text-xs font-bold text-foreground">{tr('Texnik rejim')}</span>
                <span className="block text-[11px] text-muted-foreground">{tr('Yoqilsa ushbu maktabning adminlardan boshqa foydalanuvchilari vaqtincha kira olmaydi.')}</span>
              </div>
              <Switch checked={editMaintenance} onCheckedChange={setEditMaintenance} />
            </label>
            <DialogFooter className="sm:col-span-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>{tr('Bekor qilish')}</Button>
              <Button type="submit" disabled={updateSchool.isPending}>
                {updateSchool.isPending ? tr('Saqlanmoqda…') : tr('Saqlash')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  )
}
