import { useShellTranslation } from "@/i18n/shell-translations"

export function SiteFooter() {
  const s = useShellTranslation()
  return (
    <footer className="mt-auto border-t border-border bg-card text-muted-foreground">
      <div className="mx-auto flex max-w-[1680px] flex-col gap-2 px-4 py-4 text-xs sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
          <p>© {new Date().getFullYear()} INTILSCHOOL · {s.portalName}. {s.footer.rights}</p>
          <p className="max-w-xl md:text-right">{s.footer.legal}</p>
      </div>
    </footer>
  )
}
