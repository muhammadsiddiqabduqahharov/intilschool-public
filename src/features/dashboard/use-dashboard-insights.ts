import { useQuery } from "@tanstack/react-query"

import { backgroundApi } from "@/lib/api"

export type AttentionItem = {
  code: "PENDING_REQUESTS" | "TEMPORARY_PASSWORDS" | "EMPTY_TIMETABLE" | "STUDENTS_WITHOUT_CLASS" | "PENDING_CERTIFICATES" | "EXPIRING_CERTIFICATES"
  count: number
  href: string
}

export type DashboardInsights = {
  personalXp: { thisMonth: number; lastMonth: number }
  management: {
    newStudentsThisMonth: number
    xp: { thisMonth: number; lastMonth: number }
    attendance: { thisMonth: number | null; lastMonth: number | null }
    pendingRequests: number | null
  } | null
  attention: AttentionItem[]
  activity: Array<{ id: string; action: string; result: string; actor: string; createdAt: string }> | null
}

/** Shared by the home page and the header bell; one request serves both. */
export function useDashboardInsights(enabled = true) {
  return useQuery({
    queryKey: ["dashboard-insights"],
    queryFn: () => backgroundApi<DashboardInsights>("/dashboard/insights"),
    enabled,
    staleTime: 60_000,
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
  })
}
