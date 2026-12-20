import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import TestimonialsSection from '../TestimonialsSection.vue'
import en from '@/content/en.json'

const items = en.testimonials.items

describe('TestimonialsSection', () => {
  it('shows the first testimonial', () => {
    const wrapper = mount(TestimonialsSection)
    expect(wrapper.get('[data-testid="testimonial"]').text()).toContain(items[0]!.quote)
  })

  it('moves to the next testimonial', async () => {
    const wrapper = mount(TestimonialsSection)
    await wrapper.get('[data-testid="testimonial-next"]').trigger('click')
    expect(wrapper.get('[data-testid="testimonial"]').text()).toContain(items[1]!.quote)
  })

  it('wraps to the last testimonial when going back from the first', async () => {
    const wrapper = mount(TestimonialsSection)
    await wrapper.get('[data-testid="testimonial-prev"]').trigger('click')
    expect(wrapper.get('[data-testid="testimonial"]').text()).toContain(items.at(-1)!.quote)
  })

  it('wraps to the first testimonial after the last one', async () => {
    const wrapper = mount(TestimonialsSection)
    for (let i = 0; i < items.length; i++) {
      await wrapper.get('[data-testid="testimonial-next"]').trigger('click')
    }
    expect(wrapper.get('[data-testid="testimonial"]').text()).toContain(items[0]!.quote)
    expect(wrapper.get('.testimonials__count').text()).toBe(`1 / ${items.length}`)
  })
})
