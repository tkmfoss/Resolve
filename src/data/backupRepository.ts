import { readDependencyFields, topologicalOrder } from '../domain/dependencies'
import { restoreHabitSchedule } from './habitBackup'
import { breakOn } from '../domain/breaks'
import { readMilestones } from '../domain/milestones'
import { db } from './database'
import {
  createBackupPayload,
  parseBackupJson,
  validateBackupData,
  type BackupValidationResult,
  type DatabaseSnapshot,
  type ResolveBackupPayload,
} from '../domain/backup'
import {
  buildMergePlan,
  computeSnapshotDigest,
  defaultDecisionsForPlan,
  type ConflictResolutionDecision,
  type ConflictStrategy,
  type MergePlan,
} from '../domain/merge'
import type { CheckIn, DeletedResolution, Habit, ProgressEntry, Resolution, ResolutionReview } from '../domain/types'

export class StaleMergePlanError extends Error {
  constructor(message = 'Local data changed after the recovery preview was generated. Refresh the preview and try again.') {
    super(message)
    this.name = 'StaleMergePlanError'
  }
}

export interface BackupPreviewResult {
  validation: BackupValidationResult
  plan: MergePlan | null
}

export interface ApplyMergeResult {
  appliedCounts: {
    resolutions: number
    entries: number
    habits: number
    checkIns: number
    reviews: number
    deletedResolutions: number
  }
  totalApplied: number
  skippedCount: number
}

export async function loadLocalSnapshot(): Promise<DatabaseSnapshot> {
  const [resolutions, entries, habits, checkIns, reviews, deletedResolutions, plannerSettings] = await Promise.all([
    db.resolutions.toArray(),
    db.entries.toArray(),
    db.habits.toArray(),
    db.checkIns.toArray(),
    db.reviews.toArray(),
    db.deletedResolutions.toArray(),
    db.plannerSettings.get('weekly'),
  ])
  return { resolutions, entries, habits, checkIns, reviews, deletedResolutions, plannerSettings }
}

export async function exportBackupPayload(): Promise<ResolveBackupPayload> {
  const snapshot = await loadLocalSnapshot()
  return createBackupPayload(snapshot)
}

export async function previewBackupImport(
  rawText: string,
  strategy: ConflictStrategy = 'keep-newest',
): Promise<BackupPreviewResult> {
  const parsed = parseBackupJson(rawText)
  if (parsed.error) {
    return {
      validation: {
        valid: false,
        payload: null,
        collections: { resolutions: [], entries: [], habits: [], checkIns: [], reviews: [], deletedResolutions: [] },
        fatalErrors: [parsed.error],
        recordIssues: [],
      },
      plan: null,
    }
  }

  const snapshot = await loadLocalSnapshot()
  const validation = validateBackupData(parsed.data, snapshot)
  if (!validation.valid) {
    return { validation, plan: null }
  }

  const plan = buildMergePlan(validation, snapshot, strategy)
  return { validation, plan }
}

export async function applyBackupMergePlan(
  plan: MergePlan,
  decisions: Record<string, ConflictResolutionDecision> = defaultDecisionsForPlan(plan),
): Promise<ApplyMergeResult> {
  const conflictMap = new Map(plan.conflicts.map(c => [c.key, c]))

  return db.transaction(
    'rw',
    [db.resolutions, db.entries, db.habits, db.checkIns, db.reviews, db.deletedResolutions, db.plannerSettings],
    async () => {
      const currentSnapshot = await loadLocalSnapshot()
      if (computeSnapshotDigest(currentSnapshot) !== plan.snapshotDigest) {
        throw new StaleMergePlanError()
      }

      const effectiveResolutions = new Map(currentSnapshot.resolutions.map(r => [r.id, r]))
      const effectiveHabits = new Map(currentSnapshot.habits.map(h => [h.id, h]))
      const toPutResolutions: Resolution[] = []
      const toPutHabits: Habit[] = []
      const toPutEntries: ProgressEntry[] = []
      const toPutCheckIns: CheckIn[] = []
      const toPutReviews: ResolutionReview[] = []
      const checkInIdsToDelete: string[] = []
      const reviewIdsToDelete: string[] = []
      const existingDeletedIds = new Set((currentSnapshot.deletedResolutions ?? []).map(item => item.id))
      const toPutDeleted: DeletedResolution[] = (plan.deletedResolutions ?? []).filter(item => !existingDeletedIds.has(item.id))

      let skippedCount = plan.invalidIssues.length

      for (const item of plan.records) {
        if (item.classification === 'identical') {
          skippedCount += 1
          continue
        }
        if (item.classification === 'conflicting') {
          const conflict = item.conflictKey ? conflictMap.get(item.conflictKey) : undefined
          const choice = decisions[item.key] ?? conflict?.recommendedDecision ?? 'keep-local'
          if (choice !== 'use-imported') {
            skippedCount += 1
            continue
          }
          if (conflict && conflict.localRecord.id !== conflict.importedRecord.id) {
            if (conflict.entityType === 'checkIn') checkInIdsToDelete.push(conflict.localRecord.id)
            if (conflict.entityType === 'review') reviewIdsToDelete.push(conflict.localRecord.id)
          }
        }

        if (item.entityType === 'resolution') {
          const resolution = item.record as Resolution
          // Check the nested data again at the transaction boundary.
          const normalized = { ...resolution, ...readMilestones(resolution, resolution),
            ...readDependencyFields(resolution, effectiveResolutions.get(resolution.id)) }
          toPutResolutions.push(normalized)
          effectiveResolutions.set(normalized.id, normalized)
        } else if (item.entityType === 'habit') {
          toPutHabits.push(restoreHabitSchedule(item.record as Habit, effectiveHabits.get(item.record.id)))
        } else if (item.entityType === 'entry') toPutEntries.push(item.record as ProgressEntry)
        else if (item.entityType === 'checkIn') toPutCheckIns.push(item.record as CheckIn)
        else if (item.entityType === 'review') toPutReviews.push(item.record as ResolutionReview)
      }

      // Validate the selected combined graph, not either source in isolation.
      topologicalOrder([...effectiveResolutions.values()])
      const effectiveResolutionIds = new Set(effectiveResolutions.keys())

      const validHabits = toPutHabits.filter(
        h => !h.resolutionId || effectiveResolutionIds.has(h.resolutionId),
      )
      const validEntries = toPutEntries.filter(e => effectiveResolutionIds.has(e.resolutionId))

      for (const habit of validHabits) effectiveHabits.set(habit.id, habit)
      const validCheckIns = toPutCheckIns.filter(c => effectiveHabits.has(c.habitId))

      // Conflict decisions can combine a local check-in with an imported break or vice versa.
      const effectiveChecks = new Map(currentSnapshot.checkIns.map(c => [c.id, c]))
      for (const id of checkInIdsToDelete) effectiveChecks.delete(id)
      for (const check of validCheckIns) effectiveChecks.set(check.id, check)
      for (const check of effectiveChecks.values()) {
        const habit = effectiveHabits.get(check.habitId)
        if (habit && breakOn(habit.breaks, check.date)) {
          throw new Error('A break for "' + habit.title + '" overlaps a check-in on ' + check.date + '.')
        }
      }

      if (checkInIdsToDelete.length > 0) await db.checkIns.bulkDelete(checkInIdsToDelete)
      if (reviewIdsToDelete.length > 0) await db.reviews.bulkDelete(reviewIdsToDelete)

      if (toPutResolutions.length > 0) await db.resolutions.bulkPut(toPutResolutions)
      if (validHabits.length > 0) await db.habits.bulkPut(validHabits)
      if (validEntries.length > 0) await db.entries.bulkPut(validEntries)
      if (validCheckIns.length > 0) await db.checkIns.bulkPut(validCheckIns)
      if (toPutReviews.length > 0) await db.reviews.bulkPut(toPutReviews)
      if (toPutDeleted.length) await db.deletedResolutions.bulkPut(toPutDeleted)
      if (plan.plannerSettings && !currentSnapshot.plannerSettings) await db.plannerSettings.put({ ...plan.plannerSettings, id: 'weekly' })

      const appliedCounts = {
        resolutions: toPutResolutions.length,
        entries: validEntries.length,
        habits: validHabits.length,
        checkIns: validCheckIns.length,
        reviews: toPutReviews.length,
        deletedResolutions: toPutDeleted.length,
      }
      const totalApplied =
        appliedCounts.resolutions +
        appliedCounts.entries +
        appliedCounts.habits +
        appliedCounts.checkIns +
        appliedCounts.reviews +
        appliedCounts.deletedResolutions

      return { appliedCounts, totalApplied, skippedCount }
    },
  )
}
