import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import ThemeSwitcher from '../ThemeSwitcher.vue'
import { useContent } from '@/composables/useContent'
import { useTheme } from '@/composables/useTheme'

describe('ThemeSwitcher', () => {
  afterEach(() => {
    useTheme().setTheme('system')
    useContent().setLocale('en')
  })

  it('offers system, light and dark with system selected by default', () => {
    const wrapper = mount(ThemeSwitcher)
    const options = wrapper.findAll('[role="radio"]')
    expect(options.map((o) => o.attributes('aria-label'))).toEqual([
      'System theme',
      'Light theme',
      'Dark theme',
    ])
    expect(wrapper.get('[data-testid="theme-system"]').attributes('aria-checked')).toBe('true')
  })

  it('switches the theme on click', async () => {
    const wrapper = mount(ThemeSwitcher)
    await wrapper.get('[data-testid="theme-light"]').trigger('click')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(wrapper.get('[data-testid="theme-light"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.get('[data-testid="theme-system"]').attributes('aria-checked')).toBe('false')
  })

  it('translates the labels', async () => {
    useContent().setLocale('de')
    const wrapper = mount(ThemeSwitcher)
    expect(wrapper.get('[data-testid="theme-dark"]').attributes('aria-label')).toBe(
      'Dunkles Design',
    )
  })
})
