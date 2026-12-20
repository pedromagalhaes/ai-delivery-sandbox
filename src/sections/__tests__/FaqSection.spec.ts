import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import FaqSection from '../FaqSection.vue'
import en from '@/content/en.json'

describe('FaqSection', () => {
  it('renders every question with its answer', () => {
    const wrapper = mount(FaqSection)
    const items = wrapper.findAll('.faq__item')
    expect(items).toHaveLength(en.faq.items.length)
    expect(items[0]!.text()).toContain(en.faq.items[0]!.question)
    expect(items[0]!.text()).toContain(en.faq.items[0]!.answer)
  })

  it('has the id the menu FAQ link points to', () => {
    const wrapper = mount(FaqSection)
    const faqLink = en.nav.links.find((l) => l.label === 'FAQ')
    expect(faqLink!.href).toBe(`#${wrapper.get('section').attributes('id')}`)
  })
})
