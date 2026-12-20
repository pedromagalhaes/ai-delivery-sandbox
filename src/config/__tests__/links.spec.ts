import { describe, expect, it } from 'vitest'
import { isAllowedHref, safeHref } from '../links'

describe('isAllowedHref', () => {
  it.each([
    '#faq',
    '#top',
    'mailto:hello@example.com',
    'https://example.com/press',
    'https://www.example.com',
  ])('allows %s', (href) => {
    expect(isAllowedHref(href)).toBe(true)
  })

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'http://example.com',
    'https://phishing.other.example/login',
    'https://example.com.other.example',
    'https://example.com@other.example',
    '//other.example',
    '/relative',
    'mailto:help@other.example',
    'mailto:hello@example.com.other.example',
    '#faq onclick=x',
  ])('rejects %s', (href) => {
    expect(isAllowedHref(href)).toBe(false)
  })
})

describe('safeHref', () => {
  it('replaces a rejected link with a harmless anchor', () => {
    expect(safeHref('javascript:alert(1)')).toBe('#')
    expect(safeHref('#faq')).toBe('#faq')
  })
})
