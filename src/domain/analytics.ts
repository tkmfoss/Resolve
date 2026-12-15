import { addDays, differenceInCalendarDays, parseISO } from 'date-fns'
import { isValidDateString, localDateString } from './dates'
import { progressPercent, totalProgress } from './progress'
import type { CheckIn, Habit, ProgressEntry, Resolution, ResolutionReview } from './types'
import { countScheduledDates, isScheduled, previousScheduledDate, type ScheduleVersion } from './recurrence'

export interface HabitStreakSummary {
  currentStreak: number
  longestStreak: number
  rate7d: number
  rate30d: number
  checked7d: number
  checked30d: number
  lastCheckInDate: string | null
}

export type PaceStatus = 'completed' | 'ahead' | 'on-track' | 'behind' | 'overdue' | 'not-started'

export interface ResolutionPace {
  status: PaceStatus
  total: number
  target: number
  remaining: number
  percentComplete: number
  expectedPercent: number
  deltaPercent: number
  daysTotal: number
  daysElapsed: number
  daysRemaining: number
  requiredDailyRate: number
  currentDailyRate: number
  projectedCompletionDate: string | null
}

export function shiftLocalDate(dateStr: string, offsetDays: number): string {
  const start = parseISO(dateStr)
  const shifted = addDays(start, offsetDays)
  return localDateString(shifted)
}

export function recentLocalDates(days: number, today = localDateString()): string[] {
  const safeDays = Math.max(0, Math.floor(days))
  const result: string[] = []
  for (let i = safeDays - 1; i >= 0; i -= 1) {
    result.push(shiftLocalDate(today, -i))
  }
  return result
}

export function calculateHabitStreaks(
  checkIns: readonly Pick<CheckIn, 'habitId' | 'date'>[],
  habitId: string,
  today = localDateString(),
  history?: readonly ScheduleVersion[]
): HabitStreakSummary {
  const safeToday = safeTodayDate(today)
  const uniqueDates = Array.from(
    new Set(
      checkIns
        .filter(
          (item) =>
            item.habitId === habitId &&
            isValidDateString(item.date) &&
            item.date <= safeToday &&
            isScheduled(history, item.date)
        )
        .map((item) => item.date)
    )
  ).sort()

  if (uniqueDates.length === 0) {
    const expected7d = countScheduledDates(history, shiftLocalDate(safeToday, -6), safeToday)
    const expected30d = countScheduledDates(history, shiftLocalDate(safeToday, -29), safeToday)
    return {
      currentStreak: 0,
      longestStreak: 0,
      rate7d: expected7d ? 0 : 0,
      rate30d: expected30d ? 0 : 0,
      checked7d: 0,
      checked30d: 0,
      lastCheckInDate: null
    }
  }

  const dateSet = new Set(uniqueDates)
  const previous = (day: string) => previousScheduledDate(history, shiftLocalDate(day, -1))
  let cursor = previousScheduledDate(history, safeToday)

  // Today's occurrence is not missed until the day ends.
  if (cursor === safeToday && !dateSet.has(safeToday)) {
    cursor = previous(safeToday)
  }

  let currentStreak = 0
  while (cursor && dateSet.has(cursor)) {
    currentStreak += 1
    cursor = previous(cursor)
  }

  let longestStreak = 0
  let run = 0
  for (let i = 0; i < uniqueDates.length; i += 1) {
    run = i > 0 && previous(uniqueDates[i]) === uniqueDates[i - 1] ? run + 1 : 1
    if (run > longestStreak) longestStreak = run
  }

  const start7d = shiftLocalDate(safeToday, -6)
  const start30d = shiftLocalDate(safeToday, -29)
  const checked7d = uniqueDates.filter((day) => day >= start7d).length
  const checked30d = uniqueDates.filter((day) => day >= start30d).length
  const expected7d = countScheduledDates(history, start7d, safeToday)
  const expected30d = countScheduledDates(history, start30d, safeToday)

  return {
    currentStreak,
    longestStreak,
    checked7d,
    checked30d,
    rate7d: expected7d ? Math.round((checked7d / expected7d) * 100) : 0,
    rate30d: expected30d ? Math.round((checked30d / expected30d) * 100) : 0,
    lastCheckInDate: uniqueDates[uniqueDates.length - 1] ?? null
  }
}

export function calculateResolutionPace(
  resolution: Resolution,
  entries: ProgressEntry[],
  today = localDateString()
): ResolutionPace {
  const target = Math.max(0, resolution.target)
  const resolutionEntries = entries.filter((entry) => entry.resolutionId === resolution.id)
  const total = totalProgress(resolutionEntries)
  const remaining = Math.max(0, target - total)
  const percentComplete = progressPercent(total, target)

  const startValid = isValidDateString(resolution.startDate)
  const endValid = isValidDateString(resolution.deadline)
  const startDate = startValid ? resolution.startDate : today
  const endDate = endValid ? resolution.deadline : today

  const daysTotal = Math.max(1, differenceInCalendarDays(parseISO(endDate), parseISO(startDate)))
  const rawElapsed = differenceInCalendarDays(parseISO(today), parseISO(startDate))
  const daysElapsed = Math.max(0, Math.min(daysTotal, rawElapsed))
  const daysRemaining = Math.max(0, differenceInCalendarDays(parseISO(endDate), parseISO(today)))

  const expectedPercent =
    rawElapsed <= 0 ? 0 : rawElapsed >= daysTotal ? 100 : (daysElapsed / daysTotal) * 100
  const deltaPercent = percentComplete - expectedPercent

  const effectiveElapsed = Math.max(1, rawElapsed)
  const currentDailyRate = rawElapsed > 0 ? total / effectiveElapsed : 0
  const requiredDailyRate = daysRemaining > 0 ? remaining / daysRemaining : remaining

  let status: PaceStatus
  if (target > 0 && total >= target) {
    status = 'completed'
  } else if (rawElapsed < 0) {
    status = 'not-started'
  } else if (endValid && differenceInCalendarDays(parseISO(today), parseISO(endDate)) > 0) {
    status = 'overdue'
  } else if (deltaPercent >= 5) {
    status = 'ahead'
  } else if (deltaPercent >= -10) {
    status = 'on-track'
  } else {
    status = 'behind'
  }

  let projectedCompletionDate: string | null = null
  if (remaining === 0 && target > 0) {
    projectedCompletionDate = today
  } else if (currentDailyRate > 0) {
    const daysToFinish = Math.ceil(remaining / currentDailyRate)
    projectedCompletionDate = shiftLocalDate(today, daysToFinish)
  }

  return {
    status,
    total,
    target,
    remaining,
    percentComplete,
    expectedPercent,
    deltaPercent,
    daysTotal,
    daysElapsed,
    daysRemaining,
    requiredDailyRate,
    currentDailyRate,
    projectedCompletionDate
  }
}

export type VelocityTrend = 'accelerating' | 'steady' | 'slowing' | 'inactive'

export interface ResolutionVelocity {
  resolutionId: string
  total7d: number
  total30d: number
  activeDays7d: number
  activeDays30d: number
  dailyRate7d: number
  dailyRate30d: number
  percentOfTarget7d: number
  percentOfTarget30d: number
  trend: VelocityTrend
}

export interface WorkspaceVelocitySummary {
  activeResolutionCount: number
  activeHabitCount: number
  totalProgress7d: number
  totalProgress30d: number
  averageResolutionDailyRate7d: number
  averageResolutionDailyRate30d: number
  averageHabitRate7d: number
  averageHabitRate30d: number
  resolutions: ResolutionVelocity[]
}

export type PaceRiskClassification =
  | 'completed'
  | 'on-track'
  | 'at-risk'
  | 'stalled'
  | 'no-deadline'
  | 'not-started'

export interface ResolutionPaceProjection {
  resolutionId: string
  classification: PaceRiskClassification
  pace: ResolutionPace
  velocity: ResolutionVelocity
  hasValidDeadline: boolean
  hasValidStartDate: boolean
  isOverdue: boolean
  isArchived: boolean
  projectedCompletionDate: string | null
  projectedDaysDeltaFromDeadline: number | null
}

export type HabitAlignmentSignal =
  | 'strong-alignment'
  | 'habit-leading'
  | 'progress-leading'
  | 'disconnected'
  | 'no-linked-habits'

export interface HabitResolutionAlignment {
  resolutionId: string
  linkedHabitCount: number
  linkedHabitIds: string[]
  habitCheckInRate7d: number
  habitCheckInRate30d: number
  bestHabitStreak: number
  progressActiveDaysWindow: number
  habitActiveDaysWindow: number
  coOccurrenceDays: number
  alignmentScore: number
  signal: HabitAlignmentSignal
}

export type ReflectionTrendDirection = 'improving' | 'stable' | 'declining' | 'insufficient-data'

export type ReflectionMismatchSignal =
  | 'aligned'
  | 'optimistic-reflection'
  | 'underestimated-progress'
  | 'insufficient-data'

export interface ReflectionTrendSummary {
  reviewCount: number
  averageRating: number
  recentAverageRating: number
  previousAverageRating: number | null
  ratingDelta: number
  trend: ReflectionTrendDirection
  latestRating: number | null
  latestReviewDate: string | null
  habitAdherenceRate: number
  resolutionMomentumRate: number
  mismatchSignal: ReflectionMismatchSignal
}

export type CoachRecommendationPriority = 'high' | 'medium' | 'low'

export type CoachRecommendationCategory =
  | 'pace'
  | 'habit-alignment'
  | 'momentum'
  | 'reflection'
  | 'celebration'

export interface CoachRecommendation {
  id: string
  priority: CoachRecommendationPriority
  category: CoachRecommendationCategory
  title: string
  message: string
  targetId?: string
}

export interface CoachRecommendationInput {
  resolutions: Resolution[]
  entries: ProgressEntry[]
  habits: Habit[]
  checkIns: CheckIn[]
  reviews?: ResolutionReview[]
  today?: string
}

function safeTodayDate(today?: string): string {
  return today && isValidDateString(today) ? today : localDateString()
}

function finiteNumber(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback
}

function clampBounded(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

export function calculateResolutionVelocity(
  resolution: Resolution,
  entries: ProgressEntry[],
  today = localDateString()
): ResolutionVelocity {
  const safeToday = safeTodayDate(today)
  const window7 = new Set(recentLocalDates(7, safeToday))
  const window30 = new Set(recentLocalDates(30, safeToday))

  let total7d = 0
  let total30d = 0
  const active7d = new Set<string>()
  const active30d = new Set<string>()

  for (const entry of entries) {
    if (entry.resolutionId !== resolution.id || !isValidDateString(entry.date)) {
      continue
    }

    const amount = finiteNumber(Number(entry.value), 0)

    if (window30.has(entry.date)) {
      total30d += amount
      active30d.add(entry.date)
    }

    if (window7.has(entry.date)) {
      total7d += amount
      active7d.add(entry.date)
    }
  }

  const activeDays7d = active7d.size
  const activeDays30d = active30d.size
  const dailyRate7d = total7d / 7
  const dailyRate30d = total30d / 30
  const target = Math.max(0, finiteNumber(resolution.target, 0))
  const percentOfTarget7d = target > 0 ? (total7d / target) * 100 : 0
  const percentOfTarget30d = target > 0 ? (total30d / target) * 100 : 0

  let trend: VelocityTrend = 'inactive'
  if (total7d === 0 && total30d === 0) {
    trend = 'inactive'
  } else if (dailyRate7d > dailyRate30d * 1.1) {
    trend = 'accelerating'
  } else if (dailyRate7d < dailyRate30d * 0.9) {
    trend = 'slowing'
  } else {
    trend = 'steady'
  }

  return {
    resolutionId: resolution.id,
    total7d,
    total30d,
    activeDays7d,
    activeDays30d,
    dailyRate7d,
    dailyRate30d,
    percentOfTarget7d,
    percentOfTarget30d,
    trend
  }
}

export function calculateWorkspaceVelocity(
  resolutions: Resolution[],
  entries: ProgressEntry[],
  habits: Habit[],
  checkIns: CheckIn[],
  today = localDateString()
): WorkspaceVelocitySummary {
  const safeToday = safeTodayDate(today)
  const activeResolutions = resolutions.filter((r) => !r.archived)
  const activeHabits = habits.filter((h) => !h.archived)

  const resolutionVelocities = activeResolutions.map((resolution) =>
    calculateResolutionVelocity(resolution, entries, safeToday)
  )

  const totalProgress7d = resolutionVelocities.reduce((sum, item) => sum + item.total7d, 0)
  const totalProgress30d = resolutionVelocities.reduce((sum, item) => sum + item.total30d, 0)

  const averageResolutionDailyRate7d =
    activeResolutions.length > 0
      ? resolutionVelocities.reduce((sum, item) => sum + item.dailyRate7d, 0) /
        activeResolutions.length
      : 0

  const averageResolutionDailyRate30d =
    activeResolutions.length > 0
      ? resolutionVelocities.reduce((sum, item) => sum + item.dailyRate30d, 0) /
        activeResolutions.length
      : 0

  const habitSummaries = activeHabits.map((habit) =>
    calculateHabitStreaks(checkIns, habit.id, safeToday)
  )

  const averageHabitRate7d =
    habitSummaries.length > 0
      ? habitSummaries.reduce((sum, item) => sum + item.rate7d, 0) / habitSummaries.length
      : 0

  const averageHabitRate30d =
    habitSummaries.length > 0
      ? habitSummaries.reduce((sum, item) => sum + item.rate30d, 0) / habitSummaries.length
      : 0

  return {
    activeResolutionCount: activeResolutions.length,
    activeHabitCount: activeHabits.length,
    totalProgress7d,
    totalProgress30d,
    averageResolutionDailyRate7d,
    averageResolutionDailyRate30d,
    averageHabitRate7d,
    averageHabitRate30d,
    resolutions: resolutionVelocities
  }
}

export function classifyResolutionPace(
  resolution: Resolution,
  entries: ProgressEntry[],
  today = localDateString()
): ResolutionPaceProjection {
  const safeToday = safeTodayDate(today)
  const pace = calculateResolutionPace(resolution, entries, safeToday)
  const velocity = calculateResolutionVelocity(resolution, entries, safeToday)

  const hasValidStartDate = isValidDateString(resolution.startDate)
  const hasValidDeadline = isValidDateString(resolution.deadline)
  const isArchived = Boolean(resolution.archived)
  const isOverdue =
    hasValidDeadline &&
    differenceInCalendarDays(parseISO(safeToday), parseISO(resolution.deadline)) > 0 &&
    pace.status !== 'completed'

  const projectedCompletionDate = pace.projectedCompletionDate
  const projectedDaysDeltaFromDeadline =
    hasValidDeadline && projectedCompletionDate
      ? differenceInCalendarDays(parseISO(resolution.deadline), parseISO(projectedCompletionDate))
      : null

  let classification: PaceRiskClassification
  if (pace.status === 'completed') {
    classification = 'completed'
  } else if (pace.status === 'not-started') {
    classification = 'not-started'
  } else if (!hasValidDeadline) {
    classification = 'no-deadline'
  } else if (isOverdue || (velocity.total7d === 0 && pace.daysElapsed >= 7)) {
    classification = 'stalled'
  } else if (pace.status === 'behind' || (projectedDaysDeltaFromDeadline !== null && projectedDaysDeltaFromDeadline < 0)) {
    classification = 'at-risk'
  } else {
    classification = 'on-track'
  }

  return {
    resolutionId: resolution.id,
    classification,
    pace,
    velocity,
    hasValidDeadline,
    hasValidStartDate,
    isOverdue,
    isArchived,
    projectedCompletionDate,
    projectedDaysDeltaFromDeadline
  }
}

export function calculateHabitResolutionAlignment(
  resolution: Resolution,
  habits: Habit[],
  checkIns: CheckIn[],
  entries: ProgressEntry[],
  today = localDateString()
): HabitResolutionAlignment {
  const safeToday = safeTodayDate(today)
  const linkedHabits = habits.filter((h) => !h.archived && h.resolutionId === resolution.id)
  const linkedHabitIds = linkedHabits.map((h) => h.id)

  const window30Set = new Set(recentLocalDates(30, safeToday))
  const progressDaysSet = new Set(
    entries
      .filter(
        (entry) =>
          entry.resolutionId === resolution.id &&
          isValidDateString(entry.date) &&
          window30Set.has(entry.date)
      )
      .map((entry) => entry.date)
  )

  if (linkedHabits.length === 0) {
    return {
      resolutionId: resolution.id,
      linkedHabitCount: 0,
      linkedHabitIds: [],
      habitCheckInRate7d: 0,
      habitCheckInRate30d: 0,
      bestHabitStreak: 0,
      progressActiveDaysWindow: progressDaysSet.size,
      habitActiveDaysWindow: 0,
      coOccurrenceDays: 0,
      alignmentScore: 0,
      signal: 'no-linked-habits'
    }
  }

  const summaries = linkedHabits.map((habit) =>
    calculateHabitStreaks(checkIns, habit.id, safeToday)
  )

  const habitCheckInRate7d = Math.round(
    summaries.reduce((sum, s) => sum + s.rate7d, 0) / summaries.length
  )
  const habitCheckInRate30d = Math.round(
    summaries.reduce((sum, s) => sum + s.rate30d, 0) / summaries.length
  )
  const bestHabitStreak = Math.max(0, ...summaries.map((s) => s.currentStreak))

  const linkedIdSet = new Set(linkedHabitIds)
  const habitDaysSet = new Set(
    checkIns
      .filter(
        (item) =>
          linkedIdSet.has(item.habitId) &&
          isValidDateString(item.date) &&
          window30Set.has(item.date)
      )
      .map((item) => item.date)
  )

  let coOccurrenceDays = 0
  for (const day of progressDaysSet) {
    if (habitDaysSet.has(day)) {
      coOccurrenceDays += 1
    }
  }

  const unionDays = new Set([...progressDaysSet, ...habitDaysSet]).size
  const overlapRatio = unionDays > 0 ? coOccurrenceDays / unionDays : 0
  const rawScore = habitCheckInRate30d * 0.5 + overlapRatio * 50
  const alignmentScore = Math.round(clampBounded(rawScore, 0, 100))

  let signal: HabitAlignmentSignal
  if (habitCheckInRate7d >= 60 && progressDaysSet.size >= 3 && coOccurrenceDays >= 2) {
    signal = 'strong-alignment'
  } else if (habitCheckInRate7d >= 50 && progressDaysSet.size < 2) {
    signal = 'habit-leading'
  } else if (progressDaysSet.size >= 3 && habitCheckInRate7d < 30) {
    signal = 'progress-leading'
  } else {
    signal = 'disconnected'
  }

  return {
    resolutionId: resolution.id,
    linkedHabitCount: linkedHabits.length,
    linkedHabitIds,
    habitCheckInRate7d,
    habitCheckInRate30d,
    bestHabitStreak,
    progressActiveDaysWindow: progressDaysSet.size,
    habitActiveDaysWindow: habitDaysSet.size,
    coOccurrenceDays,
    alignmentScore,
    signal
  }
}

export function analyzeReflectionTrends(
  reviews: ResolutionReview[],
  checkIns: CheckIn[],
  entries: ProgressEntry[],
  today = localDateString()
): ReflectionTrendSummary {
  const safeToday = safeTodayDate(today)
  const validReviews = [...reviews]
    .filter((rev) => isValidDateString(rev.date) && Number.isFinite(Number(rev.rating)))
    .sort((a, b) => a.date.localeCompare(b.date))

  const window7Set = new Set(recentLocalDates(7, safeToday))
  const recentCheckIns = checkIns.filter(
    (item) => isValidDateString(item.date) && window7Set.has(item.date)
  )
  const recentEntries = entries.filter(
    (entry) => isValidDateString(entry.date) && window7Set.has(entry.date)
  )

  const uniqueHabitIds7d = new Set(recentCheckIns.map((item) => item.habitId)).size
  const uniqueActiveDays7d = new Set([
    ...recentCheckIns.map((item) => item.date),
    ...recentEntries.map((entry) => entry.date)
  ]).size

  const habitAdherenceRate = Math.round(
    clampBounded((uniqueActiveDays7d / 7) * 100 + uniqueHabitIds7d * 5, 0, 100)
  )
  const resolutionMomentumRate = Math.round(
    clampBounded((new Set(recentEntries.map((e) => e.date)).size / 7) * 100, 0, 100)
  )

  if (validReviews.length === 0) {
    return {
      reviewCount: 0,
      averageRating: 0,
      recentAverageRating: 0,
      previousAverageRating: null,
      ratingDelta: 0,
      trend: 'insufficient-data',
      latestRating: null,
      latestReviewDate: null,
      habitAdherenceRate,
      resolutionMomentumRate,
      mismatchSignal: 'insufficient-data'
    }
  }

  const ratings = validReviews.map((rev) => Number(rev.rating))
  const averageRating = Number(
    (ratings.reduce((sum, r) => sum + r, 0) / ratings.length).toFixed(2)
  )

  const splitIndex = Math.max(1, Math.floor(ratings.length / 2))
  const previousSlice = ratings.slice(0, splitIndex)
  const recentSlice = ratings.slice(splitIndex)

  const recentAverageRating = Number(
    (recentSlice.reduce((sum, r) => sum + r, 0) / recentSlice.length).toFixed(2)
  )
  const previousAverageRating =
    ratings.length >= 2
      ? Number((previousSlice.reduce((sum, r) => sum + r, 0) / previousSlice.length).toFixed(2))
      : null

  const ratingDelta =
    previousAverageRating !== null
      ? Number((recentAverageRating - previousAverageRating).toFixed(2))
      : 0

  let trend: ReflectionTrendDirection = 'insufficient-data'
  if (ratings.length < 2) {
    trend = 'insufficient-data'
  } else if (ratingDelta >= 0.35) {
    trend = 'improving'
  } else if (ratingDelta <= -0.35) {
    trend = 'declining'
  } else {
    trend = 'stable'
  }

  const latestReview = validReviews[validReviews.length - 1]
  const normalizedRatingPct = clampBounded(((latestReview.rating - 1) / 4) * 100, 0, 100)
  const actualActivityPct = (habitAdherenceRate + resolutionMomentumRate) / 2

  let mismatchSignal: ReflectionMismatchSignal = 'aligned'
  if (normalizedRatingPct - actualActivityPct >= 25) {
    mismatchSignal = 'optimistic-reflection'
  } else if (actualActivityPct - normalizedRatingPct >= 25) {
    mismatchSignal = 'underestimated-progress'
  }

  return {
    reviewCount: validReviews.length,
    averageRating,
    recentAverageRating,
    previousAverageRating,
    ratingDelta,
    trend,
    latestRating: Number(latestReview.rating),
    latestReviewDate: latestReview.date,
    habitAdherenceRate,
    resolutionMomentumRate,
    mismatchSignal
  }
}

export function generateAdaptiveCoachRecommendations(
  input: CoachRecommendationInput
): CoachRecommendation[] {
  const safeToday = safeTodayDate(input.today)
  const activeResolutions = input.resolutions.filter((r) => !r.archived)
  const activeHabits = input.habits.filter((h) => !h.archived)
  const reviews = input.reviews ?? []

  const recommendations: CoachRecommendation[] = []

  for (const resolution of activeResolutions) {
    const projection = classifyResolutionPace(resolution, input.entries, safeToday)
    const alignment = calculateHabitResolutionAlignment(
      resolution,
      activeHabits,
      input.checkIns,
      input.entries,
      safeToday
    )

    if (projection.classification === 'completed') {
      recommendations.push({
        id: `celebration-${resolution.id}`,
        priority: 'low',
        category: 'celebration',
        title: `Completed: ${resolution.title}`,
        message: `You hit your target for ${resolution.title}. Lock in your supporting habits so the gain sticks.`,
        targetId: resolution.id
      })
      continue
    }

    if (projection.classification === 'stalled' || projection.classification === 'at-risk') {
      recommendations.push({
        id: `pace-${resolution.id}`,
        priority: 'high',
        category: 'pace',
        title: `Refocus pace on ${resolution.title}`,
        message: `Current pace is ${projection.classification}. Aim for about ${projection.pace.requiredDailyRate.toFixed(1)} ${resolution.unit}/day across the remaining ${projection.pace.daysRemaining} day(s).`,
        targetId: resolution.id
      })
    } else if (projection.velocity.trend === 'slowing') {
      recommendations.push({
        id: `momentum-${resolution.id}`,
        priority: 'medium',
        category: 'momentum',
        title: `Rebuild momentum for ${resolution.title}`,
        message: `Your 7-day pace slowed compared to your 30-day average. Log a small session today to keep the streak moving.`,
        targetId: resolution.id
      })
    }

    if (alignment.signal === 'no-linked-habits') {
      recommendations.push({
        id: `alignment-link-${resolution.id}`,
        priority: 'medium',
        category: 'habit-alignment',
        title: `Link a habit to ${resolution.title}`,
        message: `No active habits are linked to ${resolution.title} yet. Pairing it with a recurring habit makes progress easier to sustain.`,
        targetId: resolution.id
      })
    } else if (alignment.signal === 'disconnected' || alignment.signal === 'habit-leading') {
      recommendations.push({
        id: `alignment-sync-${resolution.id}`,
        priority: 'medium',
        category: 'habit-alignment',
        title: `Connect habit check-ins to ${resolution.title}`,
        message: `Your linked habit activity and logged resolution progress are out of sync. Record progress right after completing a linked habit.`,
        targetId: resolution.id
      })
    }
  }

  const reflection = analyzeReflectionTrends(reviews, input.checkIns, input.entries, safeToday)
  if (reflection.mismatchSignal === 'underestimated-progress') {
    recommendations.push({
      id: 'reflection-underestimated',
      priority: 'low',
      category: 'reflection',
      title: 'Give yourself credit for steady progress',
      message: 'Your recent check-in and progress activity are stronger than your reflection rating suggests.'
    })
  } else if (reflection.mismatchSignal === 'optimistic-reflection') {
    recommendations.push({
      id: 'reflection-optimistic',
      priority: 'low',
      category: 'reflection',
      title: 'Align reflections with recent check-ins',
      message: 'Your reflection ratings are higher than recent logged activity—pick one small habit check-in to back it up.'
    })
  }

  if (recommendations.length === 0) {
    recommendations.push({
      id: 'momentum-steady',
      priority: 'low',
      category: 'momentum',
      title: 'Keep your steady rhythm going',
      message: 'Your resolutions and habits are moving along steadily. Stay consistent with one check-in today.'
    })
  }

  return recommendations
}
