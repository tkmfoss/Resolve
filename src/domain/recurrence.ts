import { breakOn, type HabitBreak } from './breaks'
import { parseISO } from 'date-fns'
import { addCalendarDays, calendarDaysBetween, isValidDateString } from './dates'

export type Recurrence = (
  | { kind: 'daily' }
  | { kind: 'weekly'; weekdays: number[] }
  | { kind: 'interval'; every: number; anchor: string }
  | { kind: 'monthly'; day: number }
) & { startDate?: string; endDate?: string }

export type ScheduleVersion = { effectiveFrom: string; recurrence: Recurrence }
export const FIRST_DATE = '0001-01-01'
export const LAST_DATE = '9999-12-31'

export function dailyHistory(): ScheduleVersion[] {
  return [{ effectiveFrom: FIRST_DATE, recurrence: { kind: 'daily' } }]
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function date(value: unknown): value is string {
  return typeof value === 'string' && value >= FIRST_DATE && value <= LAST_DATE && isValidDateString(value)
}
function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

/** Validate and canonicalize untrusted schedules (also used at the backup boundary). */
export function normalizeRecurrence(value: unknown): Recurrence {
  if (!object(value)) throw new Error('Invalid recurrence.')
  const { startDate, endDate } = value
  if ((startDate !== undefined && !date(startDate)) || (endDate !== undefined && !date(endDate)) ||
      (typeof startDate === 'string' && typeof endDate === 'string' && endDate < startDate)) {
    throw new Error('Enter valid schedule dates; the end cannot precede the start.')
  }
  const bounds = { ...(date(startDate) ? { startDate } : {}), ...(date(endDate) ? { endDate } : {}) }
  switch (value.kind) {
    case 'daily': return { kind: 'daily', ...bounds }
    case 'weekly': {
      if (!Array.isArray(value.weekdays) || !value.weekdays.length || !value.weekdays.every(d => integer(d, 0, 6))) {
        throw new Error('Select at least one weekday.')
      }
      return { kind: 'weekly', weekdays: [...new Set<number>(value.weekdays)].sort((a, b) => a - b), ...bounds }
    }
    case 'interval':
      if (!integer(value.every, 1, 3650) || !date(value.anchor)) throw new Error('Enter an interval of 1–3650 days and a valid anchor date.')
      return { kind: 'interval', every: value.every, anchor: value.anchor, ...bounds }
    case 'monthly':
      if (!integer(value.day, 1, 31)) throw new Error('Enter a monthly day from 1 to 31.')
      return { kind: 'monthly', day: value.day, ...bounds }
    default: throw new Error('Unknown recurrence type.')
  }
}

export function normalizeScheduleHistory(value: unknown): ScheduleVersion[] {
  if (value === undefined) return dailyHistory()
  if (!Array.isArray(value) || value.length === 0) throw new Error('Schedule history must contain at least one version.')
  const history = value.map(item => {
    if (!object(item) || !date(item.effectiveFrom)) throw new Error('Invalid schedule effective date.')
    return { effectiveFrom: item.effectiveFrom, recurrence: normalizeRecurrence(item.recurrence) }
  }).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
  if (history.some((v, i) => i > 0 && history[i - 1].effectiveFrom === v.effectiveFrom)) throw new Error('Duplicate schedule effective date.')
  return history
}

export function scheduleAt(history: readonly ScheduleVersion[] | undefined, day: string): Recurrence | undefined {
  if (!history) return { kind: 'daily' }
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].effectiveFrom <= day) return history[i].recurrence
  }
}

export function isScheduled(history: readonly ScheduleVersion[] | undefined, day: string, breaks?: readonly HabitBreak[]): boolean {
  if (breakOn(breaks, day)) return false
  const rule = scheduleAt(history, day)
  if (!rule || !date(day) || (rule.startDate && day < rule.startDate) || (rule.endDate && day > rule.endDate)) return false
  switch (rule.kind) {
    case 'daily': return true
    case 'weekly': return rule.weekdays.includes(parseISO(day).getDay())
    case 'interval': return day >= rule.anchor && calendarDaysBetween(rule.anchor, day) % rule.every === 0
    case 'monthly': return Number(day.slice(8)) === rule.day
  }
}

const later = (a: string, b: string) => a > b ? a : b
const earlier = (a: string, b: string) => a < b ? a : b

function move(day: string, delta: number): string | undefined {
  // Guard the four-digit supported calendar range before formatting.
  if (delta > calendarDaysBetween(day, LAST_DATE) || delta < -calendarDaysBetween(FIRST_DATE, day)) return undefined
  return addCalendarDays(day, delta)
}

function occurrence(rule: Recurrence, lower: string, upper: string, forward: boolean): string | undefined {
  let lo = later(lower, rule.startDate ?? FIRST_DATE)
  const hi = earlier(upper, rule.endDate ?? LAST_DATE)
  if (rule.kind === 'interval') lo = later(lo, rule.anchor)
  if (lo > hi) return
  const edge = forward ? lo : hi
  let candidate: string | undefined
  switch (rule.kind) {
    case 'daily': candidate = edge; break
    case 'weekly': {
      const weekday = parseISO(edge).getDay()
      const offset = Math.min(...rule.weekdays.map(d => (forward ? d - weekday + 7 : weekday - d + 7) % 7))
      candidate = move(edge, forward ? offset : -offset)
      break
    }
    case 'interval': {
      const remainder = calendarDaysBetween(rule.anchor, edge) % rule.every
      candidate = move(edge, forward ? (rule.every - remainder) % rule.every : -remainder)
      break
    }
    case 'monthly': {
      // Skip missing dates (e.g. February 31); never clamp to a different day.
      let monthIndex = Number(edge.slice(0, 4)) * 12 + Number(edge.slice(5, 7)) - 1
      const limit = forward ? Number(hi.slice(0, 4)) * 12 + Number(hi.slice(5, 7)) - 1 : Number(lo.slice(0, 4)) * 12 + Number(lo.slice(5, 7)) - 1
      while (forward ? monthIndex <= limit : monthIndex >= limit) {
        const day = String(Math.floor(monthIndex / 12)).padStart(4, '0') + '-' + String(monthIndex % 12 + 1).padStart(2, '0') + '-' + String(rule.day).padStart(2, '0')
        if (date(day) && day >= lo && day <= hi) { candidate = day; break }
        monthIndex += forward ? 1 : -1
      }
      break
    }
  }
  return candidate && candidate >= lo && candidate <= hi ? candidate : undefined
}

function findOccurrence(history: readonly ScheduleVersion[] | undefined, day: string, forward: boolean): string | undefined {
  if (!date(day)) return
  const versions = history ?? dailyHistory()
  for (let step = 0; step < versions.length; step++) {
    const i = forward ? step : versions.length - 1 - step
    const version = versions[i]
    const end = versions[i + 1] ? move(versions[i + 1].effectiveFrom, -1) : LAST_DATE
    if (!end) continue
    const lo = forward ? later(day, version.effectiveFrom) : version.effectiveFrom
    const hi = forward ? end : earlier(day, end)
    if (lo > hi) continue
    const result = occurrence(version.recurrence, lo, hi, forward)
    if (result) return result
  }
}

// Jump over the entire break, then resolve the schedule version at the new date.
function find(history: readonly ScheduleVersion[] | undefined, day: string, forward: boolean, breaks?: readonly HabitBreak[]) {
  let result = findOccurrence(history, day, forward)
  while (result) {
    const range = breakOn(breaks, result)
    if (!range) return result
    const edge = forward ? move(range.end, 1) : move(range.start, -1)
    if (!edge) return
    result = findOccurrence(history, edge, forward)
  }
}

/** Inclusive searches; pass day +/- 1 for strictly next/previous. */
export const nextScheduledDate = (history: readonly ScheduleVersion[] | undefined, day: string, breaks?: readonly HabitBreak[]) => find(history, day, true, breaks)
export const previousScheduledDate = (history: readonly ScheduleVersion[] | undefined, day: string, breaks?: readonly HabitBreak[]) => find(history, day, false, breaks)

export function scheduledDates(history: readonly ScheduleVersion[] | undefined, from: string, to: string, breaks?: readonly HabitBreak[]): string[] {
  if (!date(from) || !date(to) || from > to) return []
  const result: string[] = []
  let day = nextScheduledDate(history, from, breaks)
  while (day && day <= to) {
    result.push(day)
    const after = move(day, 1)
    day = after ? nextScheduledDate(history, after, breaks) : undefined
  }
  return result
}

export function countScheduledDates(history: readonly ScheduleVersion[] | undefined, from: string, to: string, breaks?: readonly HabitBreak[]): number {
  let count = countOccurrences(history, from, to)
  if (!count) return 0
  // Persisted ranges are disjoint. Subtract only the occurrences within each intersection.
  for (const range of breaks ?? []) {
    if (range.start <= to && range.end >= from) {
      count -= countOccurrences(history, later(from, range.start), earlier(to, range.end))
    }
  }
  return count
}

function countOccurrences(history: readonly ScheduleVersion[] | undefined, from: string, to: string): number {
  if (!date(from) || !date(to) || from > to) return 0
  const versions = history ?? dailyHistory()
  let count = 0
  for (let i = 0; i < versions.length; i++) {
    const { effectiveFrom, recurrence: rule } = versions[i]
    const end = versions[i + 1] ? move(versions[i + 1].effectiveFrom, -1) : LAST_DATE
    if (!end) continue
    let lo = later(later(from, effectiveFrom), rule.startDate ?? FIRST_DATE)
    const hi = earlier(earlier(to, end), rule.endDate ?? LAST_DATE)
    if (rule.kind === 'interval') lo = later(lo, rule.anchor)
    if (lo > hi) continue
    const days = calendarDaysBetween(lo, hi) + 1
    if (rule.kind === 'daily') {
      count += days
    } else if (rule.kind === 'weekly') {
      const weekday = parseISO(lo).getDay()
      count += Math.floor(days / 7) * rule.weekdays.length
      count += rule.weekdays.filter(day => (day - weekday + 7) % 7 < days % 7).length
    } else if (rule.kind === 'interval') {
      const first = occurrence(rule, lo, hi, true)
      if (first) count += Math.floor(calendarDaysBetween(first, hi) / rule.every) + 1
    } else {
      // Monthly counts visit only the matching month dates, not every day.
      let cursor = occurrence(rule, lo, hi, true)
      while (cursor) {
        count++
        const after = move(cursor, 1)
        cursor = after && after <= hi ? occurrence(rule, after, hi, true) : undefined
      }
    }
  }
  return count
}

/** Only add/replace future versions; never rewrite completed or past dates. */
export function appendSchedule(history: readonly ScheduleVersion[] | undefined, version: ScheduleVersion, today: string): ScheduleVersion[] {
  const existing = normalizeScheduleHistory(history)
  const next = normalizeScheduleHistory([version])[0]
  if (next.effectiveFrom <= today) throw new Error('Schedule changes must start tomorrow or later.')
  const latest = existing[existing.length - 1]
  if (next.effectiveFrom < latest.effectiveFrom) throw new Error('Choose a date on or after the latest planned schedule.')
  return [...existing.filter(v => v.effectiveFrom !== next.effectiveFrom), next]
}

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export function describeRecurrence(rule: Recurrence): string {
  const label = rule.kind === 'daily' ? 'Daily' : rule.kind === 'weekly' ? rule.weekdays.map(d => weekdays[d]).join(', ') :
    rule.kind === 'interval' ? 'Every ' + rule.every + ' day(s), from ' + rule.anchor : 'Monthly on day ' + rule.day + ' (skip missing dates)'
  return label + (rule.startDate ? ' · from ' + rule.startDate : '') + (rule.endDate ? ' · until ' + rule.endDate : '')
}
