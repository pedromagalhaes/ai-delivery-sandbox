import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import SiteNav from '../SiteNav.vue'
import { useContent } from '@/composables/useContent'

describe('SiteNav', () => {
  afterEach(() => useContent().setLocale('en'))

  it('renders the navigation links', () => {
    const wrapper = mount(SiteNav)
    const labels = wrapper.findAll('.nav__link').map((a) => a.text())
    expect(labels).toEqual(['Highlights', 'Programme', 'Artists', 'FAQ', 'Tickets'])
  })

  it('opens and closes the mobile menu with the toggle', async () => {
    const wrapper = mount(SiteNav)
    const toggle = wrapper.get('[data-testid="nav-toggle"]')

    await toggle.trigger('click')
    expect(wrapper.get('#nav-menu').classes()).toContain('nav__menu--open')
    expect(toggle.attributes('aria-expanded')).toBe('true')

    await toggle.trigger('click')
    expect(wrapper.get('#nav-menu').classes()).not.toContain('nav__menu--open')
  })

  it('closes the mobile menu when a navigation link is tapped', async () => {
    const wrapper = mount(SiteNav)
    await wrapper.get('[data-testid="nav-toggle"]').trigger('click')
    expect(wrapper.get('#nav-menu').classes()).toContain('nav__menu--open')

    await wrapper.findAll('.nav__link')[1]?.trigger('click')
    expect(wrapper.get('#nav-menu').classes()).not.toContain('nav__menu--open')
    expect(wrapper.get('[data-testid="nav-toggle"]').attributes('aria-expanded')).toBe('false')
  })

  it('switches the language', async () => {
    const wrapper = mount(SiteNav)
    const de = wrapper.findAll('.nav__locale').find((b) => b.text() === 'DE')
    await de?.trigger('click')
    expect(wrapper.findAll('.nav__link').map((a) => a.text())).toContain('Programm')
    expect(document.documentElement.lang).toBe('de')
  })
})
