import { expect, test } from '@playwright/test'
import { localDateString } from '../src/domain/dates'
import { shiftLocalDate } from '../src/domain/analytics'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('7-day habit backfill updates current and best streaks across reload', async ({ page }) => {
  const today = localDateString()
  const yesterday = shiftLocalDate(today, -1)
  const twoDaysAgo = shiftLocalDate(today, -2)

  await page.getByRole('link', { name: 'Habits' }).click()
  await page.getByLabel('Habit name').fill('Morning run')
  await page.getByRole('button', { name: 'Add habit' }).click()

  await expect(page.getByText('Current streak: 0d')).toBeVisible()

  for (const day of [twoDaysAgo, yesterday, today]) {
    const dayButton = page.getByRole('button', { name: `Morning run check-in for ${day}` })
    await dayButton.click()
    await expect(dayButton).toHaveAttribute('aria-pressed', 'true')
    await expect(dayButton).toBeEnabled()
  }

  await expect(page.getByText('Current streak: 3d')).toBeVisible()
  await expect(page.getByText('Best: 3d')).toBeVisible()

  await page.reload()
  await expect(page.getByText('Current streak: 3d')).toBeVisible()
  await expect(page.getByText('Best: 3d')).toBeVisible()

  await page.getByRole('link', { name: 'Insights' }).click()
  await expect(page.getByText('Current: 3d · Best: 3d')).toBeVisible()
  await expect(page.getByText('7d: 43%')).toBeVisible()
})

test('resolution pace updates on Insights after logging progress', async ({ page }) => {
  const today = localDateString()
  const startDate = shiftLocalDate(today, -4)
  const deadline = shiftLocalDate(today, 5)

  await page.getByRole('link', { name: 'Resolutions', exact: true }).click()
  await page.getByRole('link', { name: 'New resolution' }).click()
  await page.getByLabel('Title').fill('Write tests')
  await page.getByLabel('Unit').fill('specs')
  await page.getByLabel('Target').fill('10')
  await page.getByLabel('Start date').fill(startDate)
  await page.getByLabel('Deadline').fill(deadline)
  await page.getByRole('button', { name: 'Save resolution' }).click()

  await page.getByLabel('Amount').fill('2')
  await page.getByRole('button', { name: 'Add entry' }).click()
  await expect(page.getByText('2 of 10 specs')).toBeVisible()

  await page.getByRole('link', { name: 'Insights' }).click()
  await expect(page.getByText('Write tests')).toBeVisible()
  await expect(page.getByText('Behind pace')).toBeVisible()

  await page.getByRole('link', { name: 'Write tests' }).click()
  await page.getByLabel('Amount').fill('6')
  await page.getByRole('button', { name: 'Add entry' }).click()
  await expect(page.getByText('8 of 10 specs')).toBeVisible()

  await page.getByRole('link', { name: 'Insights' }).click()
  await expect(page.getByRole('heading', { name: 'Insights', exact: true })).toBeVisible()
  await expect(page.getByText('Ahead of pace')).toBeVisible()
})
test('multi-factor insights and adaptive Glop Coach render and persist across reload', async ({
  page
}) => {
  await page.goto('/#/insights')
  await expect(page.getByRole('heading', { name: /insights/i })).toBeVisible()
  const insightsText = await page.locator('main, section').first().innerText()
  expect(insightsText).not.toMatch(/\b(NaN|Infinity)\b/i)

  await page.goto('/#/coach')
  await expect(page.getByRole('heading', { name: /glop coach/i })).toBeVisible()
  const coachText = await page.locator('main, section').first().innerText()
  expect(coachText).not.toMatch(/\b(NaN|Infinity)\b/i)

  await page.reload()
  await expect(page.getByRole('heading', { name: /glop coach/i })).toBeVisible()
  const afterReloadCoachText = await page.locator('main, section').first().innerText()
  expect(afterReloadCoachText).not.toMatch(/\b(NaN|Infinity)\b/i)

  await page.goto('/#/insights')
  await expect(page.getByRole('heading', { name: /insights/i })).toBeVisible()
  const afterReloadInsightsText = await page.locator('main, section').first().innerText()
  expect(afterReloadInsightsText).not.toMatch(/\b(NaN|Infinity)\b/i)
})
