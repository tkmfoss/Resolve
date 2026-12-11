import { describe, expect, it } from 'vitest'
import { appendSchedule, countScheduledDates, dailyHistory, isScheduled, nextScheduledDate, normalizeRecurrence, normalizeScheduleHistory, previousScheduledDate, scheduledDates, type ScheduleVersion, type Recurrence } from './recurrence'
import { calculateHabitStreaks } from './analytics'

const history = (recurrence: Recurrence, effectiveFrom = '2026-01-01'): ScheduleVersion[] => [{ effectiveFrom, recurrence }]
const check = (date: string) => ({ habitId: 'h', date })

describe('recurrence and schedule history', () => {
  it('preserves legacy daily schedules including the previous week', () => {
    expect(countScheduledDates(undefined, '2026-01-01', '2026-01-07')).toBe(7)
    expect(isScheduled(dailyHistory(), '2026-01-01')).toBe(true)
  })
  it('finds weekly dates inclusively in both directions', () => {
    const h = history({ kind: 'weekly', weekdays: [1, 3, 5] })
    expect(scheduledDates(h, '2026-03-06', '2026-03-12')).toEqual(['2026-03-06', '2026-03-09', '2026-03-11'])
    expect(nextScheduledDate(h, '2026-03-07')).toBe('2026-03-09')
    expect(previousScheduledDate(h, '2026-03-08')).toBe('2026-03-06')
  })
  it('uses calendar days across DST and anchors interval schedules', () => {
    const h = history({ kind: 'interval', every: 2, anchor: '2026-03-07' })
    expect(scheduledDates(h, '2026-03-06', '2026-03-12')).toEqual(['2026-03-07', '2026-03-09', '2026-03-11'])
    expect(previousScheduledDate(h, '2026-03-06')).toBeUndefined()
    expect(nextScheduledDate(h, '2026-03-08')).toBe('2026-03-09')
  })
  it('skips nonexistent monthly dates and handles leap years and year boundaries', () => {
    const h = history({ kind: 'monthly', day: 31 }, '2024-01-01')
    expect(scheduledDates(h, '2024-01-01', '2024-04-30')).toEqual(['2024-01-31', '2024-03-31'])
    expect(nextScheduledDate(h, '2026-12-31')).toBe('2026-12-31')
    expect(nextScheduledDate(h, '2027-01-01')).toBe('2027-01-31')
    expect(nextScheduledDate(history({ kind: 'monthly', day: 29 }, '2024-01-01'), '2024-02-01')).toBe('2024-02-29')
    expect(previousScheduledDate(h, '2024-03-01')).toBe('2024-01-31')
  })
  it('applies inclusive bounds and version boundaries without leaking old rules', () => {
    const h: ScheduleVersion[] = [
      { effectiveFrom: '2026-01-01', recurrence: { kind: 'daily', endDate: '2026-01-03' } },
      { effectiveFrom: '2026-01-06', recurrence: { kind: 'interval', every: 2, anchor: '2026-01-06', startDate: '2026-01-08', endDate: '2026-01-10' } },
    ]
    expect(scheduledDates(h, '2026-01-01', '2026-01-20')).toEqual(['2026-01-01','2026-01-02','2026-01-03','2026-01-08','2026-01-10'])
    expect(nextScheduledDate(h, '2026-01-04')).toBe('2026-01-08')
    expect(previousScheduledDate(h, '2026-01-07')).toBe('2026-01-03')
    expect(nextScheduledDate(h, '2026-01-11')).toBeUndefined()
  })
  it('matches generated occurrences with optimized counts for every rule', () => {
    const rules: Recurrence[] = [
      {kind:'daily',startDate:'2026-01-15'},
      {kind:'weekly',weekdays:[0,2,5]},
      {kind:'interval',every:17,anchor:'2026-01-03'},
      {kind:'monthly',day:31},
    ]
    for (const rule of rules) {
      const h = history(rule)
      expect(countScheduledDates(h, '2025-12-01', '2027-03-31')).toBe(scheduledDates(h,'2025-12-01','2027-03-31').length)
    }
    expect(countScheduledDates(dailyHistory(),'2000-01-01','2099-12-31')).toBe(36525)
  })
  it('validates and canonicalizes schedules and rejects duplicate effective dates', () => {
    expect(normalizeRecurrence({ kind: 'weekly', weekdays: [5, 1, 1] })).toEqual({ kind: 'weekly', weekdays: [1, 5] })
    for (const value of [{ kind: 'weekly', weekdays: [] }, { kind: 'interval', every: 0, anchor: '2026-01-01' }, { kind: 'monthly', day: 32 }, { kind: 'daily', startDate: '2026-02-30' }]) {
      expect(() => normalizeRecurrence(value)).toThrow()
    }
    expect(() => normalizeScheduleHistory([])).toThrow()
    expect(() => normalizeScheduleHistory([...dailyHistory(), ...dailyHistory()])).toThrow()
  })
  it('never rewrites past schedule versions; supports future replacement', () => {
    const initial = history({ kind: 'daily' })
    const v: ScheduleVersion = { effectiveFrom: '2026-01-05', recurrence: { kind: 'weekly', weekdays: [1] } }
    const result = appendSchedule(initial, v, '2026-01-03')
    expect(result[0]).toEqual(initial[0])
    expect(isScheduled(result, '2026-01-04')).toBe(true)
    expect(isScheduled(result, '2026-01-06')).toBe(false)
    expect(() => appendSchedule(result, { ...v, effectiveFrom: '2026-01-03' }, '2026-01-03')).toThrow()
    expect(appendSchedule(result, { ...v, recurrence: { kind: 'daily' } }, '2026-01-03')).toHaveLength(2)
  })
  it('counts expected occurrences and ignores unscheduled historical check-ins', () => {
    const h = history({ kind: 'weekly', weekdays: [1, 3, 5] })
    const data = ['2026-03-02','2026-03-04','2026-03-06','2026-03-07'].map(check)
    expect(calculateHabitStreaks(data, 'h', '2026-03-08', h)).toMatchObject({ currentStreak: 3, longestStreak: 3, checked7d: 3, rate7d: 100 })
    expect(calculateHabitStreaks(data, 'h', '2026-03-09', h).currentStreak).toBe(3)
    expect(calculateHabitStreaks(data, 'h', '2026-03-10', h).currentStreak).toBe(0)
  })
  it('calculates across effective-dated transitions and handles zero expected dates', () => {
    const h = appendSchedule(history({ kind: 'daily' }), { effectiveFrom: '2026-03-06', recurrence: { kind: 'weekly', weekdays: [5] } }, '2026-03-04')
    expect(calculateHabitStreaks(['2026-03-04','2026-03-05','2026-03-06'].map(check), 'h', '2026-03-08', h).currentStreak).toBe(3)
    expect(calculateHabitStreaks([], 'h', '2026-01-01', history({ kind: 'daily' }, '2026-02-01'))).toMatchObject({ currentStreak: 0, rate7d: 0, rate30d: 0 })
  })
})
