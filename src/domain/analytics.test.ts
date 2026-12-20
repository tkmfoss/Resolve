import { describe, expect, it } from 'vitest'
import { calculateHabitStreaks, calculateResolutionPace, recentLocalDates, shiftLocalDate } from './analytics'
import type { CheckIn, ProgressEntry, Resolution } from './types'

const checkIn = (habitId: string, date: string): CheckIn => ({
  id: `${habitId}-${date}`,
  habitId,
  date,
  createdAt: `${date}T09:00:00.000Z`,
})

const makeResolution = (overrides: Partial<Resolution> = {}): Resolution => ({
  id: 'res-1',
  title: 'Run 100 km',
  description: '',
  category: 'Fitness',
  target: 100,
  unit: 'km',
  startDate: '2026-12-01',
  deadline: '2026-12-10',
  archived: false,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...overrides,
})

const makeEntry = (value: number, date: string): ProgressEntry => ({
  id: `${value}-${date}`,
  resolutionId: 'res-1',
  value,
  date,
  note: '',
  createdAt: `${date}T10:00:00.000Z`,
  updatedAt: `${date}T10:00:00.000Z`,
})

describe('recentLocalDates and shiftLocalDate', () => {
  it('handles month and year boundaries cleanly', () => {
    expect(shiftLocalDate('2026-03-01', -1)).toBe('2026-02-28')
    expect(shiftLocalDate('2027-01-02', -3)).toBe('2026-12-30')
    expect(recentLocalDates(4, '2026-12-02')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ])
  })
})

describe('calculateHabitStreaks', () => {
  it('returns zeroes when there are no check-ins', () => {
    expect(calculateHabitStreaks([], 'h1', '2026-12-08')).toEqual({
      currentStreak: 0,
      longestStreak: 0,
      expected7d: 7,
      expected30d: 30,
      rate7d: 0,
      rate30d: 0,
      checked7d: 0,
      checked30d: 0,
      lastCheckInDate: null,
    })
  })

  it('preserves active streak when yesterday is checked in and today is pending', () => {
    const items = [
      checkIn('h1', '2026-12-05'),
      checkIn('h1', '2026-12-06'),
      checkIn('h1', '2026-12-07'),
      checkIn('other', '2026-12-08'),
    ]
    const result = calculateHabitStreaks(items, 'h1', '2026-12-08')
    expect(result.currentStreak).toBe(3)
    expect(result.longestStreak).toBe(3)
    expect(result.checked7d).toBe(3)
    expect(result.rate7d).toBe(43)
    expect(result.lastCheckInDate).toBe('2026-12-07')
  })

  it('resets current streak after a missed day while keeping longest streak and deduplicating dates', () => {
    const items = [
      checkIn('h1', '2026-11-28'),
      checkIn('h1', '2026-11-29'),
      checkIn('h1', '2026-11-30'),
      checkIn('h1', '2026-12-01'),
      checkIn('h1', '2026-12-01'),
      checkIn('h1', '2026-12-06'),
      checkIn('h1', '2026-12-08'),
    ]
    const result = calculateHabitStreaks(items, 'h1', '2026-12-08')
    expect(result.currentStreak).toBe(1)
    expect(result.longestStreak).toBe(4)
    expect(result.checked7d).toBe(2)
    expect(result.checked30d).toBe(6)
    expect(result.rate30d).toBe(20)
  })

  it('breaks current streak when neither today nor yesterday has a check-in', () => {
    const items = [checkIn('h1', '2026-12-05'), checkIn('h1', '2026-12-06')]
    const result = calculateHabitStreaks(items, 'h1', '2026-12-08')
    expect(result.currentStreak).toBe(0)
    expect(result.longestStreak).toBe(2)
  })
})

describe('calculateResolutionPace', () => {
  it('detects on-track, ahead, and behind statuses mid-range', () => {
    const res = makeResolution({ startDate: '2026-12-01', deadline: '2026-12-10', target: 100 })

    const onTrack = calculateResolutionPace(res, [makeEntry(50, '2026-12-05')], '2026-12-05')
    expect(onTrack.status).toBe('on-track')
    expect(onTrack.expectedPercent).toBe(50)
    expect(onTrack.daysRemaining).toBe(6)
    expect(onTrack.requiredDailyRate).toBe(8.33)
    expect(onTrack.projectedCompletionDate).toBe('2026-12-10')

    const ahead = calculateResolutionPace(res, [makeEntry(70, '2026-12-05')], '2026-12-05')
    expect(ahead.status).toBe('ahead')
    expect(ahead.deltaPercent).toBe(20)

    const behind = calculateResolutionPace(res, [makeEntry(20, '2026-12-05')], '2026-12-05')
    expect(behind.status).toBe('behind')
    expect(behind.deltaPercent).toBe(-30)
  })

  it('handles completed, not-started, and overdue resolutions', () => {
    const res = makeResolution({ startDate: '2026-12-01', deadline: '2026-12-10', target: 50 })

    expect(calculateResolutionPace(res, [makeEntry(55, '2026-12-04')], '2026-12-04').status).toBe('completed')
    expect(calculateResolutionPace(res, [], '2026-11-28').status).toBe('not-started')

    const overdue = calculateResolutionPace(res, [makeEntry(25, '2026-12-05')], '2026-12-12')
    expect(overdue.status).toBe('overdue')
    expect(overdue.daysRemaining).toBe(0)
    expect(overdue.requiredDailyRate).toBeNull()
    expect(overdue.projectedCompletionDate).toBe('2026-12-22')
  })
})
