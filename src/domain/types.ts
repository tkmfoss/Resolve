import type { HabitBreak } from './breaks'
import type { ScheduleVersion } from './recurrence'

export type Milestone = {
  id: string
  title: string
  weight: number
  completed: boolean
  targetDate?: string
}

export type Resolution = {
  prerequisiteIds?: string[]
  remainingDays?: number | null
  milestones?: Milestone[]
  milestoneRollup?: boolean
  id: string; title: string; description: string; category: string; target: number; unit: string
  startDate: string; deadline: string; archived: boolean; createdAt: string; updatedAt: string
}
export type ProgressEntry = { id: string; resolutionId: string; value: number; date: string; note: string; createdAt: string; updatedAt: string }
export type Habit = { breaks?: HabitBreak[]; scheduleHistory?: ScheduleVersion[]; id: string; title: string; description: string; resolutionId?: string; archived: boolean; createdAt: string; updatedAt: string }
export type CheckIn = { id: string; habitId: string; date: string; createdAt: string }
export type ResolutionDraft = Omit<Resolution, 'id' | 'archived' | 'createdAt' | 'updatedAt'>

export type ResolutionReview = { id: string; date: string; rating: number; reflection: string; nextStep: string; createdAt: string; updatedAt: string }

export type DeletedResolution = { id: string; deletedAt: string; resolution: Resolution; entries: ProgressEntry[]; linkedHabits: Habit[] }
