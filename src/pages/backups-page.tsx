import { useState } from "react"
import { AlertTriangle, DatabaseBackup, Download, FileUp, HardDriveDownload, ShieldCheck } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useTranslation } from "@/i18n/language-context"
import type { Language } from "@/i18n/types"
import { api, downloadOperationalExport, getErrorMessage } from "@/lib/api"
import { downloadRecoveryBackup, restoreBackupFile } from "@/lib/recovery-client"
import { useAuth } from "@/auth/auth-context"
import { formatDateTimeValue } from "@/lib/format"

import { tr } from "../../shared/text"
type Backup = { id: string; status: "REQUESTED" | "COMPLETED" | "FAILED" | "NEEDS_CONFIGURATION"; requestedBy: string; providerReference: string | null; message: string; createdAt: string; completedAt: string | null }

export function BackupsPage() {
  const { user } = useAuth()
  const isAdmin = user?.role === "ADMIN"
  const { language } = useTranslation()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ["backups"], queryFn: () => api<{ mode?: "SERVER" | "NETLIFY"; automaticBackups: boolean; latestCopy?: { file: string; size: number; createdAt: string } | null; backups: Backup[] }>("/backups") })
  const [restoreFile, setRestoreFile] = useState<File | null>(null)
  const [backupPassword,setBackupPassword]=useState("")
  const [verifyOnly,setVerifyOnly]=useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [restoreOpen, setRestoreOpen] = useState(false)
  const [confirmation, setConfirmation] = useState("")
  const [currentPassword, setCurrentPassword] = useState("")
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  const [recoveryPassword, setRecoveryPassword] = useState("")
  const [recoveryDownloading, setRecoveryDownloading] = useState(false)

  const snapshot = useMutation({
    mutationFn: () => api<{ status: string; message: string }>("/backups", { method: "POST" }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ["backups"] })
      if (result.status === "NEEDS_CONFIGURATION") toast.warning(result.message)
      else toast.success(result.message)
    },
    onError: (error) => toast.error(getErrorMessage(error, tr("Backup yaratilmadi."))),
  })

  const restore = useMutation({
    mutationFn: () => { if (!restoreFile) throw new Error(tr("Backup tanlanmagan.")); return restoreBackupFile(restoreFile, currentPassword, confirmation, setUploadProgress, backupPassword, verifyOnly) },
    onSuccess: (result) => {
      toast.success(result.message)
      setRestoreOpen(false)
      setCurrentPassword("")
      setConfirmation("")
      if(!verifyOnly)window.setTimeout(() => window.location.assign("/login"), 900)
      else void queryClient.invalidateQueries({queryKey:["verified-backups"]})
    },
    onError: (error) => toast.error(getErrorMessage(error, tr("Backup tiklanmadi."))),
  })

  async function download() {
    try {
      await downloadOperationalExport()
      toast.success(tr("Operatsion eksport yuklandi."))
    } catch (error) {
      toast.error(getErrorMessage(error, tr("Eksport yuklanmadi.")))
    }
  }

  async function downloadRecovery() {
    setRecoveryDownloading(true)
    try {
      await downloadRecoveryBackup(recoveryPassword,backupPassword)
      toast.success(tr("Tiklash backupi yuklandi. Uni xavfsiz joyda saqlang."))
      setRecoveryOpen(false)
      setRecoveryPassword("")
    } catch (error) {
      toast.error(getErrorMessage(error, tr("Tiklash backupi yuklanmadi.")))
    } finally {
      setRecoveryDownloading(false)
    }
  }

  async function chooseRestoreFile(file: File | undefined) {
    if (!file) return
    if (!file.size || file.size > 128 * 1024 * 1024) {
      toast.error("Backup bo‘sh bo‘lmasligi va 128 MB dan oshmasligi kerak.")
      return
    }
    try {
      const magic = new Uint8Array(await file.slice(0, 2).arrayBuffer())
      if (!(magic[0] === 31 && magic[1] === 139) && !file.name.endsWith('.json') && !file.name.endsWith('.intil')) throw new Error('format')
      setRestoreFile(file)
      setConfirmation("")
      setCurrentPassword("")
      toast.success(tr("Backup tanlandi. Tarkibi tiklashdan oldin serverda tekshiriladi."))
    } catch {
      setRestoreFile(null)
      toast.error("Bu INTILSCHOOL tiklash backupi emas yoki fayl buzilgan.")
    }
  }

  return (
    <>
      <PageHeader
        title={tr("Backup va eksport")}
        description={tr("Ma’lumotlar bazasi avtomatik snapshotlari va operatsion JSON nusxalari.")}
        action={user?.isGlobalAdmin && user.schoolId === "00000000-0000-4000-8000-000000000001" ? (
          <Button onClick={() => snapshot.mutate()} disabled={snapshot.isPending} className="bg-primary hover:bg-primary/90 text-primary-foreground">
            <DatabaseBackup />{snapshot.isPending ? tr("Yaratilmoqda…") : tr("Hozir zaxira nusxa olish")}
          </Button>
        ) : undefined}
      />

      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <Card className="rounded-lg border border-border bg-card shadow-xs">
          <CardHeader className="py-4 border-b border-border/70">
            <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
              <ShieldCheck className={`size-5 ${query.data?.automaticBackups ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"}`} />{tr("Avtomatik himoya")}</CardTitle>
            <CardDescription className="text-xs">
              {automaticDescription(query.data, language)}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            <Badge variant={query.data?.automaticBackups ? "secondary" : "outline"} className={query.data?.automaticBackups ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25" : ""}>
              {query.data?.automaticBackups ? tr("Faol") : tr("Sozlash kerak")}
            </Badge>
          </CardContent>
        </Card>

        <Card className="rounded-lg border border-border bg-card shadow-xs">
          <CardHeader className="py-4 border-b border-border/70">
            <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
              <HardDriveDownload className="size-5 text-primary" />{tr("Operatsion JSON eksport")}</CardTitle>
            <CardDescription className="text-xs">{tr("Maktab, foydalanuvchilar, sinf, fan va dars jadvali ma’lumotlari arxivi.")}</CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            {isAdmin ? <Button variant="outline" onClick={() => void download()} className="text-xs font-semibold border-input text-primary">
              <Download />{tr("Eksportni yuklash")}</Button> : <p className="text-xs text-muted-foreground">{tr("Eksport faqat administrator uchun.")}</p>}
          </CardContent>
        </Card>

        <Card className="rounded-lg border border-amber-500/25 bg-amber-500/10 shadow-xs">
          <CardHeader className="py-4 border-b border-amber-500/25">
            <CardTitle className="text-sm font-bold text-foreground flex items-center gap-2">
              <DatabaseBackup className="size-5 text-amber-700 dark:text-amber-300" />{tr("Tiklash backupi")}</CardTitle>
            <CardDescription className="text-xs">{tr("Ma’lumotlar va rasmlarni saqlaydigan parol bilan shifrlangan backup (.intil). Ochilgan hajmi 128 MB gacha; faylni xavfsiz joyda saqlang.")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 pt-4">
            {isAdmin ? <>
            <Button variant="outline" onClick={() => setRecoveryOpen(true)} className="w-full text-xs font-semibold border-amber-500/25 text-amber-900 dark:text-amber-200 hover:bg-amber-500/15">
              <Download />{tr("Tiklash backupini yuklash")}</Button>
            {(user?.isSuperAdmin || (user?.role === "ADMIN" && user.schoolId && user.schoolId !== "00000000-0000-4000-8000-000000000001")) ? <>
            <Label htmlFor="restore-file" className="flex h-9 cursor-pointer items-center justify-center gap-2 rounded-md border border-input bg-card px-3 text-xs font-semibold text-primary hover:bg-muted">
              <FileUp className="size-4" />{tr("Backup tanlash")}</Label>
            <input
              id="restore-file"
              type="file"
              accept="application/json,application/gzip,.json,.gz,.intil"
              className="sr-only"
              onChange={(event) => {
                void chooseRestoreFile(event.target.files?.[0])
                // Permit choosing the same backup again after correcting an error.
                event.target.value = ""
              }}
            />
            <Button variant="outline" disabled={!restoreFile} onClick={()=>{setVerifyOnly(true);setConfirmation("TIKLASH");setRestoreOpen(true)}}>{tr("Backup tiklanishini tekshirish")}</Button>
            {restoreFile && <p className="truncate text-[11px] text-amber-800 dark:text-amber-300" title={restoreFile.name}>{restoreFile.name}</p>}
            <Button variant="destructive" size="sm" disabled={!restoreFile || !(user?.isSuperAdmin || (user?.role === "ADMIN" && user.schoolId && user.schoolId !== "00000000-0000-4000-8000-000000000001"))} onClick={() => {setVerifyOnly(false);setRestoreOpen(true)}} className="w-full text-xs">
              <AlertTriangle />{tr("Backupni tiklash")}</Button>
            </> : <p className="text-xs text-muted-foreground">{tr("Butun bazani tiklashni faqat admin loginli bosh admin bajaradi.")}</p>}
            </> : <p className="text-xs leading-5 text-amber-800 dark:text-amber-300">{tr("Tiklash fayli va login hashlariga faqat administrator kira oladi.")}</p>}
          </CardContent>
        </Card>
      </div>

      <div className="mt-5 overflow-hidden rounded-lg border border-border bg-card shadow-xs">
        {query.isError ? (
          <EmptyState icon={DatabaseBackup} title={tr("Backup holati yuklanmadi")} description={getErrorMessage(query.error, tr("Qayta urinib ko‘ring."))} />
        ) : query.isLoading ? (
          <LoadingBlock />
        ) : query.data?.backups.length === 0 ? (
          <EmptyState icon={DatabaseBackup} title={tr("Qo‘lda backup so‘ralmagan")} description={tr("Snapshot yoki operatsion eksport yaratishingiz mumkin.")} />
        ) : (
          <Table>
            <TableHeader className="bg-muted/60 border-b border-border">
              <TableRow>
                <TableHead className="pl-5 text-xs font-semibold text-muted-foreground">{tr("Vaqt")}</TableHead>
                <TableHead className="text-xs font-semibold text-muted-foreground">{tr("So‘ragan admin")}</TableHead>
                <TableHead className="text-xs font-semibold text-muted-foreground">{tr("Holat")}</TableHead>
                <TableHead className="text-xs font-semibold text-muted-foreground">{tr("Izoh")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-border">
              {query.data?.backups.map((item) => (
                <TableRow key={item.id} className="hover:bg-muted/60 transition">
                  <TableCell className="pl-5 py-3.5 text-xs font-mono text-muted-foreground">
                    {formatDateTimeValue(item.createdAt, language)}
                  </TableCell>
                  <TableCell className="font-mono text-xs font-semibold text-foreground">@{item.requestedBy}</TableCell>
                  <TableCell><Status status={item.status} /></TableCell>
                  <TableCell className="max-w-md truncate text-xs text-muted-foreground">{item.message || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <Dialog open={restoreOpen} onOpenChange={(open) => { if (restore.isPending) return; setRestoreOpen(open); if (!open) { setConfirmation(""); setCurrentPassword("") } }}>
        <DialogContent className="bg-card sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-700 dark:text-red-300"><AlertTriangle className="size-5" />{verifyOnly?tr("Backupni tekshirish"):tr("Backupni tiklash")}</DialogTitle>
            <DialogDescription>{verifyOnly?tr("Fayl tiklash transactionida tekshiriladi va barcha o‘zgarishlar bekor qilinadi. Joriy ma’lumotlar saqlanadi."):tr("Bu amal joriy ma’lumotlarni tanlangan backup holatiga qaytaradi.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-900 dark:text-red-200">
            <p><strong>{tr("Fayl:")}</strong> {restoreFile?.name}</p>
            <p><strong>{tr("Hajm:")}</strong> {restoreFile ? `${(restoreFile.size / 1024 / 1024).toFixed(2)} MB` : "—"}</p>
            {restore.isPending && <p>{tr("Yuklandi: {uploadProgress}% · tekshirish va tiklash tugashini kuting.", { uploadProgress: uploadProgress })}</p>}
            <p className="text-xs">{tr("Xavfsizlik uchun barcha faol sessiyalar yopiladi. Tiklangach backup yaratilgan vaqtdagi admin login bilan qayta kirasiz.")}</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="restore-confirmation">{tr("Tasdiqlash uchun")}{" "}<strong>TIKLASH</strong>{" "}{tr("deb yozing")}</Label>
            <Input id="restore-confirmation" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" className="border-red-500/25" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="backup-decryption-password">{tr("Backup fayli paroli (eski shifrlanmagan fayl uchun bo‘sh)")}</Label>
            <Input id="backup-decryption-password" type="password" value={backupPassword} onChange={e=>setBackupPassword(e.target.value)} />
            <Label htmlFor="restore-password">{tr("Amaldagi admin paroli")}</Label>
            <Input id="restore-password" type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" className="border-red-500/25" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRestoreOpen(false)} disabled={restore.isPending}>{tr("Bekor qilish")}</Button>
            <Button variant="destructive" onClick={() => restore.mutate()} disabled={restore.isPending || confirmation !== "TIKLASH" || !currentPassword}>
              {restore.isPending ? tr("Tiklanmoqda…") : verifyOnly ? tr("Faylni tekshirish") : tr("Ha, backupni tiklash")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={recoveryOpen} onOpenChange={(open) => { setRecoveryOpen(open); if (!open) setRecoveryPassword("") }}>
        <DialogContent className="bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ShieldCheck className="size-5 text-amber-700 dark:text-amber-300" />{tr("Tiklash backupini yuklash")}</DialogTitle>
            <DialogDescription>{tr("Bu faylda login hashlar mavjud. Xavfsizlik uchun amaldagi admin parolini qayta tasdiqlang.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="backup-encryption-password">{tr("Backup uchun alohida parol (kamida 12 belgi)")}</Label>
            <Input id="backup-encryption-password" type="password" minLength={12} value={backupPassword} onChange={e=>setBackupPassword(e.target.value)} autoComplete="new-password" />
            <Label htmlFor="recovery-password">{tr("Amaldagi admin paroli")}</Label>
            <Input id="recovery-password" type="password" value={recoveryPassword} onChange={(event) => setRecoveryPassword(event.target.value)} autoComplete="current-password" onKeyDown={(event) => { if (event.key === "Enter" && recoveryPassword && !recoveryDownloading) void downloadRecovery() }} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRecoveryOpen(false)} disabled={recoveryDownloading}>{tr("Bekor qilish")}</Button>
            <Button onClick={() => void downloadRecovery()} disabled={!recoveryPassword || backupPassword.length<12 || recoveryDownloading} className="bg-primary text-primary-foreground hover:bg-primary/90">
              <Download />{recoveryDownloading ? tr("Yuklanmoqda…") : tr("Tasdiqlash va yuklash")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function Status({ status }: { status: Backup["status"] }) {
  const labels = { REQUESTED: tr("Jarayonda"), COMPLETED: tr("Tayyor"), FAILED: tr("Xato"), NEEDS_CONFIGURATION: tr("Sozlash kerak") }
  return (
    <Badge variant={status === "COMPLETED" ? "secondary" : status === "FAILED" ? "destructive" : "outline"} className={status === "COMPLETED" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25" : ""}>
      {labels[status]}
    </Badge>
  )
}

type BackupStatus = { mode?: "SERVER" | "NETLIFY"; automaticBackups: boolean; latestCopy?: { file: string; size: number; createdAt: string } | null }

function automaticDescription(data: BackupStatus | undefined, language: Language) {
  if (!data) return ""
  if (data.mode === "SERVER") {
    if (!data.latestCopy) return tr("Serverda hali zaxira nusxa yo‘q. Kunlik taymerni yoqing yoki hozir nusxa oling.")
    const when = formatDateTimeValue(data.latestCopy.createdAt, language)
    return data.automaticBackups
      ? tr("Server har kuni avtomatik zaxira nusxa oladi. So‘nggisi: {when}.", { when })
      : tr("So‘nggi zaxira nusxa eskirgan ({when}). Serverdagi kunlik taymerni tekshiring.", { when })
  }
  return data.automaticBackups ? tr("Netlify Database avtomatik snapshotlari yoqilgan.") : tr("Provider snapshoti sozlanmagan; operatsion eksportdan foydalaning.")
}
