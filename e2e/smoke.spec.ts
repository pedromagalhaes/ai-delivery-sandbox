import { expect, test } from '@playwright/test'

const sections = [
  'hero',
  'highlights',
  'schedule',
  'artists',
  'testimonials',
  'newsletter',
  'faq',
  'footer',
]

test.describe('landing page smoke', () => {
  test('loads without console errors', async ({ page }) => {
    const errors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    page.on('pageerror', (err) => errors.push(err.message))

    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Northlight Festival')
    expect(errors).toEqual([])
  })

  test('makes no requests to other origins', async ({ page, baseURL }) => {
    const origin = new URL(baseURL ?? 'http://localhost').origin
    const external: string[] = []
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && url.origin !== origin) {
        external.push(request.url())
      }
    })

    await page.goto('/')
    await page.getByTestId('section-footer').scrollIntoViewIfNeeded()
    await expect(page.getByTestId('section-footer')).toBeInViewport()
    await page.waitForLoadState('load')
    expect(external).toEqual([])
  })

  test('enforces the content security policy', async ({ page }) => {
    await page.goto('/')
    const policy = await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute('content')
    expect(policy).toContain("default-src 'self'")
    expect(policy).toContain("connect-src 'self'")
    expect(policy).toContain("frame-src 'none'")
  })

  test('renders every section', async ({ page }) => {
    await page.goto('/')
    for (const name of sections) {
      await expect(page.getByTestId(`section-${name}`)).toBeAttached()
    }
  })

  test('hero fills the viewport', async ({ page }) => {
    await page.goto('/')
    const viewport = page.viewportSize()
    const box = await page.getByTestId('section-hero').boundingBox()
    expect(box?.height).toBeGreaterThanOrEqual(viewport?.height ?? 0)
  })

  test('captures a screenshot of each section', async ({ page }, testInfo) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    for (const name of sections) {
      const section = page.getByTestId(`section-${name}`)
      await section.scrollIntoViewIfNeeded()
      await expect(section).toBeVisible()
      await testInfo.attach(`${testInfo.project.name}-${name}.png`, {
        body: await section.screenshot({ animations: 'disabled' }),
        contentType: 'image/png',
      })
    }
  })
})
