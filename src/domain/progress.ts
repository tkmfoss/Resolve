import { milestoneSummary } from './milestones'
import type { ProgressEntry, Resolution } from './types'
import { isFutureDate, validateResolutionDates } from './dates'

export function totalProgress(entries: ProgressEntry[]): number {
  return Math.round(entries.reduce((total, entry) => total + entry.value, 0) * 100) / 100
}

export function progressPercent(total: number, target: number): number {
  return target > 0 ? Math.min(100, Math.max(0, (total / target) * 100)) : 0
}

type ProgressSource = Pick<Resolution, 'target' | 'milestones' | 'milestoneRollup'>

export function resolutionProgress(resolution: ProgressSource, entries: ProgressEntry[]): number {
  if (!resolution.milestoneRollup || !resolution.milestones?.length) return totalProgress(entries)
  const { fraction, next } = milestoneSummary(resolution.milestones)
  if (!next) return resolution.target
  // Keep the unrounded value for completion and pace, even for small targets.
  return Math.min(resolution.target * fraction, resolution.target * (1 - Number.EPSILON))
}

export function displayProgress(total: number): string {
  return String(Number(total.toFixed(2)))
}

export function isResolutionComplete(resolution: ProgressSource, entries: ProgressEntry[]): boolean {
  return resolutionProgress(resolution, entries) >= resolution.target
}

export function validateProgress(value: number, date: string, today?: string): string | undefined {
  if (!Number.isFinite(value) || value <= 0) return 'Progress must be a positive number.'
  if (isFutureDate(date, today)) return 'Progress entries cannot be dated in the future.'
  return undefined
}

export function validateResolution(draft: Pick<Resolution, 'title' | 'target' | 'startDate' | 'deadline'>): string | undefined {
  if (!Number.isFinite(draft.target) || draft.target <= 0) return 'Target must be a positive number.'
  return validateResolutionDates(draft.startDate, draft.deadline)
}
