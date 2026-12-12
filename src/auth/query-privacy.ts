import type { QueryClient } from '@tanstack/react-query'

/** Query keys of the visitor pages (/api/public/*): anonymous, and kept when a session ends. */
export const PUBLIC_QUERY_KEYS = ['public-site', 'public-news', 'public-league', 'public-timetable', 'public-clubs']

/** Public queries use anonymous, primary-school endpoints and contain no session data. */
export function clearProtectedQueries(client: QueryClient) {
  client.removeQueries({ predicate: query => !PUBLIC_QUERY_KEYS.includes(String(query.queryKey[0])) })
  client.getMutationCache().clear()
}
