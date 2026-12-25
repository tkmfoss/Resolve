import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from './database'
import { repository } from './repository'

afterEach(async () => { await db.delete(); await db.open() })

describe('repository persistence rules', () => {
  it('persists entry changes as records whose totals can be recalculated', async () => {
    const id = await repository.saveResolution({ title: 'Read', description: '', category: '', target: 3, unit: 'books', startDate: '2026-01-01', deadline: '2026-12-31' })
    const entryId = await repository.saveEntry({ resolutionId: id, value: 2, date: '2026-01-02', note: '' })
    expect((await repository.entries()).reduce((sum, e) => sum + e.value, 0)).toBe(2)
    await repository.saveEntry({ resolutionId: id, value: 1, date: '2026-01-03', note: '' }, entryId)
    expect((await repository.entries()).reduce((sum, e) => sum + e.value, 0)).toBe(1)
    await repository.deleteEntry(entryId)
    expect(await repository.entries()).toHaveLength(0)
  })
  it('enforces one check-in for a habit on a calendar date and allows undo', async () => {
    const habitId = await repository.saveHabit({ title: 'Read', description: '' })
    await repository.setCheckIn(habitId, '2026-11-26', true)
    await expect(repository.setCheckIn(habitId, '2026-11-26', true)).rejects.toThrow()
    expect(await repository.checkIns()).toHaveLength(1)
    await repository.setCheckIn(habitId, '2026-11-26', false)
    expect(await repository.checkIns()).toHaveLength(0)
  })
  it('saves one resolution reflection per day and validates its rating', async () => {
    await repository.saveReview({ date: '2026-11-28', rating: 3, reflection: 'Finding my rhythm', nextStep: 'Read ten pages' })
    await repository.saveReview({ date: '2026-11-28', rating: 4, reflection: 'Better this week', nextStep: 'Keep going' })
    expect(await db.reviews.count()).toBe(1)
    expect(await repository.latestReview()).toMatchObject({ rating: 4, reflection: 'Better this week' })
    await expect(repository.saveReview({ date: '2026-11-28', rating: 6, reflection: '', nextStep: '' })).rejects.toThrow()
  })
  it('moves a resolution to the recycle bin and restores its saved progress and unchanged linked habits', async () => {
    const resolutionId = await repository.saveResolution({ title: 'Run', description: '', category: '', target: 10, unit: 'km', startDate: '2026-01-01', deadline: '2026-12-31' })
    await repository.saveEntry({ resolutionId, value: 2, date: '2026-01-02', note: '' })
    const habitId = await repository.saveHabit({ title: 'Walk', description: '', resolutionId })
    await repository.deleteResolution(resolutionId)
    expect(await repository.entries()).toHaveLength(0)
    expect(await repository.deletedResolutions()).toHaveLength(1)
    expect((await repository.restoreResolution(resolutionId)).restoredHabits).toBe(1)
    expect(await repository.entries()).toHaveLength(1)
    expect((await db.habits.get(habitId))?.resolutionId).toBe(resolutionId)
    await repository.deleteResolution(resolutionId)
    await repository.permanentlyDeleteResolution(resolutionId)
    expect(await repository.deletedResolutions()).toHaveLength(0)
  })
})

it('serializes concurrent reflections for the same day and deletes only the selected date', async () => {
  const draft = { date: '2024-01-01', rating: 3, reflection: 'Walk', nextStep: '' }
  const [first, second] = await Promise.all([
    repository.saveReview(draft),
    repository.saveReview({ ...draft, rating: 4 }),
  ])
  expect(first).toBe(second)
  const other = await repository.saveReview({ ...draft, date: '2024-01-02' })
  expect(await repository.reviews()).toHaveLength(2)
  await repository.deleteReview(first)
  expect(await repository.reviews()).toEqual([expect.objectContaining({ id: other })])
})
