import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { QueryClient } from "@tanstack/react-query"

import "./index.css"
import { retryQuery } from "./lib/query-retry"
import { prefetchPublicRoute } from "./lib/public-prefetch"
import { loadLanguage } from "./i18n/runtime"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      gcTime: 10 * 60_000,
      retry: retryQuery,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
  },
})

prefetchPublicRoute(queryClient)

// The language catalog loads before any page module, so labels defined when a
// module loads are already in the chosen language.
await loadLanguage()
const [{ default: App }, { AppProviders }] = await Promise.all([import("./App.tsx"), import("./app/providers.tsx")])

if ("scrollRestoration" in window.history) {
  window.history.scrollRestoration = "manual"
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppProviders queryClient={queryClient}>
      <App />
    </AppProviders>
  </StrictMode>,
)
