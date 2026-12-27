import { describe, expect, it } from 'vitest'
import { buildWeeklyPlan, validatePlannerSettings } from './weeklyPlanner'
import type { Habit, ProgressEntry, Resolution } from './types'
const settings = { capacity: [0, 90, 0, 0, 0, 0, 0], habitMinutes: { h: 30 }, resolutionMinutes: { r: 60 } }
const habit: Habit = { id: 'h', title: 'Read', description: '', archived: false, createdAt: '', updatedAt: '' }
const resolution: Resolution = { id: 'r', title: 'Study', description: '', category: '', target: 1, unit: '', startDate: '2026-01-01', deadline: '2026-12-31', archived: false, createdAt: '', updatedAt: '' }
const progressEntry = (resolutionId: string, value: number): ProgressEntry => ({
  id: `${resolutionId}-${value}`,
  resolutionId,
  value,
  date: '2026-12-21',
  note: '',
  createdAt: '',
  updatedAt: '',
})

describe('weekly planning', () => {
  it('respects capacity and schedules habit before resolution', () => {
    const plan = buildWeeklyPlan('2026-12-21', settings, [resolution], [], [habit], [])
    expect(plan.days[0].used).toBe(90)
    expect(plan.days[0].items.map(item => item.kind)).toEqual(['habit', 'resolution'])
    expect(plan.days.every(day => day.used <= day.capacity)).toBe(true)
  })
  it('evaluates progress independently for each resolution', () => {
    const other: Resolution = { ...resolution, id: 'other', title: 'Other', target: 1.5 }
    const plan = buildWeeklyPlan(
      '2026-12-21',
      { ...settings, resolutionMinutes: { r: 30, other: 30 } },
      [resolution, other],
      [progressEntry('r', 1), progressEntry('other', 0.5)],
      [],
      [],
    )

    expect(plan.days.flatMap(day => day.items).filter(item => item.kind === 'resolution').map(item => item.id)).toEqual(['other'])
  })
  it('does not treat progress on another resolution as completing a prerequisite', () => {
    const unrelated: Resolution = { ...resolution, id: 'unrelated', title: 'Unrelated' }
    const prerequisite: Resolution = { ...resolution, id: 'prerequisite', title: 'Prerequisite' }
    const dependent: Resolution = { ...resolution, id: 'dependent', title: 'Dependent', target: 2, prerequisiteIds: ['prerequisite'] }
    const plan = buildWeeklyPlan(
      '2026-12-21',
      { ...settings, resolutionMinutes: { unrelated: 15, prerequisite: 30, dependent: 30 } },
      [unrelated, prerequisite, dependent],
      [progressEntry('unrelated', 1)],
      [],
      [],
    )

    expect(plan.unscheduled).toContainEqual({
      kind: 'resolution',
      id: 'dependent',
      title: 'Dependent',
      reason: 'incomplete prerequisite',
    })
    expect(plan.days.flatMap(day => day.items).some(item => item.id === 'dependent')).toBe(false)
  })
  it('explains missing prerequisites and never treats unknown estimates as zero', () => {
    const plan = buildWeeklyPlan('2026-12-21', { ...settings, habitMinutes: {} }, [{ ...resolution, prerequisiteIds: ['missing'] }], [], [habit], [])
    expect(plan.unscheduled.some(item => item.reason === 'incomplete prerequisite')).toBe(true)
    expect(plan.unscheduled.some(item => item.reason === 'missing estimate')).toBe(true)
  })
  it('rejects invalid settings and excludes archived records', () => {
    expect(() => validatePlannerSettings({ ...settings, capacity: [1] })).toThrow()
    expect(buildWeeklyPlan('2026-12-21', settings, [{ ...resolution, archived: true }], [], [{ ...habit, archived: true }], []).days.every(day => day.used === 0)).toBe(true)
  })
})
