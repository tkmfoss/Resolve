import { validatePlannerSettings, type WeeklyPlannerSettings } from './weeklyPlanner'
import { readDependencyFields } from './dependencies'
import { readMilestones } from './milestones'
import { normalizeBreaks } from './breaks'
import { normalizeScheduleHistory } from './recurrence'
import { isValidDateString, validateResolutionDates } from './dates'
import type { CheckIn, DeletedResolution, Habit, ProgressEntry, Resolution, ResolutionReview } from './types'

export const BACKUP_FORMAT = 'resolve-backup'
export const SUPPORTED_BACKUP_VERSION = 1

export type BackupEntityType = 'resolution' | 'entry' | 'habit' | 'checkIn' | 'review'

export interface ResolveBackupPayload {
  format: typeof BACKUP_FORMAT
  version: number
  exportedAt?: string
  resolutions: Resolution[]
  entries: ProgressEntry[]
  habits: Habit[]
  checkIns: CheckIn[]
  reviews: ResolutionReview[]
  plannerSettings?: WeeklyPlannerSettings
  deletedResolutions?: DeletedResolution[]
}

export interface DatabaseSnapshot {
  resolutions: Resolution[]
  entries: ProgressEntry[]
  habits: Habit[]
  checkIns: CheckIn[]
  reviews: ResolutionReview[]
  plannerSettings?: WeeklyPlannerSettings
  deletedResolutions?: DeletedResolution[]
}

export interface BackupValidationIssue {
  entityType: BackupEntityType | 'backup'
  code: string
  message: string
  recordId?: string
  index?: number
}

export interface ValidatedBackupCollections {
  plannerSettings?: WeeklyPlannerSettings
  deletedResolutions?: DeletedResolution[]
  resolutions: Resolution[]
  entries: ProgressEntry[]
  habits: Habit[]
  checkIns: CheckIn[]
  reviews: ResolutionReview[]
}

export interface BackupValidationResult {
  valid: boolean
  payload: ResolveBackupPayload | null
  collections: ValidatedBackupCollections
  fatalErrors: BackupValidationIssue[]
  recordIssues: BackupValidationIssue[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isString(value: unknown): value is string {
  return typeof value === 'string'
}

export function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false
  const parsed = Date.parse(value)
  return Number.isFinite(parsed)
}

export function parseBackupJson(rawText: string): { data: unknown; error?: BackupValidationIssue } {
  try {
    return { data: JSON.parse(rawText) }
  } catch {
    return {
      data: null,
      error: {
        entityType: 'backup',
        code: 'invalid-json',
        message: 'Selected file is not valid JSON.',
      },
    }
  }
}

export function createBackupPayload(snapshot: DatabaseSnapshot, exportedAt = new Date().toISOString()): ResolveBackupPayload {
  return {
    format: BACKUP_FORMAT,
    version: SUPPORTED_BACKUP_VERSION,
    exportedAt,
    resolutions: snapshot.resolutions,
    entries: snapshot.entries,
    habits: snapshot.habits,
    checkIns: snapshot.checkIns,
    reviews: snapshot.reviews,
    deletedResolutions: snapshot.deletedResolutions ?? [],
    plannerSettings: snapshot.plannerSettings,
  }
}

/**
 * Validates raw parsed backup JSON structure, version, individual record constraints,
 * duplicate IDs/logical keys, and parent-child referential integrity.
 */
export function validateBackupData(
  rawData: unknown,
  existingSnapshot?: DatabaseSnapshot,
): BackupValidationResult {
  const fatalErrors: BackupValidationIssue[] = []
  const recordIssues: BackupValidationIssue[] = []
  const collections: ValidatedBackupCollections = {
    resolutions: [],
    entries: [],
    habits: [],
    checkIns: [],
    reviews: [],
    deletedResolutions: [],
  }

  if (!isRecord(rawData)) {
    fatalErrors.push({
      entityType: 'backup',
      code: 'invalid-root',
      message: 'Backup must be a JSON object.',
    })
    return { valid: false, payload: null, collections, fatalErrors, recordIssues }
  }

  if (rawData.format !== BACKUP_FORMAT) {
    fatalErrors.push({
      entityType: 'backup',
      code: 'unsupported-format',
      message: 'This file is not a Resolve backup.',
    })
  }

  if (rawData.version !== undefined && rawData.version !== SUPPORTED_BACKUP_VERSION) {
    fatalErrors.push({
      entityType: 'backup',
      code: 'unsupported-version',
      message: `Unsupported backup version (${String(rawData.version)}). Only version ${SUPPORTED_BACKUP_VERSION} is supported.`,
    })
  }

  if (rawData.plannerSettings !== undefined) {
    try { validatePlannerSettings(rawData.plannerSettings as WeeklyPlannerSettings); collections.plannerSettings = rawData.plannerSettings as WeeklyPlannerSettings }
    catch { fatalErrors.push({ entityType: 'backup', code: 'invalid-planner-settings', message: 'Invalid planner settings.' }) }
  }
  const requiredArrays = ['resolutions', 'entries', 'habits', 'checkIns', 'reviews'] as const
  if (rawData.deletedResolutions !== undefined && !Array.isArray(rawData.deletedResolutions)) fatalErrors.push({ entityType: 'backup', code: 'invalid-recycle-bin', message: 'Recycle bin data must be a list.' })
  for (const key of requiredArrays) {
    if (!Array.isArray(rawData[key])) {
      fatalErrors.push({
        entityType: 'backup',
        code: 'missing-collection',
        message: `Backup is missing the "${key}" list.`,
      })
    }
  }

  if (fatalErrors.length > 0) {
    return { valid: false, payload: null, collections, fatalErrors, recordIssues }
  }

  const localResolutions = new Map(existingSnapshot?.resolutions.map(r => [r.id, r]))
  const seenResolutionIds = new Set<string>()
  const rawResolutions = rawData.resolutions as unknown[]
  rawResolutions.forEach((item, index) => {
    if (!isRecord(item) || !isNonEmptyString(item.id)) {
      recordIssues.push({
        entityType: 'resolution',
        index,
        code: 'invalid-resolution-id',
        message: `Resolution #${index + 1} is missing a valid id.`,
      })
      return
    }
    if (seenResolutionIds.has(item.id)) {
      recordIssues.push({
        entityType: 'resolution',
        index,
        recordId: item.id,
        code: 'duplicate-id',
        message: `Duplicate resolution id "${item.id}" in backup.`,
      })
      return
    }
    if (!isNonEmptyString(item.title)) {
      recordIssues.push({
        entityType: 'resolution',
        index,
        recordId: item.id,
        code: 'invalid-title',
        message: `Resolution "${item.id}" has a blank title.`,
      })
      return
    }
    if (typeof item.target !== 'number' || !Number.isFinite(item.target) || item.target <= 0) {
      recordIssues.push({
        entityType: 'resolution',
        index,
        recordId: item.id,
        code: 'invalid-target',
        message: `Resolution "${item.title}" has an invalid target.`,
      })
      return
    }
    if (!isString(item.startDate) || !isString(item.deadline) || validateResolutionDates(item.startDate, item.deadline)) {
      recordIssues.push({
        entityType: 'resolution',
        index,
        recordId: item.id,
        code: 'invalid-dates',
        message: `Resolution "${item.title}" has invalid start or deadline dates.`,
      })
      return
    }
    if (typeof item.archived !== 'boolean') {
      recordIssues.push({
        entityType: 'resolution',
        index,
        recordId: item.id,
        code: 'invalid-archived',
        message: `Resolution "${item.title}" has an invalid archived flag.`,
      })
      return
    }

    let fields
    try {
      const local = localResolutions.get(item.id)
      fields = readMilestones(
        { milestones: item.milestones, milestoneRollup: item.milestoneRollup },
        { startDate: item.startDate, deadline: item.deadline }, local,
      )
    } catch (error) {
      recordIssues.push({
        entityType: 'resolution', index, recordId: item.id, code: 'invalid-milestones',
        message: `Resolution "${item.title}": ${error instanceof Error ? error.message : 'Invalid milestones.'}`,
      })
      return
    }
    let dependencyFields
    try {
      dependencyFields = readDependencyFields(item, localResolutions.get(item.id))
    } catch (error) {
      fatalErrors.push({ entityType: 'resolution', index, recordId: item.id, code: 'invalid-dependencies',
        message: 'Resolution “' + item.title + '”: ' + (error instanceof Error ? error.message : 'Invalid dependencies.') })
      return
    }
    seenResolutionIds.add(item.id)
    collections.resolutions.push({
      ...fields, ...dependencyFields,
      id: item.id,
      title: item.title,
      description: isString(item.description) ? item.description : '',
      category: isString(item.category) ? item.category : '',
      target: item.target,
      unit: isString(item.unit) ? item.unit : '',
      startDate: item.startDate,
      deadline: item.deadline,
      archived: item.archived,
      createdAt: isString(item.createdAt) ? item.createdAt : '',
      updatedAt: isString(item.updatedAt) ? item.updatedAt : '',
    })
  })

  const availableResolutionIds = new Set<string>([
    ...seenResolutionIds,
    ...(existingSnapshot?.resolutions.map(r => r.id) ?? []),
  ])

  const seenEntryIds = new Set<string>()
  const rawEntries = rawData.entries as unknown[]
  rawEntries.forEach((item, index) => {
    if (!isRecord(item) || !isNonEmptyString(item.id)) {
      recordIssues.push({
        entityType: 'entry',
        index,
        code: 'invalid-entry-id',
        message: `Progress entry #${index + 1} is missing a valid id.`,
      })
      return
    }
    if (seenEntryIds.has(item.id)) {
      recordIssues.push({
        entityType: 'entry',
        index,
        recordId: item.id,
        code: 'duplicate-id',
        message: `Duplicate progress entry id "${item.id}" in backup.`,
      })
      return
    }
    if (!isNonEmptyString(item.resolutionId) || !availableResolutionIds.has(item.resolutionId)) {
      recordIssues.push({
        entityType: 'entry',
        index,
        recordId: item.id,
        code: 'missing-parent',
        message: `Progress entry "${item.id}" references missing resolution "${String(item.resolutionId ?? '')}".`,
      })
      return
    }
    if (typeof item.value !== 'number' || !Number.isFinite(item.value) || item.value <= 0) {
      recordIssues.push({
        entityType: 'entry',
        index,
        recordId: item.id,
        code: 'invalid-value',
        message: `Progress entry "${item.id}" has a non-positive or invalid value.`,
      })
      return
    }
    if (!isString(item.date) || !isValidDateString(item.date)) {
      recordIssues.push({
        entityType: 'entry',
        index,
        recordId: item.id,
        code: 'invalid-date',
        message: `Progress entry "${item.id}" has an invalid date.`,
      })
      return
    }

    seenEntryIds.add(item.id)
    collections.entries.push({
      id: item.id,
      resolutionId: item.resolutionId,
      value: item.value,
      date: item.date,
      note: isString(item.note) ? item.note : '',
      createdAt: isString(item.createdAt) ? item.createdAt : '',
      updatedAt: isString(item.updatedAt) ? item.updatedAt : '',
    })
  })

  const seenHabitIds = new Set<string>()
  const rawHabits = rawData.habits as unknown[]
  rawHabits.forEach((item, index) => {
    if (!isRecord(item) || !isNonEmptyString(item.id)) {
      recordIssues.push({
        entityType: 'habit',
        index,
        code: 'invalid-habit-id',
        message: `Habit #${index + 1} is missing a valid id.`,
      })
      return
    }
    if (seenHabitIds.has(item.id)) {
      recordIssues.push({
        entityType: 'habit',
        index,
        recordId: item.id,
        code: 'duplicate-id',
        message: `Duplicate habit id "${item.id}" in backup.`,
      })
      return
    }
    if (!isNonEmptyString(item.title)) {
      recordIssues.push({
        entityType: 'habit',
        index,
        recordId: item.id,
        code: 'invalid-title',
        message: `Habit "${item.id}" has a blank title.`,
      })
      return
    }
    if (typeof item.archived !== 'boolean') {
      recordIssues.push({
        entityType: 'habit',
        index,
        recordId: item.id,
        code: 'invalid-archived',
        message: `Habit "${item.title}" has an invalid archived flag.`,
      })
      return
    }
    if (item.resolutionId !== undefined && item.resolutionId !== '') {
      if (!isNonEmptyString(item.resolutionId) || !availableResolutionIds.has(item.resolutionId)) {
        recordIssues.push({
          entityType: 'habit',
          index,
          recordId: item.id,
          code: 'missing-parent',
          message: `Habit "${item.title}" links to missing resolution "${String(item.resolutionId)}".`,
        })
        return
      }
    }

    const local = existingSnapshot?.habits.find(h => h.id === item.id)
    const rawBreaks = item.breaks === undefined ? local?.breaks : item.breaks
    let breaks: Habit['breaks']
    try {
      if (rawBreaks !== undefined) breaks = normalizeBreaks(rawBreaks)
    } catch {
      fatalErrors.push({
        entityType: 'habit', index, recordId: item.id, code: 'invalid-breaks',
        message: 'Invalid or overlapping breaks for habit "' + item.title + '".',
      })
      return
    }
    let scheduleHistory: Habit['scheduleHistory']
    try {
      scheduleHistory = normalizeScheduleHistory(item.scheduleHistory === undefined
        ? local?.scheduleHistory
        : item.scheduleHistory)
    } catch {
      recordIssues.push({ entityType: 'habit', index, recordId: item.id, code: 'invalid-schedule-history', message: 'Invalid habit schedule history.' })
      return
    }
    seenHabitIds.add(item.id)
    collections.habits.push({
      scheduleHistory,
      ...(breaks ? { breaks } : {}),
      id: item.id,
      title: item.title,
      description: isString(item.description) ? item.description : '',
      ...(isNonEmptyString(item.resolutionId) ? { resolutionId: item.resolutionId } : {}),
      archived: item.archived,
      createdAt: isString(item.createdAt) ? item.createdAt : '',
      updatedAt: isString(item.updatedAt) ? item.updatedAt : '',
    })
  })

  const availableHabitIds = new Set<string>([
    ...seenHabitIds,
    ...(existingSnapshot?.habits.map(h => h.id) ?? []),
  ])

  const seenCheckInIds = new Set<string>()
  const seenCheckInLogicalKeys = new Set<string>()
  const rawCheckIns = rawData.checkIns as unknown[]
  rawCheckIns.forEach((item, index) => {
    if (!isRecord(item) || !isNonEmptyString(item.id)) {
      recordIssues.push({
        entityType: 'checkIn',
        index,
        code: 'invalid-checkin-id',
        message: `Check-in #${index + 1} is missing a valid id.`,
      })
      return
    }
    if (seenCheckInIds.has(item.id)) {
      recordIssues.push({
        entityType: 'checkIn',
        index,
        recordId: item.id,
        code: 'duplicate-id',
        message: `Duplicate check-in id "${item.id}" in backup.`,
      })
      return
    }
    if (!isNonEmptyString(item.habitId) || !availableHabitIds.has(item.habitId)) {
      recordIssues.push({
        entityType: 'checkIn',
        index,
        recordId: item.id,
        code: 'missing-parent',
        message: `Check-in "${item.id}" references missing habit "${String(item.habitId ?? '')}".`,
      })
      return
    }
    if (!isString(item.date) || !isValidDateString(item.date)) {
      recordIssues.push({
        entityType: 'checkIn',
        index,
        recordId: item.id,
        code: 'invalid-date',
        message: `Check-in "${item.id}" has an invalid date.`,
      })
      return
    }
    const logicalKey = `${item.habitId}:${item.date}`
    if (seenCheckInLogicalKeys.has(logicalKey)) {
      recordIssues.push({
        entityType: 'checkIn',
        index,
        recordId: item.id,
        code: 'duplicate-logical-key',
        message: `Duplicate check-in for habit "${item.habitId}" on ${item.date} in backup.`,
      })
      return
    }

    seenCheckInIds.add(item.id)
    seenCheckInLogicalKeys.add(logicalKey)
    collections.checkIns.push({
      id: item.id,
      habitId: item.habitId,
      date: item.date,
      createdAt: isString(item.createdAt) ? item.createdAt : '',
    })
  })

  const seenReviewIds = new Set<string>()
  const seenReviewDates = new Set<string>()
  const rawReviews = rawData.reviews as unknown[]
  rawReviews.forEach((item, index) => {
    if (!isRecord(item) || !isNonEmptyString(item.id)) {
      recordIssues.push({
        entityType: 'review',
        index,
        code: 'invalid-review-id',
        message: `Review #${index + 1} is missing a valid id.`,
      })
      return
    }
    if (seenReviewIds.has(item.id)) {
      recordIssues.push({
        entityType: 'review',
        index,
        recordId: item.id,
        code: 'duplicate-id',
        message: `Duplicate review id "${item.id}" in backup.`,
      })
      return
    }
    if (!isString(item.date) || !isValidDateString(item.date)) {
      recordIssues.push({
        entityType: 'review',
        index,
        recordId: item.id,
        code: 'invalid-date',
        message: `Review "${item.id}" has an invalid date.`,
      })
      return
    }
    if (typeof item.rating !== 'number' || !Number.isInteger(item.rating) || item.rating < 1 || item.rating > 5) {
      recordIssues.push({
        entityType: 'review',
        index,
        recordId: item.id,
        code: 'invalid-rating',
        message: `Review "${item.id}" has an invalid rating (must be 1–5).`,
      })
      return
    }
    if (seenReviewDates.has(item.date)) {
      recordIssues.push({
        entityType: 'review',
        index,
        recordId: item.id,
        code: 'duplicate-logical-key',
        message: `Duplicate review for date ${item.date} in backup.`,
      })
      return
    }

    seenReviewIds.add(item.id)
    seenReviewDates.add(item.date)
    collections.reviews.push({
      id: item.id,
      date: item.date,
      rating: item.rating,
      reflection: isString(item.reflection) ? item.reflection : '',
      nextStep: isString(item.nextStep) ? item.nextStep : '',
      createdAt: isString(item.createdAt) ? item.createdAt : '',
      updatedAt: isString(item.updatedAt) ? item.updatedAt : '',
    })
  })

  const deletedRaw = rawData.deletedResolutions === undefined ? [] : rawData.deletedResolutions as unknown[]
  const deletedIds = new Set<string>()
  deletedRaw.forEach((item, index) => {
    if (!isRecord(item) || !isNonEmptyString(item.id) || !isValidIsoTimestamp(item.deletedAt) || !isRecord(item.resolution) || item.resolution.id !== item.id || !Array.isArray(item.entries) || !Array.isArray(item.linkedHabits)) {
      recordIssues.push({ entityType: 'backup', index, code: 'invalid-deleted-resolution', message: `Recycle bin item #${index + 1} is invalid and will be skipped.` })
      return
    }
    if (deletedIds.has(item.id)) {
      recordIssues.push({ entityType: 'backup', index, recordId: item.id, code: 'duplicate-deleted-resolution', message: `Duplicate recycle bin item "${item.id}" was skipped.` })
      return
    }
    const nested = validateBackupData({ format: BACKUP_FORMAT, version: SUPPORTED_BACKUP_VERSION,
      resolutions: [item.resolution], entries: item.entries, habits: [], checkIns: [], reviews: [] })
    if (!nested.valid || nested.recordIssues.length || item.entries.some(entry => !isRecord(entry) || entry.resolutionId !== item.id) || item.linkedHabits.some(habit => !isRecord(habit) || !isNonEmptyString(habit.id) || habit.resolutionId !== item.id)) {
      fatalErrors.push({ entityType: 'backup', index, recordId: item.id, code: 'invalid-deleted-resolution', message: `Recycle bin item "${item.id}" contains invalid recovery data.` })
      return
    }
    deletedIds.add(item.id)
    collections.deletedResolutions?.push(item as unknown as DeletedResolution)
  })

  return {
    valid: fatalErrors.length === 0,
    payload: {
      format: BACKUP_FORMAT,
      version: SUPPORTED_BACKUP_VERSION,
      exportedAt: isString(rawData.exportedAt) ? rawData.exportedAt : undefined,
      ...collections,
    },
    collections,
    fatalErrors,
    recordIssues,
  }
}
