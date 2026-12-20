import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import SiteFooter from '../SiteFooter.vue'

describe('SiteFooter', () => {
  it('matches the snapshot', () => {
    expect(mount(SiteFooter).html()).toMatchSnapshot()
  })
})
