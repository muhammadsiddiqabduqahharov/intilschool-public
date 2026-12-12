import { useCallback, useEffect, useMemo, useState } from "react"

import { NAVIGATION, canSee, type NavItem } from "@/app/navigation"
import type { Role } from "@/types"

const DEFAULT_FAVORITES = ["/dashboard", "/timetable", "/achievements"]
const MAX_FAVORITES = 8
const storageKey = (userId: string) => `intilschool-favorites:${userId}`

const allItems = NAVIGATION.flatMap((group) => group.items)

/** Keeps only known, role-visible, unique paths — stored values are never trusted as-is. */
export function sanitizeFavorites(raw: unknown, role: Role | undefined): string[] {
  if (!Array.isArray(raw)) return DEFAULT_FAVORITES.filter((path) => allItems.some((item) => item.path === path && canSee(item, role)))
  const seen = new Set<string>()
  for (const value of raw) {
    if (typeof value !== "string" || seen.has(value)) continue
    const item = allItems.find((candidate) => candidate.path === value)
    if (item && canSee(item, role)) seen.add(value)
    if (seen.size >= MAX_FAVORITES) break
  }
  return [...seen]
}

function read(userId: string, role: Role | undefined) {
  try {
    const stored = window.localStorage.getItem(storageKey(userId))
    return sanitizeFavorites(stored == null ? null : JSON.parse(stored), role)
  } catch {
    return sanitizeFavorites(null, role)
  }
}

export function useFavorites(userId: string | undefined, role: Role | undefined) {
  const [paths, setPaths] = useState<string[]>(() => (userId ? read(userId, role) : []))

  useEffect(() => {
    setPaths(userId ? read(userId, role) : [])
  }, [role, userId])

  const toggle = useCallback((path: string) => {
    if (!userId) return
    setPaths((current) => {
      const next = sanitizeFavorites(current.includes(path) ? current.filter((value) => value !== path) : [...current, path], role)
      try { window.localStorage.setItem(storageKey(userId), JSON.stringify(next)) } catch { /* private mode */ }
      return next
    })
  }, [role, userId])

  const items = useMemo(
    () => paths.map((path) => allItems.find((item) => item.path === path)).filter((item): item is NavItem => Boolean(item)),
    [paths],
  )

  return { items, isFavorite: (path: string) => paths.includes(path), toggle, full: paths.length >= MAX_FAVORITES }
}
