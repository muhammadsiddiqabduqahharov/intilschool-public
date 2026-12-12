import { useTranslation } from "@/i18n/language-context"

type BrandMarkProps = {
  compact?: boolean
  inverted?: boolean
  prominent?: boolean
}

export function BrandMark({ compact = false, inverted = false, prominent = false }: BrandMarkProps) {
  const { t } = useTranslation()

  return (
    <span className={`flex min-w-0 select-none items-center ${prominent ? "gap-4" : "gap-3"}`}>
      <span className={`grid shrink-0 place-items-center rounded-md bg-white ring-1 ${inverted ? "ring-white/25" : "ring-border"} ${prominent ? "size-14 p-1.5" : "size-10 p-1"}`}>
        <img src="/brand/intilschool-agency-emblem.svg" alt="" aria-hidden="true" className="size-full object-contain" draggable={false} />
      </span>
      {!compact && (
        <span className="min-w-0 leading-tight">
          <span className={`block max-w-[17rem] truncate font-semibold uppercase tracking-[0.05em] ${prominent ? "text-xs" : "text-[0.6875rem]"} ${inverted ? "text-gov-navy-foreground" : "text-muted-foreground"}`}>
            {t.brand.schoolSubtitle}
          </span>
          <span className={`mt-0.5 block font-extrabold tracking-[0.04em] ${prominent ? "text-2xl" : "text-lg"} ${inverted ? "text-white" : "text-primary"}`}>
            INTILSCHOOL
          </span>
        </span>
      )}
    </span>
  )
}
