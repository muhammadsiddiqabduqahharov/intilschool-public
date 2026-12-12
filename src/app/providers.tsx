import { lazy, Suspense, useEffect, useState, type ReactNode } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { BrowserRouter } from "react-router-dom"

import { AuthProvider } from "@/auth/auth-context"
import { AppErrorBoundary } from "@/components/shared/app-error-boundary"
import { AccessibilityProvider } from "@/features/accessibility/accessibility-context"
import { LanguageProvider } from "@/i18n/language-context"
import { ThemeProvider, useTheme } from "@/theme/theme-context"

const LazyToaster = lazy(() => import("sonner").then((module) => ({ default: module.Toaster })))

function ThemedToaster() {
  const { theme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => { setMounted(true) }, [])
  if (!mounted) return null
  return (
    <Suspense fallback={null}>
      <LazyToaster theme={theme} richColors closeButton position="top-right" />
    </Suspense>
  )
}

/** Provider order matters: auth needs the router and query cache; the shell needs all of them. */
export function AppProviders({ children, queryClient }: { children: ReactNode; queryClient: QueryClient }) {
  return (
    <AppErrorBoundary>
      <LanguageProvider>
        <ThemeProvider>
          <AccessibilityProvider>
            <BrowserRouter>
              <QueryClientProvider client={queryClient}>
                <AuthProvider>
                  {children}
                  <ThemedToaster />
                </AuthProvider>
              </QueryClientProvider>
            </BrowserRouter>
          </AccessibilityProvider>
        </ThemeProvider>
      </LanguageProvider>
    </AppErrorBoundary>
  )
}
