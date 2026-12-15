import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import { Glop } from '../../components/Glop'
import { ProgressBar } from '../../components/ProgressBar'
import { repository } from '../../data/repository'
import type { CheckIn, Habit, ProgressEntry, Resolution, ResolutionReview } from '../../domain/types'
import { useLocalToday } from '../../hooks/useLocalToday'
import { isScheduled } from '../../domain/recurrence'
import {
  analyzeReflectionTrends,
  calculateHabitResolutionAlignment,
  calculateHabitStreaks,
  calculateResolutionPace,
  calculateWorkspaceVelocity,
  classifyResolutionPace,
  shiftLocalDate,
  type HabitAlignmentSignal,
  type PaceRiskClassification,
  type PaceStatus,
  type ReflectionMismatchSignal
} from '../../domain/analytics'

const PACE_LABELS: Record<PaceStatus, string> = {
  completed: 'Completed',
  ahead: 'Ahead of pace',
  'on-track': 'On track',
  behind: 'Behind pace',
  overdue: 'Overdue',
  'not-started': 'Not started'
}

const RISK_LABELS: Record<PaceRiskClassification, string> = {
  completed: 'Completed',
  'on-track': 'On track',
  'at-risk': 'At risk',
  stalled: 'Stalled',
  'no-deadline': 'No deadline',
  'not-started': 'Not started'
}

const ALIGNMENT_LABELS: Record<HabitAlignmentSignal, string> = {
  'strong-alignment': 'Strong habit alignment',
  'habit-leading': 'Habits ahead of progress',
  'progress-leading': 'Progress without habit sync',
  disconnected: 'Low habit & progress overlap',
  'no-linked-habits': 'No linked habits'
}

const MISMATCH_LABELS: Record<ReflectionMismatchSignal, string> = {
  aligned: 'Reflection matches activity',
  'optimistic-reflection': 'High reflection vs. slipping check-ins',
  'underestimated-progress': 'Strong progress vs. low reflection',
  'insufficient-data': 'Needs more reflections'
}

function formatSafeDate(dateStr: string | null): string | null {
  if (!dateStr) return null
  try {
    return format(parseISO(dateStr), 'MMM d, yyyy')
  } catch {
    return dateStr
  }
}

export function InsightsPage() {
  const [resolutions, setResolutions] = useState<Resolution[]>([])
  const [entries, setEntries] = useState<ProgressEntry[]>([])
  const [habits, setHabits] = useState<Habit[]>([])
  const [checkIns, setCheckIns] = useState<CheckIn[]>([])
  const [reviews, setReviews] = useState<ResolutionReview[]>([])

  useEffect(() => {
    void Promise.all([
      repository.resolutions(),
      repository.entries(),
      repository.habits(),
      repository.checkIns(),
      repository.reviews()
    ]).then(([r, e, h, c, rev]) => {
      setResolutions(r)
      setEntries(e)
      setHabits(h)
      setCheckIns(c)
      setReviews(rev)
    })
  }, [])

  const today = useLocalToday()
  const weekStart = shiftLocalDate(today, -6)
  const weekly = checkIns.filter((x) => x.date >= weekStart && x.date <= today).length
  const activeHabits = useMemo(() => habits.filter((x) => !x.archived), [habits])
  const activeResolutions = useMemo(() => resolutions.filter((x) => !x.archived), [resolutions])
  const scheduledToday = activeHabits.filter((habit) => isScheduled(habit.scheduleHistory, today))
  const habitRate = scheduledToday.length
    ? Math.round(
        (scheduledToday.reduce(
          (sum, x) => sum + (checkIns.some((y) => y.habitId === x.id && y.date === today) ? 1 : 0),
          0
        ) /
          scheduledToday.length) *
          100
      )
    : 0
  const reviewAverage = reviews.length
    ? reviews.reduce((s, x) => s + x.rating, 0) / reviews.length
    : 0

  const habitInsights = useMemo(
    () =>
      activeHabits
        .map((habit) => ({
          habit,
          streak: calculateHabitStreaks(checkIns, habit.id, today, habit.scheduleHistory)
        }))
        .sort(
          (a, b) => b.streak.currentStreak - a.streak.currentStreak || b.streak.rate30d - a.streak.rate30d
        ),
    [activeHabits, checkIns, today]
  )

  const resolutionPaces = useMemo(
    () =>
      activeResolutions.map((resolution) => {
        const resEntries = entries.filter((entry) => entry.resolutionId === resolution.id)
        return {
          resolution,
          pace: calculateResolutionPace(resolution, resEntries, today),
          projection: classifyResolutionPace(resolution, resEntries, today),
          alignment: calculateHabitResolutionAlignment(resolution, habits, checkIns, resEntries, today)
        }
      }),
    [activeResolutions, entries, habits, checkIns, today]
  )

  const velocitySummary = useMemo(
    () => calculateWorkspaceVelocity(resolutions, entries, habits, checkIns, today),
    [resolutions, entries, habits, checkIns, today]
  )

  const reflectionSummary = useMemo(
    () => analyzeReflectionTrends(reviews, checkIns, entries, today),
    [reviews, checkIns, entries, today]
  )

  const best = habitInsights[0]

  return (
    <section>
      <div className="page-heading-row">
        <div>
          <p className="eyebrow">Notice your progress</p>
          <h1 className="page-title">Insights</h1>
          <p className="text-muted">A simple picture of the effort you have been putting in.</p>
        </div>
        <Glop mood="cheering" size="large" />
      </div>
      <div className="insight-grid mt-6">
        <article className="surface-panel p-5">
          <span className="panel-kicker">Habit check-ins · last 7 days</span>
          <p className="insight-number">{weekly}</p>
          <p className="text-muted">Completed habit days</p>
        </article>
        <article className="surface-panel p-5">
          <span className="panel-kicker">Habits completed today</span>
          <p className="insight-number">{habitRate}%</p>
          <p className="text-muted">Of your habits scheduled today</p>
        </article>
        <article className="surface-panel p-5">
          <span className="panel-kicker">Check-in average</span>
          <p className="insight-number">{reviews.length ? `${reviewAverage.toFixed(1)}/5` : '—'}</p>
          <p className="text-muted">Across {reviews.length} reflections</p>
          <Link className="review-link" to="/reviews">View reflections</Link>
        </article>
        <article className="surface-panel p-5">
          <span className="panel-kicker">Active resolutions</span>
          <p className="insight-number">{activeResolutions.length}</p>
          <p className="text-muted">Goals you are working on</p>
        </article>
      </div>
      <section className="surface-panel mt-5 p-5">
        <h2 className="section-title">Rolling velocity &amp; reflection signals</h2>
        <p className="pace-subtext">
          7d progress: <strong>{velocitySummary.totalProgress7d}</strong> (
          {velocitySummary.averageResolutionDailyRate7d.toFixed(1)}/day avg) · 30d progress:{' '}
          <strong>{velocitySummary.totalProgress30d}</strong> (
          {velocitySummary.averageResolutionDailyRate30d.toFixed(1)}/day avg)
        </p>
        <p className="pace-subtext mt-2">
          Reflection signal: <strong>{MISMATCH_LABELS[reflectionSummary.mismatchSignal]}</strong> ·
          Trend: <strong>{reflectionSummary.trend}</strong>
        </p>
      </section>
      <section className="surface-panel mt-5 p-5">
        <h2 className="section-title">Resolution pace</h2>
        {resolutionPaces.length === 0 ? (
          <p className="text-muted">
            No active resolutions yet.{' '}
            <Link className="text-link" to="/resolutions/new">
              Create a resolution
            </Link>{' '}
            to see pace projections.
          </p>
        ) : (
          <div className="pace-list">
            {resolutionPaces.map(({ resolution, pace, projection, alignment }) => {
              const formattedDate = formatSafeDate(projection.projectedCompletionDate)
              return (
                <article key={resolution.id} className="pace-card">
                  <div className="pace-card-top">
                    <div>
                      <Link className="resolution-row-title" to={`/resolutions/${resolution.id}`}>
                        {resolution.title}
                      </Link>
                      <p className="pace-subtext">
                        {pace.total} of {pace.target} {resolution.unit} ({pace.percentComplete}% vs{' '}
                        {pace.expectedPercent}% expected)
                      </p>
                    </div>
                    <span className={`pace-badge pace-${pace.status}`}>
                      {PACE_LABELS[pace.status]} · {RISK_LABELS[projection.classification]}
                    </span>
                  </div>
                  <ProgressBar percent={pace.percentComplete} label={`${resolution.title} pace`} />
                  <div className="pace-meta">
                    <span>
                      {pace.status === 'completed'
                        ? 'Target reached'
                        : pace.requiredDailyRate !== null
                          ? `Need ${pace.requiredDailyRate} ${resolution.unit}/day (${pace.daysRemaining}d left)`
                          : `${pace.remaining} ${resolution.unit} remaining past deadline`}
                    </span>
                    {formattedDate && <span>Projected finish: {formattedDate}</span>}
                  </div>
                  <p className="pace-subtext mt-2">
                    Habit correlation: <strong>{ALIGNMENT_LABELS[alignment.signal]}</strong> (score{' '}
                    {Math.round(alignment.alignmentScore)}/100 · {alignment.coOccurrenceDays}{' '}
                    co-active days · 7d velocity {projection.velocity.total7d} {resolution.unit})
                  </p>
                </article>
              )
            })}
          </div>
        )}
      </section>
      <section className="surface-panel mt-4 p-5">
        <h2 className="section-title">Habit consistency</h2>
        {habitInsights.length === 0 ? (
          <p className="text-muted">
            Start checking off habits and your streaks will appear here.{' '}
            <Link className="text-link" to="/habits">
              Manage habits
            </Link>{' '}
            .
          </p>
        ) : (
          <div className="consistency-list">
            {habitInsights.map(({ habit, streak }) => (
              <div key={habit.id} className="consistency-row">
                <div>
                  <strong className="consistency-name">{habit.title}</strong>
                  <p className="pace-subtext">
                    Current: {streak.currentStreak}d · Best: {streak.longestStreak}d
                  </p>
                </div>
                <div className="consistency-rates">
                  <span>7d: {streak.rate7d}%</span>
                  <span>30d: {streak.rate30d}%</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="surface-panel mt-4 p-5">
        <h2 className="section-title">Your consistency</h2>
        {best && best.streak.checked30d > 0 ? (
          <p>
            Your leading habit is <strong>{best.habit.title}</strong> with a{' '}
            {best.streak.currentStreak}-day current streak (best {best.streak.longestStreak} days).
            Nice work showing up.
          </p>
        ) : (
          <p>Start checking off habits and your patterns will appear here. Every entry counts.</p>
        )}
        <p className="text-muted mt-3">
          Insights are calculated locally from your browser storage using your local calendar dates.
        </p>
      </section>
      <section className="surface-panel mt-4 p-5">
        <h2 className="section-title">Progress entries</h2>
        <p>{entries.length} total progress entries across all resolutions.</p>
      </section>
    </section>
  )
}
