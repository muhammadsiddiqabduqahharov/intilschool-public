import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { useShellTranslation } from "@/i18n/shell-translations"
import { AUTH_UNAUTHORIZED_EVENT } from "@/lib/api"
import { IDLE_WARNING_SECONDS, SESSION_IDLE_MINUTES } from "../../../shared/session-policy"

/** The warning appears two minutes before the shared one-hour limit; the server closes the session at the same limit. */
export const IDLE_COUNTDOWN_SECONDS = IDLE_WARNING_SECONDS
export const IDLE_WARNING_AFTER_MS = (SESSION_IDLE_MINUTES * 60 - IDLE_WARNING_SECONDS) * 1000
/** Reading and scrolling make no API calls, so real activity tells the server now and then that the person is here. */
const SERVER_TOUCH_INTERVAL_MS = 5 * 60 * 1000

function touchServerSession() {
  // A 401 means the session was closed elsewhere (another device, the admin, a password change): leave at once.
  void fetch("/api/auth/me", { credentials: "same-origin" })
    .then((response) => { if (response.status === 401) window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT)) })
    .catch(() => {})
}
const ACTIVITY_KEY = "intilschool-last-activity"
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const
const ACTIVITY_WRITE_INTERVAL_MS = 5000

type IdleState = { phase: "active" | "warning" | "expired"; secondsLeft: number }

/** Pure decision used by the guard and its tests. */
export function idlePhase(lastActivity: number, now: number): IdleState {
  const idleFor = now - lastActivity
  if (idleFor < IDLE_WARNING_AFTER_MS) return { phase: "active", secondsLeft: IDLE_COUNTDOWN_SECONDS }
  const secondsLeft = Math.ceil((IDLE_WARNING_AFTER_MS + IDLE_COUNTDOWN_SECONDS * 1000 - idleFor) / 1000)
  return secondsLeft > 0 ? { phase: "warning", secondsLeft } : { phase: "expired", secondsLeft: 0 }
}

function readSharedActivity() {
  try {
    const value = Number(window.localStorage.getItem(ACTIVITY_KEY))
    return Number.isFinite(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

function writeSharedActivity(value: number) {
  try { window.localStorage.setItem(ACTIVITY_KEY, String(value)) } catch { /* private mode */ }
}

/**
 * Closes a forgotten session on a shared school computer. Activity is shared
 * between tabs, so working in one tab keeps the others signed in too. Once the
 * warning is showing, only an explicit "stay" counts as activity: a stray
 * mouse movement must not silently dismiss it.
 */
export function IdleSessionGuard() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const s = useShellTranslation()
  const [state, setState] = useState<IdleState>({ phase: "active", secondsLeft: IDLE_COUNTDOWN_SECONDS })

  const lastActivity = useRef(Date.now())
  const lastWrite = useRef(0)
  const lastServerTouch = useRef(Date.now())
  const phase = useRef<IdleState["phase"]>("active")
  const loggingOut = useRef(false)
  // The interval reads these through refs so re-renders never restart the idle clock.
  const endSessionRef = useRef<() => Promise<void>>(async () => {})
  endSessionRef.current = async () => {
    if (loggingOut.current) return
    loggingOut.current = true
    try {
      await logout()
      toast.info(s.idle.loggedOut)
      navigate("/login", { replace: true })
    } catch {
      loggingOut.current = false
    }
  }

  const userId = user?.id
  useEffect(() => {
    if (!userId) return
    const start = Date.now()
    lastActivity.current = start
    lastWrite.current = start
    lastServerTouch.current = start
    phase.current = "active"
    loggingOut.current = false
    writeSharedActivity(start)

    function onActivity() {
      if (phase.current !== "active") return
      const now = Date.now()
      lastActivity.current = now
      if (now - lastWrite.current >= ACTIVITY_WRITE_INTERVAL_MS) {
        lastWrite.current = now
        writeSharedActivity(now)
      }
      if (now - lastServerTouch.current >= SERVER_TOUCH_INTERVAL_MS) {
        lastServerTouch.current = now
        touchServerSession()
      }
    }

    for (const event of ACTIVITY_EVENTS) window.addEventListener(event, onActivity, { passive: true })
    const timer = window.setInterval(() => {
      const shared = readSharedActivity()
      if (shared > lastActivity.current) lastActivity.current = shared
      const next = idlePhase(lastActivity.current, Date.now())
      phase.current = next.phase
      setState((current) => (current.phase === next.phase && current.secondsLeft === next.secondsLeft ? current : next))
      if (next.phase === "expired") void endSessionRef.current()
    }, 1000)

    return () => {
      for (const event of ACTIVITY_EVENTS) window.removeEventListener(event, onActivity)
      window.clearInterval(timer)
    }
  }, [userId])

  function stay() {
    const now = Date.now()
    lastActivity.current = now
    lastWrite.current = now
    phase.current = "active"
    writeSharedActivity(now)
    lastServerTouch.current = now
    touchServerSession()
    setState({ phase: "active", secondsLeft: IDLE_COUNTDOWN_SECONDS })
  }

  if (!user) return null
  return (
    <AlertDialog open={state.phase === "warning"}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{s.idle.title}</AlertDialogTitle>
          <AlertDialogDescription aria-live="polite">{s.idle.description(state.secondsLeft)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => void endSessionRef.current()}>{s.idle.logoutNow}</AlertDialogCancel>
          <AlertDialogAction onClick={stay}>{s.idle.stay}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
