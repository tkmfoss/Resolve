import { useState } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import { repository } from '../../data/repository'
import { changeBreaks, type BreakChange, type HabitBreak } from '../../domain/breaks'
import { countScheduledDates, nextScheduledDate, scheduledDates } from '../../domain/recurrence'
import type { Habit } from '../../domain/types'

function previewBreak(habit: Habit, range: HabitBreak, today: string) {
  try {
    const breaks = changeBreaks(habit.breaks, { action: 'schedule', range }, today)
    const { start, end } = range
    const count = countScheduledDates(habit.scheduleHistory, start, end)
    const dates = count > 0 && count <= 5 ? scheduledDates(habit.scheduleHistory, start, end).join(' · ') : ''
    const next = nextScheduledDate(habit.scheduleHistory, end, breaks)
    return { count, dates, next }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Check your break dates.' }
  }
}

type Props = { habit: Habit; today: string; refresh: () => Promise<void> }

export function BreakEditor({ habit, today, refresh }: Props) {
  const [draft, setDraft] = useState<HabitBreak>()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const preview = draft && previewBreak(habit, draft, today)

  function edit(range?: HabitBreak) {
    setDraft(range)
    setError('')
  }

  async function save(change: BreakChange) {
    setPending(true)
    setError('')
    try {
      await repository.changeHabitBreak(habit.id, change)
      edit()
      await refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update this break.')
    } finally {
      setPending(false)
    }
  }

  return <div className="mt-3 text-sm">
    {habit.breaks?.filter(b => b.end >= today).map(range => {
      const active = range.start <= today
      const next = nextScheduledDate(habit.scheduleHistory, range.end, habit.breaks)
      return <div key={range.start} className="surface-panel mb-2 flex flex-wrap items-center justify-between gap-2 p-3">
        <div>
          <strong>{active ? 'On break' : 'Planned break'}</strong> · {range.start} to {range.end}
          <p className="text-muted">{next ? 'Next due after break: ' + next : 'No upcoming date'}</p>
        </div>
        <button type="button" className="text-link" disabled={pending}
          onClick={() => void save({ action: active ? 'resume' : 'cancel', range })}>
          {active ? 'Resume today' : 'Cancel break'}
        </button>
      </div>
    })}
    {draft && preview ? (
      <form className="surface-panel p-4" onSubmit={event => {
        event.preventDefault()
        if (!preview.error && !pending) void save({ action: 'schedule', range: draft })
      }}>
        <h3 className="font-medium">Schedule a break for {habit.title}</h3>
        <p className="text-muted">Both dates are included. Skipped days won’t add to or break your streak.</p>
        <div className="my-3 grid gap-3 sm:grid-cols-2">
          <label className="field"><span>Break start</span>
            <input type="date" required min={today} value={draft.start} onChange={e => edit({ ...draft, start: e.target.value })} />
          </label>
          <label className="field"><span>Break end</span>
            <input type="date" required min={draft.start || today} value={draft.end} onChange={e => edit({ ...draft, end: e.target.value })} />
          </label>
        </div>
        <div aria-live="polite">
          {preview.error ? <ErrorMessage>{preview.error}</ErrorMessage> : <>
            <p>Scheduled days skipped: {preview.count}{preview.dates && ' (' + preview.dates + ')'}</p>
            <p>{preview.next ? 'Next due after break: ' + preview.next : 'No upcoming date'}</p>
          </>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="button-primary" disabled={pending || Boolean(preview.error)}>Confirm break</button>
          <button type="button" className="button-secondary" disabled={pending} onClick={() => edit()}>Cancel</button>
        </div>
      </form>
    ) : <button type="button" className="text-link" disabled={pending}
      onClick={() => edit({ start: today, end: today })}>Schedule break</button>}
    {error && <ErrorMessage>{error}</ErrorMessage>}
  </div>
}
