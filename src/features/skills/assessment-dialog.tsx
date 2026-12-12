import { useEffect, useRef, useState, type FormEvent } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { api, ApiError } from "@/lib/api"
import { schoolDate } from "../../../shared/school-date"
import { ASSESSMENT_SOURCES, MANUAL_ASSESSMENT_SOURCES, MAX_ASSESSMENT_AGE_DAYS, SKILL_LEVELS, addDays } from "../../../shared/skills"
import type { SkillFramework } from "./api"
import { fieldClass } from "./skill-badges"

import { tr } from "../../../shared/text"
type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  student: { id: string; fullName: string }
  framework: SkillFramework
}

export function AssessmentDialog({ open, onOpenChange, student, framework }: Props) {
  const queryClient = useQueryClient()
  const today = schoolDate()
  const requestId = useRef(crypto.randomUUID())
  const [skillId, setSkillId] = useState("")
  const [level, setLevel] = useState<number | null>(null)
  const [source, setSource] = useState<(typeof MANUAL_ASSESSMENT_SOURCES)[number]>("OBSERVATION")
  const [assessedOn, setAssessedOn] = useState(today)
  const [evidence, setEvidence] = useState("")
  const [error, setError] = useState("")

  useEffect(() => {
    if (!open) return
    setSkillId(""); setLevel(null); setSource("OBSERVATION"); setAssessedOn(schoolDate()); setEvidence(""); setError("")
  }, [open])

  const save = useMutation({
    mutationFn: () => api<{ message: string }>("/skills/assessments", {
      method: "POST",
      body: JSON.stringify({ id: requestId.current, studentId: student.id, skillId, level, source, evidence: evidence.trim(), assessedOn }),
    }),
    onSuccess: (result) => {
      requestId.current = crypto.randomUUID()
      toast.success(result.message)
      void queryClient.invalidateQueries({ queryKey: ["skills"] })
      onOpenChange(false)
    },
    onError: (failure) => {
      // A refused request wrote nothing, so a corrected form gets a fresh key;
      // after a timeout the same key protects against saving twice.
      if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500 && failure.status !== 408) requestId.current = crypto.randomUUID()
      setError(failure instanceof ApiError ? failure.message : tr("Kuzatuv saqlanmadi."))
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!skillId) return setError(tr("Ko‘nikmani tanlang."))
    if (!level) return setError(tr("Darajani tanlang."))
    if (evidence.trim().length < 10) return setError(tr("Dalilni kamida 10 belgida yozing: nimani kuzatdingiz?"))
    setError("")
    save.mutate()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{tr("Ko‘nikma kuzatuvi")}</DialogTitle>
          <DialogDescription>{tr("{fullName} — baho emas: kuzatilgan xatti-harakat va dalilga asoslangan daraja.", { fullName: student.fullName })}</DialogDescription>
        </DialogHeader>

        <form className="space-y-5" onSubmit={submit} noValidate>
          {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-[0.8125rem] font-medium text-destructive">{error}</p>}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="assessment-skill">{tr("Ko‘nikma")}</Label>
              <select id="assessment-skill" className={fieldClass} value={skillId} onChange={(event) => setSkillId(event.target.value)}>
                <option value="">{tr("Tanlang…")}</option>
                {framework.domains.map((domain) => (
                  <optgroup key={domain.id} label={tr(domain.name)}>
                    {domain.skills.map((skill) => <option key={skill.id} value={skill.id}>{tr(skill.name)}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="assessment-source">{tr("Dalil manbai")}</Label>
              <select id="assessment-source" className={fieldClass} value={source} onChange={(event) => setSource(event.target.value as typeof source)}>
                {MANUAL_ASSESSMENT_SOURCES.map((key) => <option key={key} value={key}>{ASSESSMENT_SOURCES[key]}</option>)}
              </select>
            </div>
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-foreground">{tr("Daraja")}</legend>
            <div className="grid gap-2 sm:grid-cols-5" role="radiogroup" aria-label={tr("Daraja")}>
              {SKILL_LEVELS.map((item) => {
                const selected = level === item.level
                return (
                  <button
                    key={item.level}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setLevel(item.level)}
                    className={`rounded-md border p-3 text-left transition-colors ${selected ? "border-primary bg-accent ring-1 ring-primary" : "border-border bg-card hover:border-primary/50 hover:bg-muted"}`}
                  >
                    <span className="block text-lg font-bold tabular-nums text-primary">{item.level}</span>
                    <span className="block text-[0.8125rem] font-semibold text-foreground">{tr(item.name)}</span>
                    <span className="mt-1 block text-xs leading-4 text-muted-foreground">{tr(item.description)}</span>
                  </button>
                )
              })}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="assessment-date">{tr("Kuzatuv sanasi")}</Label>
              <input id="assessment-date" type="date" className={fieldClass} value={assessedOn} max={today} min={addDays(today, -MAX_ASSESSMENT_AGE_DAYS)} onChange={(event) => setAssessedOn(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="assessment-evidence">{tr("Dalil")}</Label>
              <Textarea
                id="assessment-evidence"
                value={evidence}
                maxLength={1000}
                rows={4}
                onChange={(event) => setEvidence(event.target.value)}
                placeholder={tr("Masalan: sinf loyihasida jamoani boshqardi, vazifalarni taqsimladi va taqdimotni muddatida topshirdi.")}
              />
              <p className="text-right text-xs text-muted-foreground">{evidence.trim().length}/1000</p>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{tr("Bekor qilish")}</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? tr("Saqlanmoqda…") : tr("Kuzatuvni saqlash")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
