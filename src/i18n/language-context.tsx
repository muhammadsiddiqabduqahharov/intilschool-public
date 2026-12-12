import { createContext, useContext, useState, type ReactNode } from "react"
import { languageOptions } from "./options"
import { currentLanguage, currentShellTranslations, switchLanguage } from "./runtime"
import type { Language, LanguageOption, Translations } from "./types"

type LanguageContextType = {
  language: Language
  setLanguage: (lang: Language) => void
  t: Translations
  currentOption: LanguageOption
  options: LanguageOption[]
}

const LanguageContext = createContext<LanguageContextType | null>(null)

export function LanguageProvider({ children }: { children: ReactNode }) {
  // The language was chosen before the app started (see runtime.ts); switching reloads the page.
  const [language] = useState<Language>(currentLanguage)

  function setLanguage(lang: Language) {
    if (lang !== language) switchLanguage(lang)
  }

  const t = currentShellTranslations()
  const currentOption = languageOptions.find((opt) => opt.code === language) || languageOptions[0]

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t, currentOption, options: languageOptions }}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLanguage() {
  const context = useContext(LanguageContext)
  if (!context) {
    throw new Error("useLanguage must be used within a LanguageProvider")
  }
  return context
}

export function useTranslation() {
  const { t, language, setLanguage, currentOption, options } = useLanguage()
  return { t, language, setLanguage, currentOption, options }
}
