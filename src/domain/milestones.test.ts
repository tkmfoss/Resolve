import { describe, expect, it } from 'vitest'
import { calculateResolutionPace } from './analytics'
import { milestoneSummary, readMilestones } from './milestones'
import { isResolutionComplete, resolutionProgress } from './progress'
import type { ProgressEntry, Resolution } from './types'

const first = { id: 'a', title: 'Design', weight: 1, completed: true, targetDate: '2026-01-01' }
const second = { id: 'b', title: 'Build', weight: 3, completed: false, targetDate: '2026-12-31' }
const goal: Resolution = {
  id: 'project', title: 'Project', description: '', category: '', target: 20, unit: 'hours',
  startDate: '2026-01-01', deadline: '2026-12-31', archived: false, createdAt: '', updatedAt: '',
  milestones: [first, second], milestoneRollup: true,
}
const entries: ProgressEntry[] = [{
  id: 'log', resolutionId: goal.id, value: 21, date: goal.startDate, note: '', createdAt: '', updatedAt: '',
}]

describe('weighted milestones', () => {
  it('respects the chosen order and inclusive local date boundaries', () => {
    const { milestones } = readMilestones(goal, goal)
    expect(milestoneSummary(milestones)).toMatchObject({
      completed: 1, totalWeight: 4, completedWeight: 1, fraction: 0.25, next: second,
    })
    expect(milestoneSummary([second, { ...first, completed: false }]).next).toEqual(second)
    expect(milestoneSummary()).toMatchObject({ completed: 0, fraction: 0, next: undefined })
  })

  it('switches the source of progress without adding or modifying entries', () => {
    expect(resolutionProgress(goal, entries)).toBe(5)
    expect(calculateResolutionPace(goal, entries, '2026-06-01')).toMatchObject({ total: 5, percentComplete: 25 })
    expect(isResolutionComplete(goal, entries)).toBe(false)
    expect(isResolutionComplete({ ...goal, milestones: [first] }, [])).toBe(true)
    expect(resolutionProgress({ ...goal, milestoneRollup: false }, entries)).toBe(21)
    expect(resolutionProgress({ target: 20 }, entries)).toBe(21)
  })

  it('does not mark an almost finished small target complete', () => {
    const partial = { ...goal, target: 0.01, milestones: [{ ...first, weight: 10 }, second] }
    expect(isResolutionComplete(partial, [])).toBe(false)
  })

  it.each([
    { title: '   ' }, { id: '' }, { weight: 0 }, { weight: -2 }, { weight: NaN }, { weight: Infinity },
    { weight: '5' }, { completed: 'true' }, { targetDate: '2026-02-30' }, { targetDate: '2025-12-31' },
    { targetDate: '2027-01-01' },
  ])('rejects invalid checkpoint fields %j', invalid => {
    expect(() => readMilestones({ milestones: [{ ...first, ...invalid }] }, goal)).toThrow()
  })

  it('rejects duplicate ids and invalid progress settings', () => {
    expect(() => readMilestones({ milestones: [first, first] }, goal)).toThrow(/unique/)
    expect(() => readMilestones({ milestones: [], milestoneRollup: true }, goal)).toThrow()
    expect(() => readMilestones({ milestones: [first], milestoneRollup: 'on' }, goal)).toThrow()
  })
})
