import { expect, test } from '@playwright/test'

test('weekly planner saves availability and shows a plan after reload', async ({ page }) => {
  await page.goto('/#/planner')
  await page.getByLabel('Monday (minutes)').fill('90')
  await page.getByRole('button', { name: 'Generate plan' }).click()
  await expect(page.getByRole('heading', { name: 'Your plan' })).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Monday (minutes)')).toHaveValue('90')
})

test('planner is reachable in mobile navigation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('link', { name: 'Planner', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Weekly planner' })).toBeVisible()
})
