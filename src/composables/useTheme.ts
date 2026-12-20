import { ref } from 'vue'

export type ThemePreference = 'system' | 'light' | 'dark'

export const THEME_STORAGE_KEY = 'northlight-theme'
const PREFERENCES: ThemePreference[] = ['system', 'light', 'dark']

function readStored(): ThemePreference {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY)
    return PREFERENCES.includes(value as ThemePreference) ? (value as ThemePreference) : 'system'
  } catch {
    return 'system'
  }
}

// "system" removes the attribute so the prefers-color-scheme media query decides.
export function applyTheme(preference: ThemePreference) {
  const root = document.documentElement
  if (preference === 'system') delete root.dataset.theme
  else root.dataset.theme = preference
}

const preference = ref<ThemePreference>(readStored())

export function useTheme() {
  function setTheme(next: ThemePreference) {
    preference.value = next
    applyTheme(next)
    try {
      if (next === 'system') localStorage.removeItem(THEME_STORAGE_KEY)
      else localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // Storage can be unavailable (private mode); the choice still applies for this visit.
    }
  }

  return { preference, preferences: PREFERENCES, setTheme }
}
