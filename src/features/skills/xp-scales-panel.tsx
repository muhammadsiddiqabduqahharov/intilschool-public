import { useState } from "react"
import { Check, Plus, RotateCcw, Sliders, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ApiError } from "@/lib/api"
import { scoreRanges, type ListScale, type NationalScale, type NumberScale, type XpScale } from "../../../shared/certificate-xp"
import { CERTIFICATE_CATEGORIES, type CertificateCategory } from "../../../shared/skills"
import { tr } from "../../../shared/text"
import { useCertificateXpScales, useUpdateCertificateXpScale, type CertificateXpScaleItem } from "./api"

export function CertificateXpScalesPanel() {
  const scalesQuery = useCertificateXpScales(true)

  if (scalesQuery.isLoading) return <LoadingBlock />
  if (scalesQuery.isError || !scalesQuery.data) {
    return (
      <EmptyState
        icon={Sliders}
        title={tr("XP mezonlari yuklanmadi")}
        description={scalesQuery.error instanceof ApiError ? scalesQuery.error.message : tr("Qayta urinib ko‘ring.")}
      />
    )
  }

  const items = scalesQuery.data.scales
  const categories = Object.keys(CERTIFICATE_CATEGORIES) as CertificateCategory[]
  const grouped = categories
    .map((category) => ({
      category,
      scales: items.filter((item) => item.category === category),
    }))
    .filter((group) => group.scales.length > 0)

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-border bg-card p-4 shadow-[var(--shadow-card)]">
        <h3 className="text-base font-semibold text-foreground">{tr("Sertifikatlar bo‘yicha XP mezonlari")}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {tr("Har bir sertifikat turi va darajasi uchun beriladigan standart XP miqdorlarini sozlang. O‘zgarishlar faqat yangi tasdiqlanadigan sertifikatlarga ta’sir qiladi.")}
        </p>
      </div>

      <div className="space-y-8">
        {grouped.map((group) => (
          <section key={group.category} className="space-y-4">
            <h4 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
              {tr(CERTIFICATE_CATEGORIES[group.category])}
            </h4>
            <div className="grid gap-4 md:grid-cols-2">
              {group.scales.map((item) => (
                <ScaleCard key={item.code} item={item} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

function ScaleCard({ item }: { item: CertificateXpScaleItem }) {
  const updateMutation = useUpdateCertificateXpScale()
  const [scale, setScale] = useState<XpScale>(() => JSON.parse(JSON.stringify(item.currentScale)))
  const [hasChanges, setHasChanges] = useState(false)

  function handleReset() {
    updateMutation.mutate(
      { code: item.code, scale: null },
      {
        onSuccess: (data) => {
          setScale(JSON.parse(JSON.stringify(data.scale)))
          setHasChanges(false)
          toast.success(data.message)
        },
        onError: (err) => {
          toast.error(err instanceof ApiError ? err.message : tr("Xatolik yuz berdi."))
        },
      },
    )
  }

  function handleSave() {
    updateMutation.mutate(
      { code: item.code, scale },
      {
        onSuccess: (data) => {
          setScale(JSON.parse(JSON.stringify(data.scale)))
          setHasChanges(false)
          toast.success(data.message)
        },
        onError: (err) => {
          toast.error(err instanceof ApiError ? err.message : tr("Xatolik yuz berdi."))
        },
      },
    )
  }

  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <CardTitle className="text-base font-semibold">{tr(item.name)}</CardTitle>
            <CardDescription className="font-mono text-xs text-muted-foreground">{item.code}</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                item.isCustom
                  ? "border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  : "border border-border bg-muted text-muted-foreground"
              }`}
            >
              {item.isCustom ? tr("Moslashtirilgan") : tr("Standart")}
            </span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex-1 space-y-4 pt-0">
        {scale.kind === "LIST" && (
          <ListScaleEditor
            scale={scale}
            onChange={(next) => {
              setScale(next)
              setHasChanges(true)
            }}
          />
        )}
        {scale.kind === "NATIONAL" && (
          <NationalScaleEditor
            scale={scale}
            onChange={(next) => {
              setScale(next)
              setHasChanges(true)
            }}
          />
        )}
        {scale.kind === "NUMBER" && (
          <NumberScaleEditor
            scale={scale}
            onChange={(next) => {
              setScale(next)
              setHasChanges(true)
            }}
          />
        )}

        <div className="flex items-center justify-between border-t border-border pt-3">
          {item.isCustom ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={updateMutation.isPending}
              onClick={handleReset}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
              {tr("Standartga qaytarish")}
            </Button>
          ) : (
            <div />
          )}

          <Button
            type="button"
            size="sm"
            disabled={!hasChanges || updateMutation.isPending}
            onClick={handleSave}
          >
            <Check className="mr-1.5 h-3.5 w-3.5" />
            {updateMutation.isPending ? tr("Saqlanmoqda…") : tr("Saqlash")}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

function ListScaleEditor({ scale, onChange }: { scale: ListScale; onChange: (scale: ListScale) => void }) {
  function updateItemXp(index: number, xp: number) {
    const next = [...scale.items]
    next[index] = { ...next[index], xp: Math.max(0, Math.min(500, xp)) }
    onChange({ ...scale, items: next })
  }

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {scale.items.map((item, index) => (
        <div key={item.level} className="rounded-md border border-border/80 bg-muted/30 p-2">
          <Label className="block truncate text-xs font-medium text-foreground">{item.level}</Label>
          <div className="mt-1 flex items-center gap-1.5">
            <Input
              type="number"
              min={0}
              max={500}
              value={item.xp}
              onChange={(e) => updateItemXp(index, Number(e.target.value) || 0)}
              className="h-8 text-xs font-semibold"
            />
            <span className="text-[0.6875rem] font-bold text-muted-foreground">XP</span>
          </div>
        </div>
      ))}
    </div>
  )
}

function NationalScaleEditor({ scale, onChange }: { scale: NationalScale; onChange: (scale: NationalScale) => void }) {
  function updateItem(index: number, field: "xp" | "nativeXp", value: number) {
    const next = [...scale.items]
    const current = next[index]
    const clamped = Math.max(0, Math.min(500, value))
    next[index] = field === "xp" ? { ...current, xp: clamped } : { ...current, nativeXp: clamped }
    onChange({ ...scale, items: next })
  }

  return (
    <div className="divide-y divide-border/60 rounded-md border border-border bg-muted/20">
      <div className="grid grid-cols-3 bg-muted/60 px-3 py-1.5 text-[0.6875rem] font-semibold text-muted-foreground">
        <div>{tr("Daraja")}</div>
        <div className="text-center">{tr("Fan XP")}</div>
        <div className="text-right">{tr("Ona tili XP")}</div>
      </div>
      {scale.items.map((item, index) => (
        <div key={item.level} className="grid grid-cols-3 items-center px-3 py-2 text-xs">
          <span className="font-semibold text-foreground">{item.level}</span>
          <div className="flex items-center justify-center gap-1">
            <Input
              type="number"
              min={0}
              max={500}
              value={item.xp}
              onChange={(e) => updateItem(index, "xp", Number(e.target.value) || 0)}
              className="h-7 w-16 text-center text-xs font-semibold"
            />
          </div>
          <div className="flex items-center justify-end gap-1">
            {item.nativeXp !== undefined ? (
              <Input
                type="number"
                min={0}
                max={500}
                value={item.nativeXp}
                onChange={(e) => updateItem(index, "nativeXp", Number(e.target.value) || 0)}
                className="h-7 w-16 text-center text-xs font-semibold"
              />
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

function NumberScaleEditor({ scale, onChange }: { scale: NumberScale; onChange: (scale: NumberScale) => void }) {
  const ranges = scoreRanges(scale)
  function updateBand(index: number, field: "from" | "xp", value: number) {
    const bands = [...scale.bands]
    const current = bands[index]
    if (field === "from") {
      bands[index] = { ...current, from: Math.max(scale.min, Math.min(scale.max, value)) }
    } else {
      bands[index] = { ...current, xp: Math.max(0, Math.min(500, value)) }
    }
    onChange({ ...scale, bands })
  }

  function addBand() {
    if (scale.bands.length >= 40) return
    const ordered = [...scale.bands].sort((a, b) => a.from - b.from)
    const last = ordered[ordered.length - 1]
    let nextFrom = last ? last.from + scale.step * 5 : scale.min
    const occupied = new Set(scale.bands.map((band) => band.from))
    if (nextFrom > scale.max || occupied.has(nextFrom)) {
      nextFrom = Array.from({ length: Math.floor((scale.max - scale.min) / scale.step) + 1 }, (_, index) => scale.min + index * scale.step).find((candidate) => !occupied.has(candidate)) ?? -1
    }
    if (nextFrom < scale.min) return
    const nextXp = last ? Math.min(500, last.xp + 10) : 10
    onChange({ ...scale, bands: [...scale.bands, { from: nextFrom, xp: nextXp }].sort((a, b) => a.from - b.from) })
  }

  function removeBand(index: number) {
    if (scale.bands.length <= 1) return
    const bands = scale.bands.filter((_, i) => i !== index)
    onChange({ ...scale, bands })
  }

  return (
    <div className="space-y-3">
      <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
        {tr("XP jadvali:")} {ranges.map((range) => tr("{from}–{to} → {xp} XP", { from: range.from, to: range.to, xp: range.xp })).join(" · ")}
      </div>
      <div className="space-y-2">
        {scale.bands.map((band, index) => (
          <div key={index} className="flex items-center gap-2 rounded-md border border-border/80 bg-muted/30 p-2">
            <div className="flex flex-1 items-center gap-1.5">
              <span className="text-[0.6875rem] font-medium text-muted-foreground">{tr("Ball ≥")}</span>
              <Input
                type="number"
                min={scale.min}
                max={scale.max}
                step={scale.step}
                value={band.from}
                onChange={(e) => updateBand(index, "from", Number(e.target.value) || scale.min)}
                className="h-8 text-xs font-semibold"
              />
            </div>
            <div className="flex flex-1 items-center gap-1.5">
              <span className="text-[0.6875rem] font-medium text-muted-foreground">{tr("XP:")}</span>
              <Input
                type="number"
                min={0}
                max={500}
                value={band.xp}
                onChange={(e) => updateBand(index, "xp", Number(e.target.value) || 0)}
                className="h-8 text-xs font-semibold"
              />
            </div>
            {scale.bands.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => removeBand(index)}
                className="h-8 w-8 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        ))}
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={addBand}
        className="w-full text-xs"
      >
        <Plus className="mr-1.5 h-3.5 w-3.5" />
        {tr("Oraliq qo‘shish")}
      </Button>
    </div>
  )
}
