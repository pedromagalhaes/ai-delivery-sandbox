import { expect, test, type Page } from '@playwright/test'

const background = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor)

const DARK = 'rgb(7, 7, 15)'
const LIGHT = 'rgb(247, 246, 251)'

test.describe('colour theme', () => {
  test('follows the system preference by default', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' })
    await page.goto('/')
    expect(await background(page)).toBe(LIGHT)

    await page.emulateMedia({ colorScheme: 'dark' })
    expect(await background(page)).toBe(DARK)
  })

  test('a forced theme overrides the system and survives a reload', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/')
    await page.getByTestId('theme-light').click()
    expect(await background(page)).toBe(LIGHT)

    await page.reload()
    expect(await background(page)).toBe(LIGHT)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  })

  test('system clears the forced theme', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.goto('/')
    await page.getByTestId('theme-light').click()
    await page.getByTestId('theme-system').click()
    expect(await background(page)).toBe(DARK)
    await expect(page.locator('html')).not.toHaveAttribute('data-theme')
  })
})
