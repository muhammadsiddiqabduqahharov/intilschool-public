import { RefreshCw, WifiOff } from "lucide-react"

import { Button } from "@/components/ui/button"
import { SchoolSelector } from "@/components/school-selector"

import { tr } from "../../../shared/text"
export function ConnectionErrorPage({ message }: { message: string }) {
  return (
    <div className="flex min-h-svh flex-col bg-background">
      <div className="gov-stripe" aria-hidden="true" />
      <main className="grid flex-1 place-items-center p-6">
        <section className="w-full max-w-md rounded-lg border border-border bg-card p-8 text-center shadow-[var(--shadow-card)]">
          <span className="mx-auto grid size-12 place-items-center rounded-md bg-warning-soft text-warning"><WifiOff aria-hidden="true" /></span>
          <h1 className="mt-5 text-xl font-bold text-foreground">{tr("Aloqa o‘rnatilmadi")}</h1>
          <p role="alert" className="mt-2 text-sm leading-6 text-muted-foreground">{message}</p>
          <div className="mt-4"><SchoolSelector /></div>
          <Button className="mt-6 w-full" onClick={() => window.location.reload()}><RefreshCw aria-hidden="true" />{tr("Qayta urinish")}</Button>
        </section>
      </main>
    </div>
  )
}
