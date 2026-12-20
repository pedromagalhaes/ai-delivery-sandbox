import de from './de.json'
import en from './en.json'
import fr from './fr.json'
import type { Locale, SiteContent } from './types'

export const content: Record<Locale, SiteContent> = { en, de, fr }

export const locales: { code: Locale; label: string }[] = [
  { code: 'en', label: 'EN' },
  { code: 'de', label: 'DE' },
  { code: 'fr', label: 'FR' },
]

export const defaultLocale: Locale = 'en'

export type { Locale, SiteContent }
