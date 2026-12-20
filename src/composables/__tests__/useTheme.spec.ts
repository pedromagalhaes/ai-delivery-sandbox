import { afterEach, describe, expect, it, vi } from 'vitest'
import { THEME_STORAGE_KEY, applyTheme, useTheme } from '../useTheme'

describe('useTheme', () => {
  afterEach(() => {
    useTheme().setTheme('system')
    vi.restoreAllMocks()
  })

  it('defaults to the system theme', () => {
    expect(useTheme().preference.value).toBe('system')
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })

  it.each(['light', 'dark'] as const)('forces and remembers the %s theme', (theme) => {
    useTheme().setTheme(theme)
    expect(document.documentElement.dataset.theme).toBe(theme)
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe(theme)
  })

  it('goes back to the system theme and forgets the choice', () => {
    const { setTheme, preference } = useTheme()
    setTheme('dark')
    setTheme('system')
    expect(preference.value).toBe('system')
    expect(document.documentElement.dataset.theme).toBeUndefined()
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull()
  })

  it('still applies the theme when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    useTheme().setTheme('light')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('applyTheme removes the attribute for system', () => {
    applyTheme('dark')
    applyTheme('system')
    expect(document.documentElement.dataset.theme).toBeUndefined()
  })
})
