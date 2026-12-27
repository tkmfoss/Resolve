import Dexie, { type Table } from 'dexie'
import type { WeeklyPlannerSettings } from '../domain/weeklyPlanner'
import { dailyHistory } from '../domain/recurrence'
import type { CheckIn, DeletedResolution, Habit, ProgressEntry, Resolution, ResolutionReview } from '../domain/types'

export class ResolveDatabase extends Dexie {
  resolutions!: Table<Resolution, string>
  entries!: Table<ProgressEntry, string>
  habits!: Table<Habit, string>
  checkIns!: Table<CheckIn, string>
  reviews!: Table<ResolutionReview, string>
  deletedResolutions!: Table<DeletedResolution, string>
  plannerSettings!: Table<WeeklyPlannerSettings & { id: string }, string>

  constructor() {
    super('resolve-database')
    this.version(1).stores({
      resolutions: 'id, archived, deadline',
      entries: 'id, resolutionId, date',
      habits: 'id, archived, resolutionId',
      checkIns: 'id, &[habitId+date], habitId, date',
    })
    this.version(2).stores({
      resolutions: 'id, archived, deadline',
      entries: 'id, resolutionId, date',
      habits: 'id, archived, resolutionId',
      checkIns: 'id, &[habitId+date], habitId, date',
      reviews: 'id, date',
    })
    // Embedded history keeps the existing five-store backup contract intact.
    this.version(3).stores({
      resolutions: 'id, archived, deadline',
      entries: 'id, resolutionId, date',
      habits: 'id, archived, resolutionId',
      checkIns: 'id, &[habitId+date], habitId, date',
      reviews: 'id, date',
    }).upgrade(tx => tx.table<Habit>('habits').toCollection().modify(habit => {
      if (habit.scheduleHistory === undefined) habit.scheduleHistory = dailyHistory()
    }))
    this.version(5).stores({ plannerSettings: 'id' })
    this.version(4).stores({ resolutions: 'id, archived, deadline', entries: 'id, resolutionId, date', habits: 'id, archived, resolutionId', checkIns: 'id, &[habitId+date], habitId, date', reviews: 'id, date', deletedResolutions: 'id, deletedAt' })
  }
}

export const db = new ResolveDatabase()

export function createId(): string {
  return crypto.randomUUID()
}
