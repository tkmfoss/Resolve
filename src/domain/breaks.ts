import { addCalendarDays, isValidDateString } from './dates'

export type HabitBreak = { start: string; end: string }

export function breakOn(breaks: readonly HabitBreak[] | undefined, day: string) {
  return breaks?.find(range => range.start <= day && day <= range.end)
}

/** Validate historical ranges too. Only new requests are limited to today onward. */
export function normalizeBreaks(value: unknown): HabitBreak[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error('Invalid habit breaks.')
  const ranges = value.map((item): HabitBreak => {
    if (!item || typeof item.start !== 'string' || typeof item.end !== 'string' ||
      !isValidDateString(item.start) || !isValidDateString(item.end) ||
      item.start < '0001-01-01' || item.end > '9999-12-31' || item.end < item.start) {
      throw new Error('Enter valid break dates. The end cannot precede the start.')
    }
    return { start: item.start, end: item.end }
  }).sort((a, b) => a.start.localeCompare(b.start))
  if (ranges.some((range, i) => i > 0 && range.start <= ranges[i - 1].end)) {
    throw new Error('Breaks cannot overlap.')
  }
  return ranges
}

export type BreakChange = { action: 'schedule' | 'cancel' | 'resume'; range: HabitBreak }

export function changeBreaks(existing: readonly HabitBreak[] = [], change: BreakChange, today: string): HabitBreak[] {
  const { action, range } = change
  if (action === 'schedule') {
    if (range.start < today) throw new Error('Breaks must start today or later.')
    return normalizeBreaks([...existing, range])
  }

  const match = existing.find(b => b.start === range.start && b.end === range.end)
  const allowedAction = range.start > today ? 'cancel' : 'resume'
  if (!match || range.end < today || action !== allowedAction) {
    throw new Error('This break has changed. Refresh and try again.')
  }
  const remaining = existing.filter(b => b !== match)
  if (range.start < today) remaining.push({ start: range.start, end: addCalendarDays(today, -1) })
  return normalizeBreaks(remaining)
}
