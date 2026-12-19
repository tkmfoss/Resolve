import { isValidDateString } from './dates'
import type { Milestone, Resolution } from './types'

type DateRange = Pick<Resolution, 'startDate' | 'deadline'>
type MilestoneFields = Pick<Resolution, 'milestones' | 'milestoneRollup'>

// Omitted fields in a pre-milestone v1 backup carry no information about local
// checkpoints. An explicit empty array, in contrast, records a deletion.
export function readMilestones(
  source: { milestones?: unknown; milestoneRollup?: unknown },
  range: DateRange,
  local?: MilestoneFields,
): MilestoneFields {
  if (source.milestones === undefined && source.milestoneRollup === undefined) {
    if (local?.milestones === undefined) return {}
    source = local
  }
  if (!Array.isArray(source.milestones)) throw new Error('Expected a list of milestones.')
  if (source.milestoneRollup !== undefined && typeof source.milestoneRollup !== 'boolean') {
    throw new Error('Invalid milestone progress setting.')
  }
  if (source.milestoneRollup && !source.milestones.length) {
    throw new Error('Add a milestone before using weighted progress.')
  }

  const ids = new Set<string>()
  let sum = 0
  const milestones = source.milestones.map((item): Milestone => {
    if (!item || typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id)) {
      throw new Error('Each milestone needs a unique ID.')
    }
    ids.add(item.id)
    if (typeof item.title !== 'string' || !item.title.trim()) throw new Error('Enter a milestone title.')
    if (!Number.isFinite(item.weight) || item.weight <= 0 || !Number.isFinite(sum + item.weight)) {
      throw new Error('Enter a positive, finite milestone weight.')
    }
    sum += item.weight
    if (typeof item.completed !== 'boolean') throw new Error('Invalid milestone completion status.')
    const { id, title, weight, completed, targetDate } = item
    const milestone: Milestone = { id, title: title.trim(), weight, completed }
    if (targetDate !== undefined) {
      if (typeof targetDate !== 'string' || !isValidDateString(targetDate) ||
          targetDate < range.startDate || targetDate > range.deadline) {
        throw new Error(`The target date for “${milestone.title}” must fall within the resolution dates.`)
      }
      milestone.targetDate = targetDate
    }
    return milestone
  })
  return { milestones, milestoneRollup: source.milestoneRollup ?? false }
}

export function sameMilestones(a: MilestoneFields, b: MilestoneFields): boolean {
  const left = a.milestones ?? []
  const right = b.milestones ?? []
  return Boolean(a.milestoneRollup) === Boolean(b.milestoneRollup) &&
    left.length === right.length && left.every((step, index) => {
      const other = right[index]
      return step.id === other.id && step.title === other.title && step.weight === other.weight &&
        step.completed === other.completed && step.targetDate === other.targetDate
    })
}

export function milestoneSummary(milestones: Milestone[] = []) {
  let completed = 0
  let completedWeight = 0
  let totalWeight = 0
  for (const item of milestones) {
    totalWeight += item.weight
    if (item.completed) {
      completed++
      completedWeight += item.weight
    }
  }
  return {
    completed,
    totalWeight,
    completedWeight,
    fraction: totalWeight ? completedWeight / totalWeight : 0,
    next: milestones.find(item => !item.completed),
  }
}
