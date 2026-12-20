import { expect, it } from 'vitest'
import { calculateHabitStreaks } from './analytics'
import { changeBreaks, normalizeBreaks } from './breaks'
import {
  countScheduledDates, isScheduled, nextScheduledDate, previousScheduledDate, scheduledDates, type ScheduleVersion,
} from './recurrence'

const range = { start: '2026-01-05', end: '2026-01-11' }
const history: ScheduleVersion[] = [
  { effectiveFrom: '2026-01-01', recurrence: { kind: 'interval', every: 3, anchor: '2026-01-01' } },
]

it('preserves the anchor, skips both missed occurrences and never awards free days', () => {
  const checks = ['2026-01-01', '2026-01-04', '2026-01-13'].map(date => ({ habitId: 'h', date }))
  expect(calculateHabitStreaks(checks, 'h', '2026-01-13', history)).toMatchObject({ currentStreak: 1, rate7d: 33 })
  expect(calculateHabitStreaks(checks, 'h', '2026-01-11', history, [range])).toMatchObject({
    currentStreak: 2, expected7d: 0, checked7d: 0,
  })
  expect(calculateHabitStreaks(checks, 'h', '2026-01-13', history, [range])).toMatchObject({
    currentStreak: 3, longestStreak: 3, expected7d: 1, rate7d: 100, expected30d: 3, rate30d: 100,
  })
  expect(calculateHabitStreaks(checks, 'h', '2026-01-17', history, [range]).currentStreak).toBe(0)
})

it('uses the new schedule after adjacent breaks spanning a version change', () => {
  const versions: ScheduleVersion[] = [...history, {
    effectiveFrom: '2026-01-08', recurrence: { kind: 'weekly', weekdays: [1], endDate: '2026-01-19' },
  }]
  const breaks = [range, { start: '2026-01-12', end: '2026-01-13' }]
  const dates = scheduledDates(versions, '2026-01-01', '2026-01-31', breaks)
  expect(dates).toEqual(['2026-01-01', '2026-01-04', '2026-01-19'])
  expect(countScheduledDates(versions, '2026-01-01', '2026-01-31', breaks)).toBe(dates.length)
  expect(nextScheduledDate(versions, range.start, breaks)).toBe('2026-01-19')
  expect(previousScheduledDate(versions, '2026-01-13', breaks)).toBe('2026-01-04')
  expect(isScheduled(versions, '2026-01-12', breaks)).toBe(false)
  expect(nextScheduledDate(versions, range.start, [{ ...range, end: '2026-01-20' }])).toBeUndefined()
})

it('handles leap days and the spring and fall DST boundaries by local date', () => {
  const monthly: ScheduleVersion[] = [{ effectiveFrom: '2024-01-01', recurrence: { kind: 'monthly', day: 29 } }]
  const leap = [{ start: '2024-02-29', end: '2024-02-29' }]
  expect(nextScheduledDate(monthly, '2024-02-01', leap)).toBe('2024-03-29')
  expect(countScheduledDates(monthly, '2024-01-01', '2024-03-31', leap)).toBe(2)
  for (const [start, end, next] of [['2026-03-07', '2026-03-09', '2026-03-10'], ['2026-10-31', '2026-11-02', '2026-11-03']]) {
    expect(scheduledDates(undefined, start, next, [{ start, end }])).toEqual([next])
    expect(countScheduledDates(undefined, start, next, [{ start, end }])).toBe(1)
  }
})

it('keeps past break days immutable and rejects stale requests and overlapping ranges', () => {
  const today = '2026-01-09'
  expect(changeBreaks([range], { action: 'resume', range }, today)).toEqual([{ ...range, end: '2026-01-08' }])
  expect(changeBreaks([range], { action: 'resume', range }, range.start)).toEqual([])
  expect(() => changeBreaks([range], { action: 'cancel', range }, today)).toThrow()
  expect(() => changeBreaks([], { action: 'schedule', range }, today)).toThrow()
  expect(() => changeBreaks([range], { action: 'resume', range }, '2026-01-12')).toThrow()
  expect(() => normalizeBreaks([range, { start: range.end, end: range.end }])).toThrow()
  expect(() => normalizeBreaks([{ start: range.end, end: range.start }])).toThrow()
  expect(() => normalizeBreaks([{ start: '2026-02-29', end: '2026-03-01' }])).toThrow()
})
