import type { HabitBreak } from '../../domain/breaks'
import { useMemo } from 'react'
import { addCalendarDays } from '../../domain/dates'
import { describeRecurrence, scheduledDates, type Recurrence } from '../../domain/recurrence'

import { recurrenceFromDraft, type ScheduleDraft } from './scheduleDraft'

export function ScheduleEditor({ draft, onChange, today, editing, breaks }: {
  breaks?: HabitBreak[]
  draft: ScheduleDraft; onChange: (draft: ScheduleDraft) => void; today: string; editing: boolean
}) {
  const update = (patch: Partial<ScheduleDraft>) => onChange({ ...draft, ...patch })
  const preview = useMemo(() => {
    try {
      const rule = recurrenceFromDraft(draft)
      const from = editing && draft.effectiveFrom > today ? draft.effectiveFrom : today
      const dates = scheduledDates([{ effectiveFrom: from, recurrence: rule }], from, addCalendarDays(from, 29), breaks)
      return { description: describeRecurrence(rule), dates: dates.slice(0, 7), error: '' }
    } catch (error) {
      return { description: '', dates: [], error: error instanceof Error ? error.message : 'Invalid schedule.' }
    }
  }, [draft, today, editing, breaks])

  return <fieldset className="surface-panel mt-4 p-4">
    <legend className="font-medium">Habit schedule</legend>
    <label className="field"><span>Recurrence</span>
      <select value={draft.kind} onChange={e => update({ kind: e.target.value as Recurrence['kind'] })}>
        <option value="daily">Daily</option><option value="weekly">Selected weekdays</option>
        <option value="interval">Every N days</option><option value="monthly">Monthly</option>
      </select>
    </label>
    {draft.kind === 'weekly' && <div role="group" aria-label="Scheduled weekdays" className="mt-3 flex flex-wrap gap-3">
      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((name, day) => <label key={name}>
        <input type="checkbox" checked={draft.weekdays.includes(day)} onChange={e => update({
          weekdays: e.target.checked ? [...draft.weekdays, day] : draft.weekdays.filter(d => d !== day),
        })} /> {name}
      </label>)}
    </div>}
    {draft.kind === 'interval' && <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label className="field"><span>Repeat every (days)</span><input type="number" min="1" max="3650" required value={draft.every} onChange={e => update({ every: e.target.value })}/></label>
      <label className="field"><span>Interval anchor date</span><input type="date" required value={draft.anchor} onChange={e => update({ anchor: e.target.value })}/></label>
    </div>}
    {draft.kind === 'monthly' && <label className="field mt-3"><span>Day of month</span><input type="number" min="1" max="31" required value={draft.day} onChange={e => update({ day: e.target.value })}/><small>Months without this date are skipped.</small></label>}
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <label className="field"><span>Schedule start (optional)</span><input type="date" value={draft.startDate} onChange={e => update({ startDate: e.target.value })}/></label>
      <label className="field"><span>Schedule end (optional)</span><input type="date" value={draft.endDate} onChange={e => update({ endDate: e.target.value })}/></label>
    </div>
    {editing && <label className="field mt-3"><span>Schedule change effective from</span><input type="date" required min={addCalendarDays(today, 1)} value={draft.effectiveFrom} onChange={e => update({ effectiveFrom: e.target.value })}/><small>Changes apply tomorrow or later; previous days remain unchanged.</small></label>}
    <p className="text-muted mt-3" aria-live="polite">{preview.error || preview.description}</p>
    {!preview.error && <p className="text-muted">Upcoming dates (next 30 days): {preview.dates.length ? preview.dates.join(' · ') : 'None'}</p>}
  </fieldset>
}
