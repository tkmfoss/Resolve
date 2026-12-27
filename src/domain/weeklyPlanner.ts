import { parseISO } from 'date-fns'
import { addCalendarDays, isValidDateString } from './dates'
import { isResolutionComplete } from './progress'
import { isScheduled } from './recurrence'
import type { CheckIn, Habit, ProgressEntry, Resolution } from './types'

export type WeeklyPlannerSettings = {
  /** Minutes available per weekday, Sunday first. */
  capacity: number[]
  habitMinutes: Record<string, number>
  resolutionMinutes: Record<string, number>
}
export type PlannedItem = { kind: 'habit' | 'resolution'; id: string; title: string; minutes: number }
export type PlannedDay = { date: string; capacity: number; used: number; items: PlannedItem[] }
export type UnscheduledItem = { kind: 'habit' | 'resolution'; id: string; title: string; date?: string; reason: 'missing estimate' | 'insufficient capacity' | 'incomplete prerequisite' | 'deadline passed' }
export type WeeklyPlan = { days: PlannedDay[]; unscheduled: UnscheduledItem[] }

export function validatePlannerSettings(value: WeeklyPlannerSettings): void {
  if (!Array.isArray(value.capacity) || value.capacity.length !== 7 || value.capacity.some(n => !Number.isInteger(n) || n < 0 || n > 1440)) throw new Error('Availability must contain seven values from 0 to 1440 minutes.')
  for (const estimates of [value.habitMinutes, value.resolutionMinutes]) {
    if (!estimates || typeof estimates !== 'object' || Array.isArray(estimates) || Object.values(estimates).some(n => !Number.isInteger(n) || n < 1 || n > 1440)) throw new Error('Estimates must be whole minutes from 1 to 1440.')
  }
}

/** A resolution is planned once per week; scheduling does not predict completion. */
export function buildWeeklyPlan(start: string, settings: WeeklyPlannerSettings, resolutions: Resolution[], entries: ProgressEntry[], habits: Habit[], checkIns: CheckIn[]): WeeklyPlan {
  if (!isValidDateString(start)) throw new Error('Choose a valid starting date.')
  validatePlannerSettings(settings)
  const days: PlannedDay[] = Array.from({ length: 7 }, (_, i) => {
    const date = addCalendarDays(start, i)
    return { date, capacity: settings.capacity[parseISO(date).getDay()], used: 0, items: [] }
  })
  const unscheduled: UnscheduledItem[] = []
  const activeHabits = habits.filter(h => !h.archived).sort((a, b) => a.id.localeCompare(b.id))
  for (const day of days) for (const habit of activeHabits) {
    if (!isScheduled(habit.scheduleHistory, day.date, habit.breaks) || checkIns.some(c => c.habitId === habit.id && c.date === day.date)) continue
    const minutes = settings.habitMinutes[habit.id]
    if (!minutes) unscheduled.push({ kind: 'habit', id: habit.id, title: habit.title, date: day.date, reason: 'missing estimate' })
    else if (day.used + minutes > day.capacity) unscheduled.push({ kind: 'habit', id: habit.id, title: habit.title, date: day.date, reason: 'insufficient capacity' })
    else { day.items.push({ kind: 'habit', id: habit.id, title: habit.title, minutes }); day.used += minutes }
  }
  const all = new Map(resolutions.map(r => [r.id, r]))
  const entriesByResolution = new Map<string, ProgressEntry[]>()
  for (const entry of entries) {
    const resolutionEntries = entriesByResolution.get(entry.resolutionId) ?? []
    resolutionEntries.push(entry)
    entriesByResolution.set(entry.resolutionId, resolutionEntries)
  }
  const isComplete = (resolution: Resolution) => isResolutionComplete(resolution, entriesByResolution.get(resolution.id) ?? [])
  const active = resolutions.filter(r => !r.archived && !isComplete(r)).sort((a, b) => a.deadline.localeCompare(b.deadline) || a.id.localeCompare(b.id))
  for (const resolution of active) {
    const base = { kind: 'resolution' as const, id: resolution.id, title: resolution.title }
    if ((resolution.prerequisiteIds ?? []).some(id => { const prerequisite = all.get(id); return !prerequisite || !isComplete(prerequisite) })) { unscheduled.push({ ...base, reason: 'incomplete prerequisite' }); continue }
    const minutes = settings.resolutionMinutes[resolution.id]
    if (!minutes) { unscheduled.push({ ...base, reason: 'missing estimate' }); continue }
    const possible = days.filter(day => day.date >= resolution.startDate && day.date <= resolution.deadline)
    const target = possible.find(day => day.used + minutes <= day.capacity)
    if (target) { target.items.push({ ...base, minutes }); target.used += minutes }
    else unscheduled.push({ ...base, reason: resolution.deadline < start ? 'deadline passed' : 'insufficient capacity' })
  }
  return { days, unscheduled }
}
