import { DependencyPlan } from './DependencyPlan'
import { useResolutionPlans } from '../../hooks/useResolutionPlans'
import { Milestones } from './Milestones'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { format, parseISO } from 'date-fns'
import { repository } from '../../data/repository'
import type { ProgressEntry, Resolution } from '../../domain/types'
import { localDateString } from '../../domain/dates'
import { useLocalToday } from '../../hooks/useLocalToday'
import { isResolutionComplete, progressPercent, resolutionProgress, displayProgress, validateProgress } from '../../domain/progress'
import { ProgressBar } from '../../components/ProgressBar'
import { ErrorMessage } from '../../components/ErrorMessage'

export function ResolutionDetail() {
  const today = useLocalToday()
  const planning = useResolutionPlans(today)
  const { id = '' } = useParams(); const navigate = useNavigate()
  const [resolution, setResolution] = useState<Resolution>(); const [entries, setEntries] = useState<ProgressEntry[]>([])
  const [value, setValue] = useState(''); const [date, setDate] = useState(localDateString()); const [note, setNote] = useState('')
  const [editing, setEditing] = useState<string>(); const [error, setError] = useState('')
  const refresh = useCallback(async () => { const [r, all] = await Promise.all([repository.resolutions(), repository.entries()]); setResolution(r.find(item => item.id === id)); setEntries(all.filter(item => item.resolutionId === id).sort((a,b) => b.date.localeCompare(a.date))) }, [id])
  useEffect(() => { void refresh().catch(() => setError('Could not load this resolution from local storage.')) }, [refresh])
  if (!resolution) return <section><Link className="text-sm underline" to="/resolutions">← Resolutions</Link><h1 className="page-title">Resolution unavailable</h1>{error && <ErrorMessage>{error}</ErrorMessage>}</section>
  const total = resolutionProgress(resolution, entries); const done = isResolutionComplete(resolution, entries)
  async function submit(event: FormEvent) { event.preventDefault(); const validation = validateProgress(Number(value), date); if (validation) { setError(validation); return } if (resolution && date < resolution.startDate) { setError('Progress cannot be dated before this resolution starts.'); return } setError(''); try { const wasEditing = Boolean(editing); const savedId = await repository.saveEntry({ resolutionId: id, value: Number(value), date, note }, editing); setValue(''); setNote(''); setEditing(undefined); setDate(localDateString()); if (!wasEditing) { const saved = (await repository.entries()).find(entry => entry.id === savedId); if (saved) setEntries([...entries, saved]) } } catch { setError('Could not save progress. Your entry is still in the form; try again.') } }
  function edit(entry: ProgressEntry) { setEditing(entry.id); setValue(String(entry.value)); setDate(entry.date); setNote(entry.note) }
  async function remove(entry: ProgressEntry) { if (window.confirm('Delete this progress entry?')) { try { await repository.deleteEntry(entry.id); await refresh() } catch { setError('Could not delete this entry.') } } }
  async function removeResolution() { if (window.confirm('Delete this resolution and its progress entries? Linked habits will remain and be unlinked.')) { try { await repository.deleteResolution(id); navigate('/resolutions') } catch (err) { setError(err instanceof Error ? err.message : 'Could not delete this resolution.') } } }
  return <section>
    <Link className="detail-back" to="/resolutions">← All resolutions</Link>
    <div className="detail-heading"><div className="detail-heading-copy"><div className="detail-meta"><span className="category-pill">{resolution.category || 'Resolution'}</span><span className="detail-deadline">Due {format(parseISO(resolution.deadline), 'MMM d, yyyy')}</span>{done && <span className="status-pill"><i className="status-dot" />Completed</span>}</div><h1>{resolution.title}</h1>{resolution.description && <p className="detail-description">{resolution.description}</p>}</div><Link className="button-secondary" to={`/resolutions/${id}/edit`}>Edit resolution</Link></div>
    <div className="progress-summary"><div className="progress-summary-top"><div><p className="eyebrow">Progress</p><div className="progress-value">{displayProgress(total)} <small>of {resolution.target} {resolution.unit}</small></div></div><span className="progress-percent">{done ? 'Complete' : `${Math.round(progressPercent(total, resolution.target))}%`}</span></div><ProgressBar percent={progressPercent(total, resolution.target)} label={`${resolution.title} progress`} /></div>
    {planning.error && <ErrorMessage>{planning.error}</ErrorMessage>}
    {planning.plans?.get(id) && <DependencyPlan resolution={planning.resolutions.find(r => r.id === id) ?? resolution} plan={planning.plans.get(id)!} resolutions={planning.resolutions} />}
    <Milestones key={resolution.id} resolution={resolution} onChange={setResolution} />
    <section className="content-section"><h2 className="section-title">Log progress</h2><form onSubmit={submit} className="progress-form"><label className="field"><span>Amount</span><input aria-label="Amount" required type="number" min="0.01" step="any" value={value} onChange={e => setValue(e.target.value)} /></label><label className="field"><span>Date</span><input aria-label="Entry date" required type="date" max={today} value={date} onChange={e => setDate(e.target.value)} /></label><label className="field"><span>Note</span><input aria-label="Note" value={note} onChange={e => setNote(e.target.value)} /></label><button className="button-primary">{editing ? 'Save entry' : 'Add entry'}</button></form>
    {editing && <button className="mt-2 text-sm underline" onClick={() => { setEditing(undefined); setValue(''); setNote('') }}>Cancel editing</button>}{error && <ErrorMessage>{error}</ErrorMessage>}
    </section><section className="content-section"><h2 className="section-title">Entry history <span className="panel-kicker">{entries.length}</span></h2>{entries.length === 0 ? <p className="empty-state">No progress yet. Add your first entry above.</p> : <ul>{entries.map(entry => <li key={entry.id} className="entry-row"><time dateTime={entry.date} className="entry-date">{format(parseISO(entry.date), 'MMM d, yyyy')}</time><span className="entry-amount">{entry.value} {resolution.unit}</span><span className="entry-note">{entry.note || '—'}</span><div className="entry-actions"><button className="text-action" onClick={() => edit(entry)}>Edit</button><button className="text-action danger" onClick={() => void remove(entry)}>Delete</button></div></li>)}</ul>}</section>
    <div className="danger-zone"><button className="text-action danger" onClick={() => void removeResolution()}>Delete resolution</button></div>
  </section>
}
