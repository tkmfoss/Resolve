import type { HabitBreak } from './breaks'
import { addDays, differenceInCalendarDays, parseISO } from 'date-fns'
import { isValidDateString, localDateString } from './dates'
import { progressPercent, resolutionProgress } from './progress'
import { countScheduledDates, isScheduled, previousScheduledDate, type ScheduleVersion } from './recurrence'
import type { CheckIn, ProgressEntry, Resolution } from './types'

export interface HabitStreakSummary {
  currentStreak: number
  longestStreak: number
  expected7d: number
  expected30d: number
  rate7d: number
  rate30d: number
  checked7d: number
  checked30d: number
  lastCheckInDate: string | null
}

export type PaceStatus = 'completed' | 'ahead' | 'on-track' | 'behind' | 'overdue' | 'not-started'

export interface ResolutionPace {
  status: PaceStatus
  total: number
  target: number
  remaining: number
  percentComplete: number
  expectedPercent: number
  deltaPercent: number
  daysTotal: number
  daysElapsed: number
  daysRemaining: number
  requiredDailyRate: number | null
  currentDailyRate: number
  projectedCompletionDate: string | null
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

/** Shift a `yyyy-MM-dd` local calendar date by `offsetDays` without UTC drift. */
export function shiftLocalDate(dateStr: string, offsetDays: number): string {
  return localDateString(addDays(parseISO(dateStr), offsetDays))
}

/** Return the last `days` local `yyyy-MM-dd` dates in ascending order ending on `today`. */
export function recentLocalDates(days: number, today = localDateString()): string[] {
  if (days <= 0) return []
  return Array.from({ length: days }, (_, index) => shiftLocalDate(today, index - (days - 1)))
}

/** Calculate current/longest streaks and 7d/30d consistency rates for one habit. */
export function calculateHabitStreaks(
  checkIns: Pick<CheckIn, 'habitId' | 'date'>[],
  habitId: string,
  today = localDateString(),
  history?: readonly ScheduleVersion[],
  breaks?: readonly HabitBreak[],
): HabitStreakSummary {
  const uniqueDates = [...new Set(checkIns
    .filter(item => item.habitId === habitId && isValidDateString(item.date) && item.date <= today && isScheduled(history, item.date, breaks))
    .map(item => item.date))].sort()
  const dateSet = new Set(uniqueDates)
  const previous = (day: string) => previousScheduledDate(history, shiftLocalDate(day, -1), breaks)
  let cursor = previousScheduledDate(history, today, breaks)
  // Today's occurrence is not missed until the day ends.
  if (cursor === today && !dateSet.has(today)) cursor = previous(today)
  let currentStreak = 0
  while (cursor && dateSet.has(cursor)) {
    currentStreak++
    cursor = previous(cursor)
  }
  let longestStreak = 0
  let run = 0
  for (let i = 0; i < uniqueDates.length; i++) {
    run = i > 0 && previous(uniqueDates[i]) === uniqueDates[i - 1] ? run + 1 : 1
    longestStreak = Math.max(longestStreak, run)
  }
  const start7d = shiftLocalDate(today, -6)
  const start30d = shiftLocalDate(today, -29)
  const checked7d = uniqueDates.filter(day => day >= start7d).length
  const checked30d = uniqueDates.filter(day => day >= start30d).length
  const expected7d = countScheduledDates(history, start7d, today, breaks)
  const expected30d = countScheduledDates(history, start30d, today, breaks)
  return {
    currentStreak, longestStreak, checked7d, checked30d, expected7d, expected30d,
    rate7d: expected7d ? Math.round(checked7d / expected7d * 100) : 0,
    rate30d: expected30d ? Math.round(checked30d / expected30d * 100) : 0,
    lastCheckInDate: uniqueDates[uniqueDates.length - 1] ?? null,
  }
}

/** Compute expected vs actual progress pace and projected completion for a resolution. */
export function calculateResolutionPace(
  resolution: Resolution,
  entries: ProgressEntry[],
  today = localDateString(),
): ResolutionPace {
  const total = resolutionProgress(resolution, entries)
  const target = resolution.target
  const remaining = Math.max(0, round2(target - total))
  const percentComplete = round1(progressPercent(total, target))

  const start = parseISO(resolution.startDate)
  const end = parseISO(resolution.deadline)
  const now = parseISO(today)
  const daysTotal = Math.max(1, differenceInCalendarDays(end, start) + 1)

  if (total >= target && target > 0) {
    const daysElapsed = today < resolution.startDate
      ? 0
      : Math.min(daysTotal, Math.max(1, differenceInCalendarDays(now, start) + 1))
    return {
      status: 'completed',
      total,
      target,
      remaining: 0,
      percentComplete: 100,
      expectedPercent: Math.min(100, round1((daysElapsed / daysTotal) * 100)),
      deltaPercent: round1(100 - Math.min(100, (daysElapsed / daysTotal) * 100)),
      daysTotal,
      daysElapsed,
      daysRemaining: Math.max(0, differenceInCalendarDays(end, now)),
      requiredDailyRate: 0,
      currentDailyRate: daysElapsed > 0 ? round2(total / daysElapsed) : round2(total),
      projectedCompletionDate: null,
    }
  }

  if (today < resolution.startDate) {
    const currentDailyRate = 0
    return {
      status: total > 0 ? 'ahead' : 'not-started',
      total,
      target,
      remaining,
      percentComplete,
      expectedPercent: 0,
      deltaPercent: percentComplete,
      daysTotal,
      daysElapsed: 0,
      daysRemaining: Math.max(1, differenceInCalendarDays(end, now) + 1),
      requiredDailyRate: round2(remaining / daysTotal),
      currentDailyRate,
      projectedCompletionDate: null,
    }
  }

  if (today > resolution.deadline) {
    const currentDailyRate = round2(total / daysTotal)
    return {
      status: 'overdue',
      total,
      target,
      remaining,
      percentComplete,
      expectedPercent: 100,
      deltaPercent: round1(percentComplete - 100),
      daysTotal,
      daysElapsed: daysTotal,
      daysRemaining: 0,
      requiredDailyRate: null,
      currentDailyRate,
      projectedCompletionDate: currentDailyRate > 0 ? shiftLocalDate(today, Math.ceil(remaining / currentDailyRate)) : null,
    }
  }

  const daysElapsed = Math.max(1, differenceInCalendarDays(now, start) + 1)
  const daysRemaining = Math.max(1, differenceInCalendarDays(end, now) + 1)
  const expectedPercent = Math.min(100, round1((daysElapsed / daysTotal) * 100))
  const deltaPercent = round1(percentComplete - expectedPercent)
  const status: PaceStatus = deltaPercent >= 5 ? 'ahead' : deltaPercent <= -5 ? 'behind' : 'on-track'
  const currentDailyRate = round2(total / daysElapsed)
  const requiredDailyRate = round2(remaining / daysRemaining)
  const projectedCompletionDate =
    currentDailyRate > 0 ? shiftLocalDate(today, Math.ceil(remaining / currentDailyRate)) : null

  return {
    status,
    total,
    target,
    remaining,
    percentComplete,
    expectedPercent,
    deltaPercent,
    daysTotal,
    daysElapsed,
    daysRemaining,
    requiredDailyRate,
    currentDailyRate,
    projectedCompletionDate,
  }
}
