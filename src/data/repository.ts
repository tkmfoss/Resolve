import { readDependencyFields, sameDependencyFields, topologicalOrder } from '../domain/dependencies'
import { changeBreaks, type BreakChange } from '../domain/breaks'
import { readMilestones, sameMilestones } from '../domain/milestones'
import { isResolutionComplete } from '../domain/progress'
import { db, createId } from './database'
import type { CheckIn, DeletedResolution, Habit, Milestone, ProgressEntry, Resolution, ResolutionDraft, ResolutionReview } from '../domain/types'
import { isFutureDate, isValidDateString, localDateString } from '../domain/dates'
import { appendSchedule, dailyHistory, isScheduled, normalizeScheduleHistory, type ScheduleVersion } from '../domain/recurrence'

const timestamp = () => new Date().toISOString()

export const repository = {
  resolutions: () => db.resolutions.toArray(),
  entries: () => db.entries.toArray(),
  habits: () => db.habits.toArray(),
  checkIns: () => db.checkIns.toArray(),
  latestReview: () => db.reviews.orderBy('date').last(),
  reviews: () => db.reviews.orderBy('date').reverse().toArray(),
  deletedResolutions: () => db.deletedResolutions.orderBy('deletedAt').reverse().toArray(),
  async saveReview(draft: Pick<ResolutionReview, 'date' | 'rating' | 'reflection' | 'nextStep'>) {
    if (!isValidDateString(draft.date) || isFutureDate(draft.date)) throw new Error('Enter a valid check-in date that is not in the future.')
    if (!Number.isInteger(draft.rating) || draft.rating < 1 || draft.rating > 5) throw new Error('Choose a rating from 1 to 5.')
    // Serialize same-day saves, including check-ins from another tab.
    return db.transaction('rw', db.reviews, async () => {
      const existing = await db.reviews.where('date').equals(draft.date).first()
      const now = timestamp()
      const record: ResolutionReview = {
        ...draft,
        id: existing?.id ?? createId(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }
      await db.reviews.put(record)
      return record.id
    })
  },
  deleteReview(id: string) {
    return db.reviews.delete(id)
  },
  async saveResolution(draft: ResolutionDraft, id?: string, previous?: Resolution): Promise<string> {
    if (!draft.title.trim()) throw new Error('Resolution title cannot be blank.')
    return db.transaction('rw', db.resolutions, async () => {
      const existing = id ? await db.resolutions.get(id) : undefined
      if (id && !existing) throw new Error('This resolution no longer exists.')
      if (previous && existing && !sameDependencyFields(previous, existing)) {
        throw new Error('Prerequisites changed in another tab. Reload before editing the plan.')
      }
      const now = timestamp()
      const record: Resolution = {
        ...draft, ...readMilestones(draft, draft, existing), ...readDependencyFields(draft, existing),
        id: id ?? createId(), archived: existing?.archived ?? false,
        createdAt: existing?.createdAt ?? now, updatedAt: now,
      }
      const others = (await db.resolutions.toArray()).filter(r => r.id !== record.id)
      topologicalOrder([...others, record])
      await db.resolutions.put(record)
      return record.id
    })
  },
  async saveMilestones(previous: Resolution, milestones: Milestone[], milestoneRollup: boolean) {
    return db.transaction('rw', db.resolutions, async () => {
      const current = await db.resolutions.get(previous.id)
      if (!current || !sameMilestones(current, previous)) {
        throw new Error('This resolution changed in another tab. Reload before editing milestones.')
      }
      const fields = readMilestones({ milestones, milestoneRollup }, current)
      const updated = { ...current, ...fields, updatedAt: timestamp() }
      await db.resolutions.put(updated)
      return updated
    })
  },
  async archiveResolution(id: string, archived: boolean) {
    if (!archived) {
      const [resolution, entries] = await Promise.all([db.resolutions.get(id), db.entries.where('resolutionId').equals(id).toArray()])
      if (resolution && isResolutionComplete(resolution, entries)) return
    }
    await db.resolutions.update(id, { archived, updatedAt: timestamp() })
  },
  async deleteResolution(id: string) {
    await db.transaction('rw', db.resolutions, db.entries, db.habits, db.deletedResolutions, async () => {
      const resolution = await db.resolutions.get(id)
      if (!resolution) throw new Error('This resolution no longer exists.')
      const dependent = (await db.resolutions.toArray()).find(r => r.prerequisiteIds?.includes(id))
      if (dependent) throw new Error('Remove this prerequisite from “' + dependent.title + '” before deleting it.')
      const entries = await db.entries.where('resolutionId').equals(id).toArray()
      const linkedHabits = await db.habits.where('resolutionId').equals(id).toArray()
      const deleted: DeletedResolution = { id, deletedAt: timestamp(), resolution, entries, linkedHabits }
      await db.deletedResolutions.put(deleted)
      await db.entries.where('resolutionId').equals(id).delete()
      await db.habits.where('resolutionId').equals(id).modify({ resolutionId: undefined, updatedAt: deleted.deletedAt })
      await db.resolutions.delete(id)
    })
  },
  async restoreResolution(id: string) {
    return db.transaction('rw', db.resolutions, db.entries, db.habits, db.deletedResolutions, async () => {
      const deleted = await db.deletedResolutions.get(id)
      if (!deleted) throw new Error('This item is no longer in the recycle bin.')
      if (await db.resolutions.get(id)) throw new Error('A resolution with this ID already exists. Remove the conflicting resolution before restoring.')
      topologicalOrder([...(await db.resolutions.toArray()), deleted.resolution])
      const entryIds = new Set((await db.entries.toArray()).map(e => e.id))
      if (deleted.entries.some(e => entryIds.has(e.id))) throw new Error('A progress entry ID conflicts with current data. No changes were made.')
      await db.resolutions.add(deleted.resolution)
      if (deleted.entries.length) await db.entries.bulkAdd(deleted.entries)
      let restoredHabits = 0
      for (const habit of deleted.linkedHabits) {
        const current = await db.habits.get(habit.id)
        if (current && !current.resolutionId && current.updatedAt === deleted.deletedAt) {
          await db.habits.update(current.id, { resolutionId: id, updatedAt: timestamp() }); restoredHabits++
        }
      }
      await db.deletedResolutions.delete(id)
      return { restoredHabits, skippedHabits: deleted.linkedHabits.length - restoredHabits }
    })
  },
  permanentlyDeleteResolution(id: string) { return db.deletedResolutions.delete(id) },
  async saveEntry(entry: Omit<ProgressEntry, 'id' | 'createdAt' | 'updatedAt'>, id?: string) {
    if (!Number.isFinite(entry.value) || entry.value <= 0) throw new Error('Progress must be positive.')
    if (!isValidDateString(entry.date) || isFutureDate(entry.date)) throw new Error('Enter a valid progress date that is not in the future.')
    const now = timestamp()
    const existing = id ? await db.entries.get(id) : undefined
    const record: ProgressEntry = { ...entry, id: id ?? createId(), createdAt: existing?.createdAt ?? now, updatedAt: now }
    await db.entries.put(record)
    return record.id
  },
  async deleteEntry(id: string) { await db.entries.delete(id) },
  async saveHabit(draft: Pick<Habit, 'title' | 'description' | 'resolutionId'>, id?: string, schedule?: ScheduleVersion) {
    return db.transaction('rw', db.habits, async () => {
      const now = timestamp()
      const existing = id ? await db.habits.get(id) : undefined
      if (id && !existing) throw new Error('This habit no longer exists.')
      const scheduleHistory = existing
        ? schedule ? appendSchedule(existing.scheduleHistory, schedule, localDateString()) : normalizeScheduleHistory(existing.scheduleHistory)
        : schedule ? normalizeScheduleHistory([schedule]) : dailyHistory()
      const record: Habit = { ...draft, breaks: existing?.breaks, scheduleHistory, id: id ?? createId(), archived: existing?.archived ?? false, createdAt: existing?.createdAt ?? now, updatedAt: now }
      await db.habits.put(record)
      return record.id
    })
  },
  async changeHabitBreak(id: string, change: BreakChange) {
    await db.transaction('rw', db.habits, db.checkIns, async () => {
      const habit = await db.habits.get(id)
      if (!habit || habit.archived) throw new Error('Choose an active habit.')
      const breaks = changeBreaks(habit.breaks, change, localDateString())
      if (change.action === 'schedule') {
        const { start, end } = change.range
        const checked = await db.checkIns.where('[habitId+date]').between([id, start], [id, end], true, true).first()
        if (checked) throw new Error('This break includes an existing check-in on ' + checked.date + '.')
      }
      await db.habits.update(id, { breaks, updatedAt: timestamp() })
    })
  },
  async archiveHabit(id: string, archived: boolean) { await db.habits.update(id, { archived, updatedAt: timestamp() }) },
  async deleteHabit(id: string) {
    await db.transaction('rw', db.habits, db.checkIns, async () => {
      await db.checkIns.where('habitId').equals(id).delete()
      await db.habits.delete(id)
    })
  },
  async setCheckIn(habitId: string, date: string, checked: boolean) {
    if (checked) {
      if (!isValidDateString(date) || isFutureDate(date)) throw new Error('Check-ins need a valid date that is not in the future.')
      await db.transaction('rw', db.habits, db.checkIns, async () => {
        const habit = await db.habits.get(habitId)
        if (!habit || !isScheduled(habit.scheduleHistory, date, habit.breaks)) throw new Error('This habit is not scheduled for that date.')
        const record: CheckIn = { id: createId(), habitId, date, createdAt: timestamp() }
        await db.checkIns.put(record)
      })
    } else {
      // Existing historical records can still be undone, even if unscheduled.
      await db.checkIns.where('[habitId+date]').equals([habitId, date]).delete()
    }
  },
}
