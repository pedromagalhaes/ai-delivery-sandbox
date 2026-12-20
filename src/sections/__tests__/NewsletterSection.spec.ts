import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import NewsletterSection from '../NewsletterSection.vue'
import en from '@/content/en.json'

describe('NewsletterSection', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  async function submit(email: string) {
    const wrapper = mount(NewsletterSection)
    await wrapper.get('[data-testid="newsletter-email"]').setValue(email)
    await wrapper.get('form').trigger('submit')
    await vi.runAllTimersAsync()
    await flushPromises()
    return wrapper
  }

  it('rejects an invalid email', async () => {
    const wrapper = await submit('not-an-email')
    expect(wrapper.get('[data-testid="newsletter-message"]').text()).toBe(en.newsletter.invalid)
  })

  it('confirms a valid subscription', async () => {
    const wrapper = await submit('visitor@example.com')
    expect(wrapper.get('[data-testid="newsletter-message"]').text()).toBe(en.newsletter.success)
  })

  it('shows an error when the request fails', async () => {
    const wrapper = await submit('visitor@fail.example')
    expect(wrapper.get('[data-testid="newsletter-message"]').text()).toBe(en.newsletter.error)
  })
})
