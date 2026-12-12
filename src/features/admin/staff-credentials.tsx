import { useState } from "react"
import { useAuth } from "@/auth/auth-context"
import { pendingCredentialOperation, finishCredentialOperation } from "@/lib/credential-operation"
import { createPortal } from "react-dom"
import { Download, KeyRound, Printer } from "lucide-react"
import { useMutation } from "@tanstack/react-query"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { api, ApiError, getErrorMessage } from "@/lib/api"
import { formatDateTimeValue } from "@/lib/format"

import { tr } from "../../../shared/text"

type Group = "TEACHER" | "STAFF"
type Person = { fullName: string; username: string; role: Group; position: string; password: string }
type Result = { issuedAt: string; people: Person[] }

const roleLabel = (person: Person) => person.role === "TEACHER" ? tr("O‘qituvchi") : person.position || tr("Ma’muriyat")

/** Excel opens a UTF-8 CSV with a BOM correctly, including Uzbek letters. */
function downloadCsv(result: Result) {
  // A leading = + - @ (or tab/CR) would make Excel read the cell as a formula; the apostrophe keeps it text.
  const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`
  const rows = [[tr("F.I.Sh."), tr("Lavozim"), tr("Login"), tr("Vaqtinchalik parol")], ...result.people.map((person) => [person.fullName, roleLabel(person), person.username, person.password])]
  const blob = new Blob(["﻿" + rows.map((row) => row.map(cell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" })
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = `intilschool-loginlar-${result.issuedAt.slice(0, 10)}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

/**
 * Admin panel: one list of sign-in details for all teachers and/or school
 * management. Passwords are stored hashed, so this issues new temporary ones.
 */
export function StaffCredentialsCard() {
  const { user } = useAuth()
  const [groups, setGroups] = useState<Group[]>(["TEACHER", "STAFF"])
  const [confirming, setConfirming] = useState(false)
  const [currentPassword, setCurrentPassword] = useState("")
  const [result, setResult] = useState<Result | null>(null)
  // One id per confirmation: retrying after a lost response fetches the same list
  // instead of issuing new passwords again.
  const [operationId, setOperationId] = useState("")
  const [failed, setFailed] = useState(false)
  const scope = `staff:${[...groups].sort().join(',')}`

  const issue = useMutation({
    mutationFn: () => api<Result>("/users/staff-credentials", { method: "POST", body: JSON.stringify({ roles: groups, currentPassword, operationId }) }),
    onSuccess: (data) => { finishCredentialOperation(user!.id, scope); setResult(data); close(); toast.success(tr("{count} ta akkaunt uchun yangi parol yaratildi.", { count: data.people.length })) },
    onError: (error) => {
      setFailed(true)
      if (error instanceof ApiError && error.code === 'OPERATION_EXPIRED') { finishCredentialOperation(user!.id, scope); close() }
      toast.error(getErrorMessage(error, tr("Login va parollar tayyorlanmadi.")))
    },
  })

  function open() { setOperationId(pendingCredentialOperation(user!.id, scope)); setFailed(false); setConfirming(true) }
  function close() { setConfirming(false); setCurrentPassword(""); setFailed(false) }

  function toggle(group: Group) {
    setGroups((current) => current.includes(group) ? current.filter((item) => item !== group) : [...current, group])
  }

  // Same printing approach as the class sheet: the sheet sits under <body> and the rest is hidden.
  function print() {
    document.body.classList.add("printing-credentials")
    const done = () => { document.body.classList.remove("printing-credentials"); window.removeEventListener("afterprint", done) }
    window.addEventListener("afterprint", done)
    window.print()
  }

  return (
    <Card className="overflow-hidden rounded-lg border-border bg-card shadow-xs">
      <CardHeader className="border-b border-border/70 pb-4">
        <CardTitle className="flex items-center gap-2 text-base text-foreground"><KeyRound className="size-5 text-primary" />{tr("O‘qituvchi va ma’muriyat loginlari")}</CardTitle>
        <p className="text-xs text-muted-foreground">{tr("Barcha akkauntlar uchun login va yangi vaqtinchalik parollarni bitta faylda yuklab oling.")}</p>
      </CardHeader>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label={tr("Kimlar uchun")}>
          {([["TEACHER", tr("O‘qituvchilar")], ["STAFF", tr("Maktab ma’muriyati")]] as const).map(([group, label]) => (
            <label key={group} className="flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-2 text-sm font-medium text-foreground">
              <input type="checkbox" checked={groups.includes(group)} onChange={() => toggle(group)} />{label}
            </label>
          ))}
        </div>
        <Button disabled={groups.length === 0} onClick={open} className="bg-primary text-primary-foreground hover:bg-primary/90">
          <Download />{tr("Login va parollarni tayyorlash")}</Button>
      </CardContent>

      <Dialog open={confirming} onOpenChange={(isOpen) => { if (!isOpen) close() }}>
        <DialogContent className="bg-card sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-primary">{tr("Yangi parollar yaratilsinmi?")}</DialogTitle>
            <DialogDescription>{tr("Saqlangan parollarni hech kim o‘qiy olmaydi, shuning uchun ro‘yxat yangi vaqtinchalik parollar bilan tayyorlanadi.")}</DialogDescription>
          </DialogHeader>
          <ul className="space-y-2 rounded-xl border border-amber-500/25 bg-amber-500/10 p-4 text-sm leading-6 text-amber-900 dark:text-amber-100">
            <li>{tr("Tanlangan guruhdagi hammaning eski paroli shu zahoti ishlamay qoladi va ular tizimdan chiqariladi.")}</li>
            <li>{tr("Har kim birinchi kirishda o‘z parolini almashtiradi.")}</li>
            <li>{tr("Administratorlar va super adminlar ro‘yxatga kirmaydi.")}</li>
          </ul>
          <form className="space-y-1.5" onSubmit={(event) => { event.preventDefault(); if (currentPassword) issue.mutate() }}>
            <Label htmlFor="staff-credentials-password">{tr("Tasdiqlash uchun o‘z parolingiz")}</Label>
            <Input id="staff-credentials-password" type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
            {failed && <p className="text-xs text-muted-foreground">{tr("Qayta urinsangiz, yangi parol yaratilmaydi: allaqachon yaratilgan ro‘yxat qaytariladi.")}</p>}
            <DialogFooter className="pt-3">
              <Button type="button" variant="outline" onClick={close}>{tr("Bekor qilish")}</Button>
              <Button type="submit" disabled={!currentPassword || issue.isPending} className="bg-primary text-primary-foreground hover:bg-primary/90">
                <KeyRound />{issue.isPending ? tr("Tayyorlanmoqda…") : failed ? tr("Qayta urinish") : tr("Yangi parollar yaratish")}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {result && createPortal(
        <section className="credentials-sheet hidden" aria-hidden="true">
          <h1>{tr("O‘qituvchi va ma’muriyat — login va parollar")}</h1>
          <p>{tr("Tayyorlangan sana: {date}", { date: formatDateTimeValue(result.issuedAt) })}</p>
          <table>
            <thead><tr><th>#</th><th>{tr("F.I.Sh.")}</th><th>{tr("Lavozim")}</th><th>{tr("Login")}</th><th>{tr("Vaqtinchalik parol")}</th></tr></thead>
            <tbody>
              {result.people.map((person, index) => (
                <tr key={person.username}><td>{index + 1}</td><td>{person.fullName}</td><td>{roleLabel(person)}</td><td className="mono">{person.username}</td><td className="mono">{person.password}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="note">{tr("Har kim birinchi kirishda parolini almashtiradi. Ro‘yxatni tarqatib bo‘lgach yo‘q qiling.")}</p>
        </section>,
        document.body,
      )}

      <Dialog open={Boolean(result)} onOpenChange={(open) => !open && setResult(null)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto bg-card sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="text-primary">{tr("Login va parollar ({count} ta)", { count: result?.people.length ?? 0 })}</DialogTitle>
            <DialogDescription>{tr("Faylni hozir yuklab oling yoki chop eting: oyna yopilgach parollarni qayta ko‘rib bo‘lmaydi.")}</DialogDescription>
          </DialogHeader>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                <th className="py-2 pr-2">#</th><th className="py-2 pr-2">{tr("F.I.Sh.")}</th><th className="py-2 pr-2">{tr("Lavozim")}</th>
                <th className="py-2 pr-2">{tr("Login")}</th><th className="py-2">{tr("Vaqtinchalik parol")}</th>
              </tr>
            </thead>
            <tbody>
              {(result?.people ?? []).map((person, index) => (
                <tr key={person.username} className="border-b border-border/60">
                  <td className="py-1.5 pr-2 tabular-nums text-muted-foreground">{index + 1}</td>
                  <td className="py-1.5 pr-2 font-medium text-foreground">{person.fullName}</td>
                  <td className="py-1.5 pr-2 text-muted-foreground">{roleLabel(person)}</td>
                  <td className="py-1.5 pr-2 font-mono text-foreground">{person.username}</td>
                  <td className="py-1.5 font-mono font-bold text-foreground">{person.password}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResult(null)}>{tr("Yopish")}</Button>
            <Button variant="outline" onClick={print}><Printer />{tr("Chop etish / PDF")}</Button>
            <Button onClick={() => result && downloadCsv(result)} className="bg-primary text-primary-foreground hover:bg-primary/90"><Download />{tr("Excel faylini yuklab olish")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
