import { addCalendarDays, calendarDaysBetween } from './dates'
import { isResolutionComplete } from './progress'
import type { ProgressEntry, Resolution } from './types'

type Fields = Pick<Resolution, 'prerequisiteIds' | 'remainingDays'>
type RawFields = { prerequisiteIds?: unknown; remainingDays?: unknown }
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

/** Omission preserves legacy values; [] and null explicitly clear fields. */
export function readDependencyFields(source: RawFields, local?: Fields): Fields {
  const ids = source.prerequisiteIds === undefined ? local?.prerequisiteIds : source.prerequisiteIds
  const days = source.remainingDays === undefined ? local?.remainingDays : source.remainingDays
  const result: Fields = {}
  if (ids !== undefined) {
    if (!Array.isArray(ids) || !ids.every(id => typeof id === 'string' && id.trim()) ||
        new Set(ids).size !== ids.length) throw new Error('Prerequisites must have unique, non-blank IDs.')
    result.prerequisiteIds = [...ids].sort(compare)
  }
  if (days !== undefined) {
    if (days !== null && (typeof days !== 'number' || !Number.isSafeInteger(days) || days <= 0)) {
      throw new Error('Remaining duration must be a positive whole number of days.')
    }
    result.remainingDays = days
  }
  return result
}

export function sameDependencyFields(a: Fields, b: Fields): boolean {
  const left = [...(a.prerequisiteIds ?? [])].sort(compare)
  const right = [...(b.prerequisiteIds ?? [])].sort(compare)
  return left.length === right.length && left.every((id, i) => id === right[i]) &&
    (a.remainingDays ?? null) === (b.remainingDays ?? null)
}

/** Kahn traversal; stable independent of input order, linear traversal after sorting. */
export function topologicalOrder(resolutions: Resolution[]): Resolution[] {
  const byId = new Map(resolutions.map(r => [r.id, r]))
  if (byId.size !== resolutions.length) throw new Error('Resolution IDs must be unique.')
  const indegree = new Map<string, number>()
  const successors = new Map<string, string[]>()
  for (const r of [...resolutions].sort((a, b) => compare(a.id, b.id))) {
    const ids = readDependencyFields(r).prerequisiteIds ?? []
    indegree.set(r.id, ids.length)
    for (const id of ids) {
      if (id === r.id) throw new Error('A resolution cannot depend on itself.')
      if (!byId.has(id)) throw new Error('A prerequisite for “' + r.title + '” no longer exists.')
      const children = successors.get(id) ?? []
      children.push(r.id)
      successors.set(id, children)
    }
  }
  const queue = [...indegree.keys()].filter(id => indegree.get(id) === 0)
  const ordered: Resolution[] = []
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]
    ordered.push(byId.get(id)!)
    for (const child of successors.get(id) ?? []) {
      const remaining = indegree.get(child)! - 1
      indegree.set(child, remaining)
      if (remaining === 0) queue.push(child)
    }
  }
  if (ordered.length !== resolutions.length) throw new Error('Dependency cycle detected. Remove a prerequisite to break the cycle.')
  return ordered
}

export interface ResolutionPlan {
  readiness: 'ready' | 'blocked' | 'complete'
  blockers: string[]
  projection: 'complete' | 'estimated' | 'missing-estimate' | 'unavailable' | 'out-of-range'
  earliestStart?: string
  earliestFinish?: string
  criticalPath: string[]
  /** Positive = days to spare; negative = days late. */
  slackDays?: number
}

/** Plan remaining work; each unfinished task occupies inclusive calendar days. */
export function planResolutions(resolutions: Resolution[], entries: ProgressEntry[], today: string): Map<string, ResolutionPlan> {
  const grouped = new Map<string, ProgressEntry[]>()
  for (const entry of entries) {
    const group = grouped.get(entry.resolutionId) ?? []
    group.push(entry)
    grouped.set(entry.resolutionId, group)
  }
  const complete = new Set(resolutions.filter(r => isResolutionComplete(r, grouped.get(r.id) ?? [])).map(r => r.id))
  const plans = new Map<string, ResolutionPlan>()
  for (const r of topologicalOrder(resolutions)) {
    const blockers = (r.prerequisiteIds ?? []).filter(id => !complete.has(id)).sort(compare)
    const plan: ResolutionPlan = {
      readiness: complete.has(r.id) ? 'complete' : blockers.length || r.archived ? 'blocked' : 'ready',
      blockers, projection: 'complete', criticalPath: [],
    }
    plans.set(r.id, plan)
    if (complete.has(r.id)) continue
    const parents = blockers.map(id => plans.get(id)!)
    if (r.archived || parents.some(p => p.projection === 'unavailable')) {
      plan.projection = 'unavailable'; continue
    }
    if (!r.remainingDays || parents.some(p => p.projection === 'missing-estimate')) {
      plan.projection = 'missing-estimate'; continue
    }
    if (parents.some(p => p.projection === 'out-of-range' || p.earliestFinish === '9999-12-31')) {
      plan.projection = 'out-of-range'; continue
    }
    let start = r.startDate > today ? r.startDate : today
    let controlling: ResolutionPlan | undefined
    for (const parent of parents) {
      const candidate = addCalendarDays(parent.earliestFinish!, 1)
      if (candidate > start || (candidate === start && !controlling)) {
        start = candidate
        controlling = parent
      }
    }
    if (r.remainingDays - 1 > calendarDaysBetween(start, '9999-12-31')) {
      plan.projection = 'out-of-range'; continue
    }
    const finish = addCalendarDays(start, r.remainingDays - 1)
    plan.projection = 'estimated'
    plan.earliestStart = start
    plan.earliestFinish = finish
    plan.criticalPath = [...(controlling?.criticalPath ?? []), r.id]
    if (r.deadline) plan.slackDays = calendarDaysBetween(finish, r.deadline)
  }
  return plans
}
