import { sameDependencyFields } from './dependencies'
import { sameMilestones } from './milestones'
import { normalizeScheduleHistory } from './recurrence'
import type { CheckIn, Habit, ProgressEntry, Resolution, ResolutionReview } from './types'
import {
  isValidIsoTimestamp,
  type BackupEntityType,
  type BackupValidationIssue,
  type BackupValidationResult,
  type DatabaseSnapshot,
} from './backup'

export type ConflictStrategy = 'keep-local' | 'use-imported' | 'keep-newest'
export type ConflictResolutionDecision = 'keep-local' | 'use-imported'
export type MergeRecordClassification = 'new' | 'identical' | 'conflicting' | 'invalid' | 'dependent'

export type BackupRecordUnion = Resolution | ProgressEntry | Habit | CheckIn | ResolutionReview

export interface ConflictItem {
  key: string
  entityType: BackupEntityType
  recordId: string
  logicalKey: string
  reason: 'id-mismatch' | 'compound-key' | 'logical-date'
  label: string
  localRecord: BackupRecordUnion
  importedRecord: BackupRecordUnion
  localTimestamp: string
  importedTimestamp: string
  recommendedDecision: ConflictResolutionDecision
  decisionNote: string
}

export interface PlannedRecord {
  key: string
  entityType: BackupEntityType
  classification: MergeRecordClassification
  record: BackupRecordUnion
  dependsOn?: { entityType: 'resolution' | 'habit'; id: string }
  conflictKey?: string
}

export interface MergePlanSummary {
  newCount: number
  identicalCount: number
  conflictingCount: number
  invalidCount: number
  dependentCount: number
}

export interface MergePlan {
  snapshotDigest: string
  strategy: ConflictStrategy
  records: PlannedRecord[]
  conflicts: ConflictItem[]
  invalidIssues: BackupValidationIssue[]
  summary: MergePlanSummary
  plannerSettings?: import('./weeklyPlanner').WeeklyPlannerSettings
  deletedResolutions?: import('./types').DeletedResolution[]
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function recordsEqual(entityType: BackupEntityType, a: BackupRecordUnion, b: BackupRecordUnion): boolean {
  if (entityType === 'resolution') {
    const r1 = a as Resolution
    const r2 = b as Resolution
    return (
      r1.id === r2.id &&
      r1.title === r2.title &&
      r1.description === r2.description &&
      r1.category === r2.category &&
      r1.target === r2.target &&
      r1.unit === r2.unit &&
      r1.startDate === r2.startDate &&
      r1.deadline === r2.deadline &&
      r1.archived === r2.archived &&
      sameMilestones(r1, r2) && sameDependencyFields(r1, r2)
    )
  }
  if (entityType === 'entry') {
    const e1 = a as ProgressEntry
    const e2 = b as ProgressEntry
    return (
      e1.id === e2.id &&
      e1.resolutionId === e2.resolutionId &&
      e1.value === e2.value &&
      e1.date === e2.date &&
      e1.note === e2.note
    )
  }
  if (entityType === 'habit') {
    const h1 = a as Habit
    const h2 = b as Habit
    return (
      h1.id === h2.id &&
      h1.title === h2.title &&
      h1.description === h2.description &&
      (h1.resolutionId ?? '') === (h2.resolutionId ?? '') &&
      h1.archived === h2.archived &&
      stableStringify(h1.breaks ?? []) === stableStringify(h2.breaks ?? []) &&
      stableStringify(normalizeScheduleHistory(h1.scheduleHistory)) === stableStringify(normalizeScheduleHistory(h2.scheduleHistory))
    )
  }
  if (entityType === 'checkIn') {
    const c1 = a as CheckIn
    const c2 = b as CheckIn
    return c1.id === c2.id && c1.habitId === c2.habitId && c1.date === c2.date
  }
  const v1 = a as ResolutionReview
  const v2 = b as ResolutionReview
  return (
    v1.id === v2.id &&
    v1.date === v2.date &&
    v1.rating === v2.rating &&
    v1.reflection === v2.reflection &&
    v1.nextStep === v2.nextStep
  )
}

function getRecordTimestamp(record: BackupRecordUnion): string {
  if ('updatedAt' in record && isValidIsoTimestamp(record.updatedAt)) return record.updatedAt
  if ('createdAt' in record && isValidIsoTimestamp(record.createdAt)) return record.createdAt
  return ''
}

function describeRecord(entityType: BackupEntityType, record: BackupRecordUnion): string {
  if (entityType === 'resolution') return `Resolution: ${(record as Resolution).title}`
  if (entityType === 'habit') return `Habit: ${(record as Habit).title}`
  if (entityType === 'entry') {
    const entry = record as ProgressEntry
    return `Entry (${entry.date}): ${entry.value}`
  }
  if (entityType === 'checkIn') {
    const ci = record as CheckIn
    return `Check-in (${ci.date})`
  }
  const rev = record as ResolutionReview
  return `Review (${rev.date}): ${rev.rating}/5`
}

export function recommendConflictDecision(
  strategy: ConflictStrategy,
  localRecord: BackupRecordUnion,
  importedRecord: BackupRecordUnion,
): { decision: ConflictResolutionDecision; note: string; localTimestamp: string; importedTimestamp: string } {
  const localTimestamp = getRecordTimestamp(localRecord)
  const importedTimestamp = getRecordTimestamp(importedRecord)

  if (strategy === 'keep-local') {
    return { decision: 'keep-local', note: 'Default strategy keeps local record.', localTimestamp, importedTimestamp }
  }
  if (strategy === 'use-imported') {
    return { decision: 'use-imported', note: 'Default strategy uses imported record.', localTimestamp, importedTimestamp }
  }

  if (localTimestamp && importedTimestamp) {
    const localMs = Date.parse(localTimestamp)
    const importedMs = Date.parse(importedTimestamp)
    if (importedMs > localMs) {
      return {
        decision: 'use-imported',
        note: 'Imported record has a newer timestamp.',
        localTimestamp,
        importedTimestamp,
      }
    }
    return {
      decision: 'keep-local',
      note: importedMs === localMs ? 'Timestamps match; keeping local record.' : 'Local record is newer.',
      localTimestamp,
      importedTimestamp,
    }
  }

  return {
    decision: 'keep-local',
    note: 'Reliable timestamps unavailable; defaulting to local record.',
    localTimestamp,
    importedTimestamp,
  }
}

/** Deterministic hash fingerprint of the current local database snapshot for stale-plan checks. */
export function computeSnapshotDigest(snapshot: DatabaseSnapshot): string {
  const sortById = <T extends { id: string }>(items: T[]) => [...items].sort((a, b) => a.id.localeCompare(b.id))
  const canonical = stableStringify({
    resolutions: sortById(snapshot.resolutions),
    entries: sortById(snapshot.entries),
    habits: sortById(snapshot.habits),
    checkIns: sortById(snapshot.checkIns),
    reviews: sortById(snapshot.reviews),
    deletedResolutions: sortById(snapshot.deletedResolutions ?? []),
    plannerSettings: snapshot.plannerSettings ?? null,
  })
  let hash = 2166136261
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}-${canonical.length}`
}

/**
 * Generates a deterministic merge plan comparing validated backup collections against
 * the local database snapshot, independent of input array order.
 */
export function buildMergePlan(
  validation: BackupValidationResult,
  snapshot: DatabaseSnapshot,
  strategy: ConflictStrategy = 'keep-newest',
): MergePlan {
  const snapshotDigest = computeSnapshotDigest(snapshot)
  const records: PlannedRecord[] = []
  const conflicts: ConflictItem[] = []

  const localResById = new Map(snapshot.resolutions.map(r => [r.id, r]))
  const localHabitById = new Map(snapshot.habits.map(h => [h.id, h]))
  const localEntryById = new Map(snapshot.entries.map(e => [e.id, e]))
  const localCheckInById = new Map(snapshot.checkIns.map(c => [c.id, c]))
  const localCheckInByLogical = new Map(snapshot.checkIns.map(c => [`${c.habitId}:${c.date}`, c]))
  const localReviewById = new Map(snapshot.reviews.map(r => [r.id, r]))
  const localReviewByDate = new Map(snapshot.reviews.map(r => [r.date, r]))

  const importedResolutions = [...validation.collections.resolutions].sort((a, b) => a.id.localeCompare(b.id))
  const importedHabits = [...validation.collections.habits].sort((a, b) => a.id.localeCompare(b.id))
  const importedEntries = [...validation.collections.entries].sort((a, b) => a.id.localeCompare(b.id))
  const importedCheckIns = [...validation.collections.checkIns].sort((a, b) =>
    `${a.habitId}:${a.date}:${a.id}`.localeCompare(`${b.habitId}:${b.date}:${b.id}`),
  )
  const importedReviews = [...validation.collections.reviews].sort((a, b) =>
    `${a.date}:${a.id}`.localeCompare(`${b.date}:${b.id}`),
  )

  const importedResolutionIds = new Set(importedResolutions.map(r => r.id))
  const importedHabitIds = new Set(importedHabits.map(h => h.id))

  for (const res of importedResolutions) {
    const key = `resolution:${res.id}`
    const local = localResById.get(res.id)
    if (!local) {
      records.push({ key, entityType: 'resolution', classification: 'new', record: res })
    } else if (recordsEqual('resolution', local, res)) {
      records.push({ key, entityType: 'resolution', classification: 'identical', record: res })
    } else {
      const rec = recommendConflictDecision(strategy, local, res)
      conflicts.push({
        key,
        entityType: 'resolution',
        recordId: res.id,
        logicalKey: res.id,
        reason: 'id-mismatch',
        label: describeRecord('resolution', res),
        localRecord: local,
        importedRecord: res,
        localTimestamp: rec.localTimestamp,
        importedTimestamp: rec.importedTimestamp,
        recommendedDecision: rec.decision,
        decisionNote: rec.note,
      })
      records.push({ key, entityType: 'resolution', classification: 'conflicting', record: res, conflictKey: key })
    }
  }

  for (const habit of importedHabits) {
    const key = `habit:${habit.id}`
    const local = localHabitById.get(habit.id)
    const parentInImport = Boolean(habit.resolutionId && importedResolutionIds.has(habit.resolutionId) && !localResById.has(habit.resolutionId))
    const dependsOn = parentInImport && habit.resolutionId ? { entityType: 'resolution' as const, id: habit.resolutionId } : undefined

    if (!local) {
      records.push({
        key,
        entityType: 'habit',
        classification: dependsOn ? 'dependent' : 'new',
        record: habit,
        dependsOn,
      })
    } else if (recordsEqual('habit', local, habit)) {
      records.push({ key, entityType: 'habit', classification: 'identical', record: habit, dependsOn })
    } else {
      const rec = recommendConflictDecision(strategy, local, habit)
      conflicts.push({
        key,
        entityType: 'habit',
        recordId: habit.id,
        logicalKey: habit.id,
        reason: 'id-mismatch',
        label: describeRecord('habit', habit),
        localRecord: local,
        importedRecord: habit,
        localTimestamp: rec.localTimestamp,
        importedTimestamp: rec.importedTimestamp,
        recommendedDecision: rec.decision,
        decisionNote: rec.note,
      })
      records.push({ key, entityType: 'habit', classification: 'conflicting', record: habit, conflictKey: key, dependsOn })
    }
  }

  for (const entry of importedEntries) {
    const key = `entry:${entry.id}`
    const local = localEntryById.get(entry.id)
    const parentInImport = importedResolutionIds.has(entry.resolutionId) && !localResById.has(entry.resolutionId)
    const dependsOn = parentInImport ? { entityType: 'resolution' as const, id: entry.resolutionId } : undefined

    if (!local) {
      records.push({
        key,
        entityType: 'entry',
        classification: dependsOn ? 'dependent' : 'new',
        record: entry,
        dependsOn,
      })
    } else if (recordsEqual('entry', local, entry)) {
      records.push({ key, entityType: 'entry', classification: 'identical', record: entry, dependsOn })
    } else {
      const rec = recommendConflictDecision(strategy, local, entry)
      conflicts.push({
        key,
        entityType: 'entry',
        recordId: entry.id,
        logicalKey: entry.id,
        reason: 'id-mismatch',
        label: describeRecord('entry', entry),
        localRecord: local,
        importedRecord: entry,
        localTimestamp: rec.localTimestamp,
        importedTimestamp: rec.importedTimestamp,
        recommendedDecision: rec.decision,
        decisionNote: rec.note,
      })
      records.push({ key, entityType: 'entry', classification: 'conflicting', record: entry, conflictKey: key, dependsOn })
    }
  }

  for (const checkIn of importedCheckIns) {
    const logicalKey = `${checkIn.habitId}:${checkIn.date}`
    const key = `checkIn:${checkIn.id}`
    const localById = localCheckInById.get(checkIn.id)
    const localByLogical = localCheckInByLogical.get(logicalKey)
    const localMatch = localById ?? localByLogical
    const parentInImport = importedHabitIds.has(checkIn.habitId) && !localHabitById.has(checkIn.habitId)
    const dependsOn = parentInImport ? { entityType: 'habit' as const, id: checkIn.habitId } : undefined

    if (!localMatch) {
      records.push({
        key,
        entityType: 'checkIn',
        classification: dependsOn ? 'dependent' : 'new',
        record: checkIn,
        dependsOn,
      })
    } else if (recordsEqual('checkIn', localMatch, checkIn)) {
      records.push({ key, entityType: 'checkIn', classification: 'identical', record: checkIn, dependsOn })
    } else {
      const reason = localById ? 'id-mismatch' : 'compound-key'
      const rec = recommendConflictDecision(strategy, localMatch, checkIn)
      conflicts.push({
        key,
        entityType: 'checkIn',
        recordId: checkIn.id,
        logicalKey,
        reason,
        label: describeRecord('checkIn', checkIn),
        localRecord: localMatch,
        importedRecord: checkIn,
        localTimestamp: rec.localTimestamp,
        importedTimestamp: rec.importedTimestamp,
        recommendedDecision: rec.decision,
        decisionNote: rec.note,
      })
      records.push({ key, entityType: 'checkIn', classification: 'conflicting', record: checkIn, conflictKey: key, dependsOn })
    }
  }

  for (const review of importedReviews) {
    const key = `review:${review.id}`
    const localById = localReviewById.get(review.id)
    const localByDate = localReviewByDate.get(review.date)
    const localMatch = localById ?? localByDate

    if (!localMatch) {
      records.push({ key, entityType: 'review', classification: 'new', record: review })
    } else if (recordsEqual('review', localMatch, review)) {
      records.push({ key, entityType: 'review', classification: 'identical', record: review })
    } else {
      const reason = localById ? 'id-mismatch' : 'logical-date'
      const rec = recommendConflictDecision(strategy, localMatch, review)
      conflicts.push({
        key,
        entityType: 'review',
        recordId: review.id,
        logicalKey: review.date,
        reason,
        label: describeRecord('review', review),
        localRecord: localMatch,
        importedRecord: review,
        localTimestamp: rec.localTimestamp,
        importedTimestamp: rec.importedTimestamp,
        recommendedDecision: rec.decision,
        decisionNote: rec.note,
      })
      records.push({ key, entityType: 'review', classification: 'conflicting', record: review, conflictKey: key })
    }
  }

  const invalidIssues = [...validation.fatalErrors, ...validation.recordIssues]
  const summary: MergePlanSummary = {
    newCount: records.filter(r => r.classification === 'new').length,
    identicalCount: records.filter(r => r.classification === 'identical').length,
    conflictingCount: conflicts.length,
    invalidCount: invalidIssues.length,
    dependentCount: records.filter(r => r.classification === 'dependent').length,
  }

  return {
    snapshotDigest,
    strategy,
    records,
    conflicts,
    invalidIssues,
    summary,
    deletedResolutions: validation.collections.deletedResolutions ?? [],
    plannerSettings: validation.collections.plannerSettings,
  }
}

export function defaultDecisionsForPlan(plan: MergePlan): Record<string, ConflictResolutionDecision> {
  return Object.fromEntries(plan.conflicts.map(c => [c.key, c.recommendedDecision]))
}
