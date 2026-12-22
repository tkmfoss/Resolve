import { DependencyStatus } from '../resolutions/DependencyPlan'
import { useResolutionPlans } from '../../hooks/useResolutionPlans'
import { milestoneSummary } from '../../domain/milestones'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import { repository } from '../../data/repository'
import type { CheckIn, Habit } from '../../domain/types'
import { useLocalToday } from '../../hooks/useLocalToday'
import { isScheduled } from '../../domain/recurrence'
import { isResolutionComplete, progressPercent, resolutionProgress, displayProgress } from '../../domain/progress'
import { ProgressBar } from '../../components/ProgressBar'
import { ErrorMessage } from '../../components/ErrorMessage'
import { ResolutionCheckIn } from './ResolutionCheckIn'

export function Dashboard() {
  const [habits, setHabits] = useState<Habit[]>([]); const [checkIns, setCheckIns] = useState<CheckIn[]>([]); const [error, setError] = useState('')
  async function refresh() { const [h,c] = await Promise.all([repository.habits(), repository.checkIns()]); setHabits(h); setCheckIns(c) }
  useEffect(() => { void refresh().catch(() => setError('Could not load your local data. Your browser storage may be unavailable.')) }, [])
  const today = useLocalToday(); const { resolutions, entries, plans, error: planningError } = useResolutionPlans(today); const activeHabits = habits.filter(h => !h.archived && isScheduled(h.scheduleHistory, today, h.breaks)); const done = (id: string) => checkIns.some(c => c.habitId === id && c.date === today)
  async function toggle(id: string, checked: boolean) {
    setCheckIns(current => checked ? [...current, { id: `pending-${id}-${today}`, habitId: id, date: today, createdAt: '' }] : current.filter(item => item.habitId !== id || item.date !== today))
    try {
      await repository.setCheckIn(id, today, checked)
      const snapshot = await repository.checkIns()
      await new Promise(resolve => setTimeout(resolve, checked ? 180 : 35))
      setCheckIns(snapshot)
    }
    catch { await refresh(); setError('Could not save this check-in. Please try again.') }
  }
  const active = resolutions.filter(r => !r.archived && !isResolutionComplete(r, entries.filter(e => e.resolutionId === r.id)))
  const completed = resolutions.filter(r => !r.archived && isResolutionComplete(r, entries.filter(e => e.resolutionId === r.id)))
  return <section><div className="dashboard-header"><div><p className="dashboard-date">{format(parseISO(today), 'EEEE, MMMM d')}</p><h1 className="page-title">Today</h1></div><span className="status-pill">{active.length} {active.length==1? 'active resolution':'active resolutions'}</span></div>{error && <ErrorMessage>{error}</ErrorMessage>}{planningError && <ErrorMessage>{planningError}</ErrorMessage>}
    <ResolutionCheckIn />
    <div className="dashboard-grid"><section className="surface-panel"><div className="panel-header"><h2 className="section-title">Habits today</h2><span className="panel-kicker">{activeHabits.filter(h => done(h.id)).length} / {activeHabits.length} done</span></div><div className="panel-body">{activeHabits.length === 0 ? <p className="empty-state">No habits scheduled today. <Link className="text-link" to="/habits">Add a habit</Link>.</p> : activeHabits.map(h => <label key={h.id} className={`habit-row${done(h.id) ? ' done' : ''}`}><input type="checkbox" checked={done(h.id)} onChange={e => void toggle(h.id, e.target.checked)} aria-label={`Complete ${h.title} today`} /><span>{h.title}</span></label>)}</div></section>
    <section className="surface-panel"><div className="panel-header"><h2 className="section-title">Resolution progress</h2><Link className="text-link text-xs" to="/resolutions">View all</Link></div><div className="panel-body">{active.length === 0 ? <p className="empty-state">{completed.length ? 'All active resolutions are complete.' : <>No active resolutions yet. <Link className="text-link" to="/resolutions/new">Add a resolution</Link>.</>}</p> : active.map(r => {
      const total = resolutionProgress(r, entries.filter(e => e.resolutionId === r.id))
      const { next } = milestoneSummary(r.milestones)
      return (
        <div key={r.id} className="resolution-row">
          <div className="resolution-row-top">
            <Link className="resolution-row-title" to={`/resolutions/${r.id}`}>{r.title}</Link>
            <span className="resolution-row-total">{displayProgress(total)} of {r.target} {r.unit}</span>
          </div>
          {plans?.get(r.id) && <div className="dependency-dashboard"><DependencyStatus plan={plans.get(r.id)!} /></div>}
          <ProgressBar percent={progressPercent(total, r.target)} label={`${r.title} progress`} />
          {next && <p className="milestone-next">Next · {next.title}
            {next.targetDate && <time dateTime={next.targetDate}> · {format(parseISO(next.targetDate), 'MMM d, yyyy')}</time>}
          </p>}
        </div>
      )
    })}
      {completed.length > 0 && <div className="completed-section"><h3 className="section-title">Completed</h3>{completed.map(r => <div key={r.id} className="completed-row"><Link className="resolution-row-title" to={`/resolutions/${r.id}`}>{r.title}</Link><span className="status-pill"><i className="status-dot" />Complete</span></div>)}</div>}
    </div></section></div>
  </section>
}
