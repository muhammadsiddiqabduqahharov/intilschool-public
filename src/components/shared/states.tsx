import type { LucideIcon } from "lucide-react"
import { Skeleton } from "@/components/ui/skeleton"

import { tr } from "../../../shared/text"
export function LoadingBlock({ label = tr("Ma’lumotlar yuklanmoqda…") }: { label?: string }) {
  return (
    <div className="min-h-48 overflow-hidden rounded-lg border border-border bg-card p-5 shadow-[var(--shadow-card)]" role="status" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div className="flex items-center gap-3 border-b border-border pb-4">
        <Skeleton className="size-10 shrink-0 rounded-md" />
        <div className="w-full max-w-sm space-y-2">
          <Skeleton className="h-3 w-36" />
          <Skeleton className="h-2.5 w-52 max-w-full" />
        </div>
      </div>
      <div className="grid gap-3 pt-4 sm:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <div key={item} className="rounded-md border border-border p-4">
            <Skeleton className="h-2.5 w-20" />
            <Skeleton className="mt-4 h-7 w-16" />
            <Skeleton className="mt-3 h-2.5 w-full" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function EmptyState({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description: string }) {
  return (
    <div className="grid min-h-52 place-items-center rounded-lg border border-dashed border-input bg-card p-8 text-center">
      <div>
        <span className="mx-auto grid size-12 place-items-center rounded-md bg-secondary text-primary"><Icon className="size-5" aria-hidden="true" /></span>
        <h3 className="mt-4 font-bold text-foreground">{title}</h3>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">{description}</p>
      </div>
    </div>
  )
}
