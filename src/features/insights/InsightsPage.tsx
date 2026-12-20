import { displayProgress } from '../../domain/progress'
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
  calculateHabitStreaks,
  calculateResolutionPace,
  shiftLocalDate,
  type PaceStatus,
} from '../../domain/analytics'

const PACE_LABELS: Record<PaceStatus, string> = {
  completed: 'Completed',
  ahead: 'Ahead of pace',
  'on-track': 'On track',
  behind: 'Behind pace',
  overdue: 'Overdue',
  'not-started': 'Not started',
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
      repository.reviews(),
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
  const weekly = checkIns.filter(x => x.date >= weekStart && x.date <= today).length
  const activeHabits = useMemo(() => habits.filter(x => !x.archived), [habits])
  const activeResolutions = useMemo(() => resolutions.filter(x => !x.archived), [resolutions])

  const scheduledToday = activeHabits.filter(habit => isScheduled(habit.scheduleHistory, today, habit.breaks))
  const habitRate = scheduledToday.length
    ? Math.round(
        (scheduledToday.reduce((sum, x) => sum + (checkIns.some(y => y.habitId === x.id && y.date === today) ? 1 : 0), 0) /
          scheduledToday.length) *
          100,
      )
    : 0
  const reviewAverage = reviews.length ? reviews.reduce((s, x) => s + x.rating, 0) / reviews.length : 0

  const habitInsights = useMemo(
    () =>
      activeHabits
        .map(habit => ({
          habit,
          streak: calculateHabitStreaks(checkIns, habit.id, today, habit.scheduleHistory, habit.breaks),
        }))
        .sort((a, b) => b.streak.currentStreak - a.streak.currentStreak || b.streak.rate30d - a.streak.rate30d),
    [activeHabits, checkIns, today],
  )

  const resolutionPaces = useMemo(
    () =>
      activeResolutions.map(resolution => ({
        resolution,
        pace: calculateResolutionPace(
          resolution,
          entries.filter(entry => entry.resolutionId === resolution.id),
          today,
        ),
      })),
    [activeResolutions, entries, today],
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
          <p className="insight-number">{scheduledToday.length ? habitRate + '%' : '—'}</p>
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
        <h2 className="section-title">Resolution pace</h2>
        {resolutionPaces.length === 0 ? (
          <p className="text-muted">
            No active resolutions yet. <Link className="text-link" to="/resolutions/new">Create a resolution</Link> to see pace
            projections.
          </p>
        ) : (
          <div className="pace-list">
            {resolutionPaces.map(({ resolution, pace }) => (
              <article key={resolution.id} className="pace-card">
                <div className="pace-card-top">
                  <div>
                    <Link className="resolution-row-title" to={`/resolutions/${resolution.id}`}>
                      {resolution.title}
                    </Link>
                    <p className="pace-subtext">
                      {displayProgress(pace.total)} of {pace.target} {resolution.unit} ({pace.percentComplete}% vs {pace.expectedPercent}% expected)
                    </p>
                  </div>
                  <span className={`pace-badge pace-${pace.status}`}>{PACE_LABELS[pace.status]}</span>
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
                  {pace.projectedCompletionDate && (
                    <span>Projected finish: {format(parseISO(pace.projectedCompletionDate), 'MMM d, yyyy')}</span>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="surface-panel mt-4 p-5">
        <h2 className="section-title">Habit consistency</h2>
        {habitInsights.length === 0 ? (
          <p className="text-muted">
            Start checking off habits and your streaks will appear here. <Link className="text-link" to="/habits">Manage habits</Link>.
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
                  <span>7d: {streak.expected7d ? streak.rate7d + '%' : '—'}</span>
                  <span>30d: {streak.expected30d ? streak.rate30d + '%' : '—'}</span>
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
            Your leading habit is <strong>{best.habit.title}</strong> with a {best.streak.currentStreak}-day current streak
            (best {best.streak.longestStreak} days). Nice work showing up.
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
