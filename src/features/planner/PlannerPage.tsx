import { useEffect, useState } from 'react'
import { db } from '../../data/database'
import { localDateString } from '../../domain/dates'
import { buildWeeklyPlan, validatePlannerSettings, type WeeklyPlan, type WeeklyPlannerSettings } from '../../domain/weeklyPlanner'
import type { Habit, Resolution } from '../../domain/types'
import { ErrorMessage } from '../../components/ErrorMessage'

const labels = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const initial: WeeklyPlannerSettings = { capacity: [0, 0, 0, 0, 0, 0, 0], habitMinutes: {}, resolutionMinutes: {} }
export function PlannerPage() {
  const [settings, setSettings] = useState(initial)
  const [start, setStart] = useState(localDateString())
  const [habits, setHabits] = useState<Habit[]>([])
  const [resolutions, setResolutions] = useState<Resolution[]>([])
  const [plan, setPlan] = useState<WeeklyPlan>()
  const [error, setError] = useState('')
  useEffect(() => { void Promise.all([db.plannerSettings.get('weekly'), db.habits.toArray(), db.resolutions.toArray()]).then(([saved, h, r]) => { if (saved) setSettings(saved); setHabits(h.filter(x => !x.archived)); setResolutions(r.filter(x => !x.archived)) }).catch(() => setError('Could not load planner data.')) }, [])
  async function generate() {
    try { validatePlannerSettings(settings); await db.plannerSettings.put({ ...settings, id: 'weekly' }); setPlan(buildWeeklyPlan(start, settings, await db.resolutions.toArray(), await db.entries.toArray(), await db.habits.toArray(), await db.checkIns.toArray())); setError('') }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not generate plan.') }
  }
  function estimate(kind: 'habitMinutes' | 'resolutionMinutes', id: string, raw: string) {
    setSettings(prev => { const next = { ...prev[kind] }; if (raw === '') delete next[id]; else next[id] = Number(raw); return { ...prev, [kind]: next } })
  }
  return <section><h1 className="page-title">Weekly planner</h1><p>Set your available minutes and session estimates, then generate a seven-day plan.</p>{error && <ErrorMessage>{error}</ErrorMessage>}<label className="field"><span>Starting date</span><input type="date" value={start} onChange={e => setStart(e.target.value)} /></label><h2 className="section-title">Daily availability</h2><div className="planner-grid">{labels.map((label, index) => <label className="field" key={label}><span>{label} (minutes)</span><input type="number" min="0" max="1440" value={settings.capacity[index]} onChange={e => setSettings(prev => ({ ...prev, capacity: prev.capacity.map((v, i) => i === index ? Number(e.target.value) : v) }))} /></label>)}</div><h2 className="section-title">Habit session estimates</h2>{habits.length ? habits.map(h => <label className="field" key={h.id}><span>{h.title} (minutes)</span><input type="number" min="1" max="1440" value={settings.habitMinutes[h.id] ?? ''} onChange={e => estimate('habitMinutes', h.id, e.target.value)} /></label>) : <p>No active habits.</p>}<h2 className="section-title">Resolution session estimates</h2>{resolutions.length ? resolutions.map(r => <label className="field" key={r.id}><span>{r.title} (minutes)</span><input type="number" min="1" max="1440" value={settings.resolutionMinutes[r.id] ?? ''} onChange={e => estimate('resolutionMinutes', r.id, e.target.value)} /></label>) : <p>No active resolutions.</p>}<button className="button-primary" onClick={() => void generate()}>Generate plan</button>{plan && <section aria-label="Weekly plan"><h2 className="section-title">Your plan</h2>{plan.days.map(day => <div className="content-section" key={day.date}><h3>{day.date} · {day.used}/{day.capacity} minutes</h3>{day.items.length ? <ul>{day.items.map(item => <li key={item.kind + item.id}>{item.title} — {item.minutes} min</li>)}</ul> : <p>No sessions scheduled.</p>}</div>)}<h2 className="section-title">Unscheduled</h2>{plan.unscheduled.length ? <ul>{plan.unscheduled.map((item, i) => <li key={item.kind + item.id + (item.date ?? '') + i}>{item.title}{item.date ? ` (${item.date})` : ''}: {item.reason}</li>)}</ul> : <p>All eligible sessions fit.</p>}</section>}</section>
}
