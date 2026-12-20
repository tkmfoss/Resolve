import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import { repository } from '../../data/repository'
import type { Habit, Resolution } from '../../domain/types'
import { useLocalToday } from '../../hooks/useLocalToday'
import { BreakEditor } from './BreakEditor'
import { breakOn } from '../../domain/breaks'
import { calculateHabitStreaks, recentLocalDates } from '../../domain/analytics'
import { ErrorMessage } from '../../components/ErrorMessage'
import { dailyHistory, describeRecurrence, isScheduled, nextScheduledDate, scheduleAt, type ScheduleVersion } from '../../domain/recurrence'
import { ScheduleEditor } from './ScheduleEditor'
import { draftFor, recurrenceFromDraft, type ScheduleDraft } from './scheduleDraft'

export function HabitsPage() {
  const today = useLocalToday()
  const [habits, setHabits] = useState<Habit[]>([])
  const [resolutions, setResolutions] = useState<Resolution[]>([])
  const [checkIns, setCheckIns] = useState<{ habitId: string; date: string; createdAt?: string }[]>([])
  const [pendingCheckIns, setPendingCheckIns] = useState<Set<string>>(new Set())
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [resolutionId, setResolutionId] = useState('')
  const [editing, setEditing] = useState<string>()
  const [showArchived, setShowArchived] = useState(false)
  const [error, setError] = useState('')
  const [scheduleDraft, setScheduleDraft] = useState<ScheduleDraft>(() => draftFor(today))
  const [originalSchedule, setOriginalSchedule] = useState<ScheduleDraft>()

  async function refresh() {
    const [h, r, c] = await Promise.all([repository.habits(), repository.resolutions(), repository.checkIns()])
    setHabits(h)
    setResolutions(r)
    setCheckIns(c)
  }

  useEffect(() => {
    void refresh().catch(() => setError('Could not load habits from local storage.'))
  }, [])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!title.trim()) {
      setError('Enter a habit name.')
      return
    }
    try {
      const recurrence = recurrenceFromDraft(scheduleDraft)
      let schedule: ScheduleVersion | undefined
      if (editing) {
        const oldRule = originalSchedule && recurrenceFromDraft(originalSchedule)
        if (JSON.stringify(oldRule) !== JSON.stringify(recurrence) || originalSchedule?.effectiveFrom !== scheduleDraft.effectiveFrom) {
          schedule = { effectiveFrom: scheduleDraft.effectiveFrom, recurrence }
        }
      } else if (recurrence.kind !== 'daily' || recurrence.startDate || recurrence.endDate) {
        schedule = { effectiveFrom: recurrence.startDate && recurrence.startDate < today ? recurrence.startDate : today, recurrence }
      }
      await repository.saveHabit({ title: title.trim(), description, ...(resolutionId ? { resolutionId } : {}) }, editing, schedule)
      reset()
      await refresh()
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save this habit. Your form data is still here; try again.')
    }
  }

  function reset() {
    setTitle('')
    setDescription('')
    setResolutionId('')
    setEditing(undefined)
    setScheduleDraft(draftFor(today))
    setOriginalSchedule(undefined)
    setError('')
  }

  async function check(habitId: string, date: string, checked: boolean) {
    const key = `${habitId}:${date}`
    setPendingCheckIns(current => new Set(current).add(key))
    setCheckIns(current =>
      checked
        ? [...current, { habitId, date }]
        : current.filter(item => item.habitId !== habitId || item.date !== date),
    )
    try {
      await repository.setCheckIn(habitId, date, checked)
      const latest = await repository.checkIns()
      setCheckIns(current => {
        const latestMap = new Map<string, { habitId: string; date: string; createdAt?: string }>(
          latest.map(item => [`${item.habitId}:${item.date}`, item]),
        )
        const pendingKeys = new Set(current.filter(item => !item.createdAt).map(item => `${item.habitId}:${item.date}`))
        for (const pendingKey of pendingKeys) {
          if (!latestMap.has(pendingKey)) {
            const optimistic = current.find(item => `${item.habitId}:${item.date}` === pendingKey)
            if (optimistic) latestMap.set(pendingKey, optimistic)
          }
        }
        return Array.from(latestMap.values())
      })
    } catch {
      await refresh()
      setError('Could not update this check-in. It may already exist.')
    } finally {
      setPendingCheckIns(current => {
        const next = new Set(current)
        next.delete(key)
        return next
      })
    }
  }

  async function remove(habit: Habit) {
    if (window.confirm(`Delete “${habit.title}” and its check-in history?`)) {
      try {
        await repository.deleteHabit(habit.id)
        await refresh()
      } catch {
        setError('Could not delete this habit.')
      }
    }
  }

  const visible = habits.filter(h => (showArchived ? h.archived : !h.archived))
  const weekDates = useMemo(() => recentLocalDates(7, today), [today])

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">Habits</h1>
          <p className="mt-1 text-sm text-stone-500">Small actions, checked off by day.</p>
        </div>
        <div className="flex gap-4 text-sm">
          <button className={!showArchived ? 'font-medium' : 'text-stone-500'} onClick={() => setShowArchived(false)}>
            Active
          </button>
          <button className={showArchived ? 'font-medium' : 'text-stone-500'} onClick={() => setShowArchived(true)}>
            Archived
          </button>
        </div>
      </div>

      {error && <ErrorMessage>{error}</ErrorMessage>}

      {!showArchived && (
        <form onSubmit={submit} className="mt-6 border-y border-stone-200 py-5">
          <h2 className="font-medium">{editing ? 'Edit habit' : 'Add a daily habit'}</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="field">
              <span>Habit name</span>
              <input
                required
                aria-label="Habit name"
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="Read for 20 minutes"
              />
            </label>
            <label className="field">
              <span>Link to a resolution (optional)</span>
              <select aria-label="Linked resolution" value={resolutionId} onChange={e => setResolutionId(e.target.value)}>
                <option value="">No linked resolution</option>
                {resolutions
                  .filter(r => !r.archived)
                  .map(r => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          <label className="field mt-3">
            <span>Description (optional)</span>
            <input aria-label="Habit description" value={description} onChange={e => setDescription(e.target.value)} />
          </label>
          <ScheduleEditor breaks={habits.find(h => h.id === editing)?.breaks} draft={scheduleDraft} onChange={setScheduleDraft} today={today} editing={Boolean(editing)} />
          <div className="mt-3 flex gap-3">
            <button className="button-primary">{editing ? 'Save habit' : 'Add habit'}</button>
            {editing && (
              <button type="button" className="button-secondary" onClick={reset}>
                Cancel
              </button>
            )}
          </div>
        </form>
      )}

      {visible.length === 0 ? (
        <p className="py-8 text-sm text-stone-500">No active habits today.</p>
      ) : (
        <ul className="divide-y divide-stone-200">
          {visible.map(h => {
            const linked = resolutions.find(r => r.id === h.resolutionId)
            const history = checkIns
              .filter(c => c.habitId === h.id)
              .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
              .slice(0, 5)
            const todayDone = checkIns.some(c => c.habitId === h.id && c.date === today)
            const checkPending = pendingCheckIns.has(`${h.id}:${today}`)
            const streak = calculateHabitStreaks(checkIns, h.id, today, h.scheduleHistory, h.breaks)
            const scheduledToday = isScheduled(h.scheduleHistory, today, h.breaks)
            const rule = scheduleAt(h.scheduleHistory, today)
            const next = nextScheduledDate(h.scheduleHistory, today, h.breaks)

            return (
              <li key={h.id} className="py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <label className="flex min-w-0 items-start gap-3">
                      <input
                        className="mt-1 h-4 w-4 accent-emerald-800"
                        type="checkbox"
                        checked={todayDone}
                        disabled={checkPending || (!scheduledToday && !todayDone)}
                        onChange={e => void check(h.id, today, e.target.checked)}
                        aria-label={`Complete ${h.title} today`}
                      />
                      <span>
                        <span className="font-medium">{h.title}</span>
                        {h.description && <span className="block text-sm text-stone-500">{h.description}</span>}
                        {linked && (
                          <Link className="mt-1 block text-xs text-stone-500 underline" to={`/resolutions/${linked.id}`}>
                            Linked to {linked.title}
                          </Link>
                        )}
                      </span>
                    </label>

                    <p className="text-muted mt-2">{rule ? describeRecurrence(rule) : 'Not started'} · {next ? 'Next: ' + next : 'No upcoming dates'}</p>
                    {(h.scheduleHistory ?? []).filter(v => v.effectiveFrom > today).map(v => <p key={v.effectiveFrom} className="text-muted">From {v.effectiveFrom}: {describeRecurrence(v.recurrence)}</p>)}
                    {!scheduledToday && !breakOn(h.breaks, today) && <p className="text-muted">Not scheduled today</p>}
                    <div className="streak-pills" aria-label={`${h.title} streak summary`}>
                      <span className="streak-pill">Current streak: {streak.currentStreak}d</span>
                      <span className="streak-pill">Best: {streak.longestStreak}d</span>
                      <span className="streak-pill">7d: {streak.expected7d ? streak.rate7d + '%' : '—'}</span>
                    </div>

                    {!h.archived && (
                      <div className="backfill-strip" role="group" aria-label={`Last 7 days for ${h.title}`}>
                        {weekDates.map(day => {
                          const dayDone = checkIns.some(c => c.habitId === h.id && c.date === day)
                          const scheduled = isScheduled(h.scheduleHistory, day, h.breaks)
                          const status = breakOn(h.breaks, day) ? 'On break' : dayDone ? 'Completed' : !scheduled ? 'Unscheduled' : day < today ? 'Missed' : 'Scheduled'
                          const dayPending = pendingCheckIns.has(`${h.id}:${day}`)
                          const parsed = parseISO(day)
                          return (
                            <button
                              key={day}
                              type="button"
                              className={`backfill-day${dayDone ? ' done' : ''}${!scheduled ? ' opacity-50' : ''}`}
                              title={status}
                              aria-pressed={dayDone}
                              aria-label={`${h.title} check-in for ${day}`}
                              disabled={dayPending || (!scheduled && !dayDone)}
                              onClick={() => void check(h.id, day, !dayDone)}
                            >
                              <span className="backfill-weekday">{format(parsed, 'EEE')}</span>
                              <span className="backfill-num">{format(parsed, 'd')}</span><span className="text-xs">{status}</span>
                            </button>
                          )
                        })}
                      </div>
                    )}

                    <span className="mt-2 block text-xs text-stone-500">
                      Recent: {history.length ? history.map(c => c.date).join(' · ') : 'No check-ins yet'}
                    </span>
                  </div>

                  <div className="flex gap-3 text-sm">
                    <button
                      className="text-stone-600 underline"
                      onClick={() => {
                        setEditing(h.id)
                        setTitle(h.title)
                        setDescription(h.description)
                        setResolutionId(h.resolutionId ?? '')
                        const history = h.scheduleHistory ?? dailyHistory()
                        const draft = draftFor(today, history[history.length - 1], true)
                        setScheduleDraft(draft)
                        setOriginalSchedule(draft)
                        setError('')
                      }}
                    >
                      Edit
                    </button>
                    <button
                      className="text-stone-600 underline"
                      onClick={async () => {
                        try {
                          await repository.archiveHabit(h.id, !h.archived)
                          await refresh()
                        } catch {
                          setError('Could not update archive status.')
                        }
                      }}
                    >
                      {h.archived ? 'Restore' : 'Archive'}
                    </button>
                    <button className="text-red-800 underline" onClick={() => void remove(h)}>
                      Delete
                    </button>
                  </div>
                </div>
                {!h.archived && <BreakEditor habit={h} today={today} refresh={refresh} />}
              </li>
            )
          })}
        </ul>
      )}

      <section className="mt-10 border-t border-stone-200 pt-5">
        <h2 className="section-title mt-0">Check-in history</h2>
        <p className="text-sm text-stone-500">
          Use today’s checkbox or the 7-day strip to record scheduled occurrences. Unscheduled dates do not count as missed; historical check-ins remain visible.
        </p>
      </section>
    </section>
  )
}
