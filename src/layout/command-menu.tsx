import { useEffect, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { UserRound } from "lucide-react"
import { useNavigate } from "react-router-dom"

import { visibleNavigation } from "@/app/navigation"
import { useAuth } from "@/auth/auth-context"
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { quickActionsFor } from "@/features/dashboard/quick-actions"
import { useTranslation } from "@/i18n/language-context"
import { useShellTranslation } from "@/i18n/shell-translations"
import { api } from "@/lib/api"
import { useDebouncedValue } from "@/lib/use-debounced-value"
import type { User } from "@/types"

const MAX_PEOPLE = 6

/**
 * Ctrl/⌘+K: sections, quick actions and — for management — people. Every
 * entry is limited to what the viewer's role may open; people are fetched
 * from the same role-checked /users endpoint the users page uses.
 */
export function CommandMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user } = useAuth()
  const { t } = useTranslation()
  const s = useShellTranslation()
  const navigate = useNavigate()
  const [query, setQuery] = useState("")
  const search = useDebouncedValue(query.trim(), 250)
  const management = user?.role === "ADMIN" || user?.role === "STAFF" || user?.role === "COORDINATOR"

  const people = useQuery({
    queryKey: ["command-people", search],
    queryFn: () => api<{ users: User[] }>(`/users?search=${encodeURIComponent(search)}`),
    enabled: open && management && search.length >= 2,
    staleTime: 30_000,
  })

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onOpenChange, open])

  useEffect(() => {
    if (!open) setQuery("")
  }, [open])

  function go(path: string) {
    onOpenChange(false)
    navigate(path)
  }

  const matches = (people.data?.users ?? []).slice(0, MAX_PEOPLE)

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title={s.search} description={s.searchPlaceholder} className="sm:max-w-xl">
      <Command>
        <CommandInput placeholder={s.searchPlaceholder} value={query} onValueChange={setQuery} />
        <CommandList className="max-h-[min(28rem,60svh)]">
          <CommandEmpty>{s.searchEmpty}</CommandEmpty>
          {matches.length > 0 && (
            <CommandGroup heading={s.searchPeople}>
              {matches.map((person) => (
                <CommandItem
                  key={person.id}
                  value={`${person.fullName} ${person.username} ${person.studentCode ?? ""} ${person.id}`}
                  onSelect={() => go(person.role === "STUDENT" ? `/portfolio?studentId=${person.id}` : `/users?search=${encodeURIComponent(person.username || person.fullName)}`)}
                >
                  <UserRound aria-hidden="true" />
                  <span className="flex-1 truncate">{person.fullName}</span>
                  <span className="text-xs text-muted-foreground">{person.className ?? t.roles[person.role]}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          <CommandGroup heading={s.searchActions}>
            {quickActionsFor(user?.role).map((action) => (
              <CommandItem key={action.key} value={`${s.quick[action.key]} ${action.key}`} onSelect={() => go(action.path)}>
                <action.icon aria-hidden="true" />
                {s.quick[action.key]}
              </CommandItem>
            ))}
          </CommandGroup>
          {visibleNavigation(user?.role).map((group) => (
            <CommandGroup key={group.titleKey} heading={t.nav.groups[group.titleKey]}>
              {group.items.map((item) => (
                <CommandItem key={item.path} value={`${t.nav.links[item.labelKey]} ${item.path}`} onSelect={() => go(item.path)}>
                  <item.icon aria-hidden="true" />
                  {t.nav.links[item.labelKey]}
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}
