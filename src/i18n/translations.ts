import uz from "./shell/uz"
import ru from "./shell/ru"
import en from "./shell/en"
import kaa from "./shell/kaa"
import type { Language, Translations } from "./types"

export { languageOptions } from "./options"

export const translations: Record<Language, Translations> = { uz, ru, en, kaa }
