import { Component, type ErrorInfo, type ReactNode } from "react"
import { AlertTriangle, LogIn, RefreshCw } from "lucide-react"

import { Button } from "@/components/ui/button"

import { tr } from "../../../shared/text"
type Props = { children: ReactNode }
type State = { failed: boolean }

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("INTILSCHOOL UI error", error, info.componentStack)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="flex min-h-svh flex-col bg-background text-foreground">
        <div className="gov-stripe" aria-hidden="true" />
        <main className="grid flex-1 place-items-center p-6">
          <section className="w-full max-w-md rounded-lg border border-border bg-card p-8 text-center shadow-[var(--shadow-card)]">
            <span className="mx-auto grid size-12 place-items-center rounded-md bg-warning-soft text-warning"><AlertTriangle aria-hidden="true" /></span>
            <h1 className="mt-5 text-xl font-bold">{tr("Sahifa vaqtincha ochilmadi")}</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{tr("Server qayta ishga tushgan yoki internet uzilgan bo‘lishi mumkin. Sahifani yangilang yoki xavfsiz login oynasiga qayting.")}</p>
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              <Button variant="outline" onClick={() => window.location.assign("/login")}><LogIn aria-hidden="true" />{tr("Login sahifasi")}</Button>
              <Button onClick={() => window.location.reload()}><RefreshCw aria-hidden="true" />{tr("Qayta urinish")}</Button>
            </div>
          </section>
        </main>
      </div>
    )
  }
}
