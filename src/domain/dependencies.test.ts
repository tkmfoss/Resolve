import { describe, expect, it } from 'vitest'
import { planResolutions, readDependencyFields, sameDependencyFields, topologicalOrder } from './dependencies'
import type { Resolution, ProgressEntry } from './types'

const today = '2026-01-01'
const goal = (id: string, overrides: Partial<Resolution> = {}): Resolution => ({
  id, title: id, description: '', category: '', target: 1, unit: '', startDate: today,
  deadline: '2026-01-08', archived: false, createdAt: '', updatedAt: '', remainingDays: 1, ...overrides,
})
const check = (id: string): ProgressEntry => ({
  id: 'entry-' + id, resolutionId: id, value: 1, date: today, note: '', createdAt: '', updatedAt: '',
})

describe('dependency planning', () => {
  it('calculates parallel branches, controlling path and estimated deadline overrun', () => {
    const goals = [
      goal('portfolio', { prerequisiteIds: ['project'], remainingDays: 2 }),
      goal('git', { remainingDays: 2 }),
      goal('project', { prerequisiteIds: ['git', 'fundamentals'], remainingDays: 4 }),
      goal('fundamentals', { remainingDays: 3 }), goal('unrelated'),
    ]
    const plans = planResolutions(goals, [], today)
    expect(plans.get('portfolio')).toMatchObject({
      readiness: 'blocked', earliestStart: '2026-01-08', earliestFinish: '2026-01-09',
      criticalPath: ['fundamentals', 'project', 'portfolio'], slackDays: -1,
    })
    expect(plans.get('project')?.blockers).toEqual(['fundamentals', 'git'])
    expect(plans.get('unrelated')?.readiness).toBe('ready')
    expect(topologicalOrder(goals).map(r => r.id)).toEqual(topologicalOrder([...goals].reverse()).map(r => r.id))
  })
  it('handles diamond-shaped graphs without counting shared work twice and resolves ties deterministically', () => {
    const goals = [goal('root'), goal('a', { prerequisiteIds: ['root'] }), goal('b', { prerequisiteIds: ['root'] }),
      goal('end', { prerequisiteIds: ['b', 'a'] })]
    expect(planResolutions(goals, [], today).get('end')).toMatchObject({
      earliestFinish: '2026-01-03', criticalPath: ['root', 'a', 'end'], slackDays: 5,
    })
  })
  it.each([
    ['self', [goal('a', { prerequisiteIds: ['a'] })], /itself/],
    ['missing', [goal('a', { prerequisiteIds: ['b'] })], /no longer exists/],
    ['duplicate', [goal('a', { prerequisiteIds: ['b', 'b'] }), goal('b')], /unique/],
    ['cycle', [goal('a', { prerequisiteIds: ['c'] }), goal('b', { prerequisiteIds: ['a'] }), goal('c', { prerequisiteIds: ['b'] })], /cycle/],
  ] as const)('rejects %s graph', (_label, resolutions, error) => {
    expect(() => topologicalOrder([...resolutions])).toThrow(error)
  })
  it('updates readiness after completion and reopening, including archived and milestone-complete prerequisites', () => {
    const parent = goal('a', { archived: true })
    const child = goal('b', { prerequisiteIds: ['a'] })
    expect(planResolutions([parent, child], [], today).get('b')?.projection).toBe('unavailable')
    expect(planResolutions([parent, child], [check('a')], today).get('b')).toMatchObject({ readiness: 'ready', earliestFinish: today })
    expect(planResolutions([parent, child], [], today).get('b')?.readiness).toBe('blocked')
    const milestone = { id: 'm', title: 'Done', weight: 1, completed: true }
    expect(planResolutions([{ ...parent, milestones: [milestone], milestoneRollup: true }, child], [], today).get('b')?.readiness).toBe('ready')
  })
  it('propagates unknown duration without inventing finish dates', () => {
    const goals = [goal('a', { remainingDays: null }), goal('b', { prerequisiteIds: ['a'] }), goal('c', { prerequisiteIds: ['b'] })]
    expect(planResolutions(goals, [], today).get('c')).toMatchObject({ projection: 'missing-estimate' })
    expect(planResolutions(goals, [], today).get('c')?.earliestFinish).toBeUndefined()
  })
  it('honors start dates, leap days, DST boundaries, absent deadlines and projection bounds', () => {
    const leap = planResolutions([goal('a', { startDate: '2028-02-28', deadline: '', remainingDays: 2 })], [], today).get('a')
    expect(leap?.earliestFinish).toBe('2028-02-29')
    expect(leap?.slackDays).toBeUndefined()
    expect(planResolutions([goal('a', { startDate: '2026-03-07', deadline: '2026-03-09', remainingDays: 3 })], [], today).get('a')).toMatchObject({ earliestFinish: '2026-03-09', slackDays: 0 })
    expect(planResolutions([goal('a', { remainingDays: Number.MAX_SAFE_INTEGER })], [], today).get('a')?.projection).toBe('out-of-range')
  })
  it('preserves omitted fields, distinguishes explicit clears, and rejects invalid values', () => {
    const old = { prerequisiteIds: ['b', 'a'], remainingDays: 5 }
    expect(readDependencyFields({}, old)).toEqual({ prerequisiteIds: ['a', 'b'], remainingDays: 5 })
    expect(readDependencyFields({ prerequisiteIds: [], remainingDays: null }, old)).toEqual({ prerequisiteIds: [], remainingDays: null })
    expect(sameDependencyFields(old, { prerequisiteIds: ['a', 'b'], remainingDays: 5 })).toBe(true)
    for (const days of [0, -1, 1.5, Infinity, '2']) expect(() => readDependencyFields({ remainingDays: days })).toThrow()
    expect(() => readDependencyFields({ prerequisiteIds: [1] })).toThrow()
  })
})
