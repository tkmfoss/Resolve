import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Glop } from '../../components/Glop'
import { repository } from '../../data/repository'
import {
  analyzeReflectionTrends,
  calculateHabitResolutionAlignment,
  classifyResolutionPace,
  generateAdaptiveCoachRecommendations,
  type CoachRecommendation
} from '../../domain/analytics'
import type { CheckIn, Habit, ProgressEntry, Resolution, ResolutionReview } from '../../domain/types'
import { useLocalToday } from '../../hooks/useLocalToday'

type GlopMood = 'happy' | 'thinking' | 'cheering' | 'gentle'

const CATEGORY_FALLBACK_ADVICE: Record<string, string> = {
  health: 'Protect steady energy with small daily steps instead of trying to catch up all at once.',
  fitness: 'Short, repeatable sessions build lasting momentum—keep your scheduled workouts realistic.',
  nutrition: 'Plan your next meal or snack ahead so consistency does not rely on late-day willpower.',
  hydration: 'Anchor water check-ins to existing daily cues like meals or desk breaks.',
  learning: 'A focused 15–20 minute block most days beats sporadic marathon catch-up sessions.',
  productivity: 'Pick one clear win early in the day and record progress right after finishing it.',
  default: 'Focus on one concrete action today and link it to a habit you can repeat consistently.'
}

function getFallbackCategoryAdvice(category: string): string {
  const normalized = category.trim().toLowerCase()
  return CATEGORY_FALLBACK_ADVICE[normalized] ?? CATEGORY_FALLBACK_ADVICE.default
}

export function CoachPage() {
  const [resolutions, setResolutions] = useState<Resolution[]>([])
  const [habits, setHabits] = useState<Habit[]>([])
  const [entries, setEntries] = useState<ProgressEntry[]>([])
  const [checkIns, setCheckIns] = useState<CheckIn[]>([])
  const [reviews, setReviews] = useState<ResolutionReview[]>([])
  const [selectedResolutionId, setSelectedResolutionId] = useState<string>('')

  useEffect(() => {
    void Promise.all([
      repository.resolutions(),
      repository.habits(),
      repository.entries(),
      repository.checkIns(),
      repository.reviews()
    ]).then(([r, h, e, c, rev]) => {
      setResolutions(r)
      setHabits(h)
      setEntries(e)
      setCheckIns(c)
      setReviews(rev)
    })
  }, [])

  const today = useLocalToday()
  const activeResolutions = useMemo(() => resolutions.filter((r) => !r.archived), [resolutions])
  const activeHabits = useMemo(() => habits.filter((h) => !h.archived), [habits])

  const focusedResolution = useMemo(() => {
    if (activeResolutions.length === 0) return null
    return (
      activeResolutions.find((r) => r.id === selectedResolutionId) ?? activeResolutions[0]
    )
  }, [activeResolutions, selectedResolutionId])

  const recommendations = useMemo(
    () =>
      generateAdaptiveCoachRecommendations({
        resolutions: activeResolutions,
        habits: activeHabits,
        entries,
        checkIns,
        reviews,
        today
      }),
    [activeResolutions, activeHabits, entries, checkIns, reviews, today]
  )

  const orderedRecommendations = useMemo(() => {
    if (!focusedResolution) return recommendations
    const matching = recommendations.filter(
      (rec: CoachRecommendation) => rec.targetId === focusedResolution.id
    )
    const remaining = recommendations.filter(
      (rec: CoachRecommendation) => rec.targetId !== focusedResolution.id
    )
    return matching.length > 0 ? [...matching, ...remaining] : recommendations
  }, [recommendations, focusedResolution])

  const focusedDetails = useMemo(() => {
    if (!focusedResolution) return null
    const resEntries = entries.filter((entry) => entry.resolutionId === focusedResolution.id)
    const linkedHabits = activeHabits.filter((habit) => habit.resolutionId === focusedResolution.id)
    const progressTotal = resEntries.reduce((sum, item) => sum + item.value, 0)
    const paceProjection = classifyResolutionPace(focusedResolution, resEntries, today)
    const alignment = calculateHabitResolutionAlignment(
      focusedResolution,
      activeHabits,
      checkIns,
      entries,
      today
    )
    const reflection = analyzeReflectionTrends(reviews, checkIns, entries, today)

    return {
      linkedHabits,
      progressTotal,
      paceProjection,
      alignment,
      reflection,
      categoryTip: getFallbackCategoryAdvice(focusedResolution.category)
    }
  }, [focusedResolution, entries, activeHabits, checkIns, reviews, today])

  const glopMood: GlopMood = useMemo(() => {
    if (orderedRecommendations.some((rec: CoachRecommendation) => rec.priority === 'high')) {
      return 'cheering'
    }
    if (orderedRecommendations.some((rec: CoachRecommendation) => rec.category === 'celebration')) {
      return 'cheering'
    }
    return 'happy'
  }, [orderedRecommendations])

  return (
    <section>
      <div className="page-heading-row">
        <div>
          <p className="eyebrow">Adaptive guidance</p>
          <h1 className="page-title">Glop Coach</h1>
          <p className="text-muted">
            Actionable steps based on pace projections, habit alignment, velocity, and reflection trends.
          </p>
        </div>
        <Glop mood={glopMood} size="large" />
      </div>

      {activeResolutions.length > 0 && focusedResolution && focusedDetails ? (
        <>
          <section className="surface-panel mt-5 p-5">
            <div className="pace-card-top">
              <div>
                <span className="panel-kicker">Active resolution focus</span>
                <h2 className="section-title mt-1">{focusedResolution.title}</h2>
                <p className="pace-subtext">
                  Progress logged:{' '}
                  <strong>
                    {focusedDetails.progressTotal} / {focusedResolution.target}{' '}
                    {focusedResolution.unit}
                  </strong>{' '}
                  · Linked habits: <strong>{focusedDetails.linkedHabits.length}</strong> · Category:{' '}
                  <strong>{focusedResolution.category || 'General'}</strong>
                </p>
              </div>

              {activeResolutions.length > 1 && (
                <label className="text-muted">
                  Resolution:{' '}
                  <select
                    value={focusedResolution.id}
                    onChange={(event) => setSelectedResolutionId(event.target.value)}
                  >
                    {activeResolutions.map((res) => (
                      <option key={res.id} value={res.id}>
                        {res.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <p className="pace-subtext mt-3">
              Pace: <strong>{focusedDetails.paceProjection.classification}</strong> · Habit
              alignment: <strong>{focusedDetails.alignment.signal}</strong> · Reflection signal:{' '}
              <strong>{focusedDetails.reflection.mismatchSignal}</strong>
            </p>
            <p className="text-muted mt-2">{focusedDetails.categoryTip}</p>
          </section>

          <section className="surface-panel mt-4 p-5">
            <h2 className="section-title">Adaptive recommendations</h2>
            <div className="pace-list">
              {orderedRecommendations.map((rec: CoachRecommendation) => (
                <article key={rec.id} className="pace-card">
                  <div className="pace-card-top">
                    <strong>{rec.title}</strong>
                    <span className="pace-badge">
                      {rec.priority} · {rec.category}
                    </span>
                  </div>
                  <p className="mt-2">{rec.message}</p>
                </article>
              ))}
            </div>
          </section>
        </>
      ) : (
        <section className="surface-panel mt-5 p-5">
          <h2 className="section-title">No active resolutions yet</h2>
          <p className="text-muted mt-2">
            Create a resolution to get adaptive coaching tailored to your pace and habits.{' '}
            <Link className="text-link" to="/resolutions/new">
              Create a resolution
            </Link>
            .
          </p>
        </section>
      )}
    </section>
  )
}
