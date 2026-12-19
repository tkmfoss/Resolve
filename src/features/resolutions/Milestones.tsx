import { useState, type FormEvent } from 'react'
import { format, parseISO } from 'date-fns'
import { ErrorMessage } from '../../components/ErrorMessage'
import { repository } from '../../data/repository'
import { milestoneSummary } from '../../domain/milestones'
import type { Milestone, Resolution } from '../../domain/types'

type Props = {
  resolution: Resolution
  onChange: (updated: Resolution) => void
}

export function Milestones({ resolution, onChange }: Props) {
  const [pending, setPending] = useState<{ items: Milestone[]; weighted: boolean }>()
  const items = pending?.items ?? resolution.milestones ?? []
  const weighted = resolution.milestoneRollup ?? false
  const { completed, fraction, totalWeight } = milestoneSummary(items)
  const [editing, setEditing] = useState<Milestone | 'new'>()
  const busy = !!pending
  const [error, setError] = useState('')
  const draft = editing === 'new' ? undefined : editing

  async function save(next: Milestone[], rollup = weighted) {
    setPending({ items: editing ? items : next, weighted: rollup })
    setError('')
    try {
      const updated = await repository.saveMilestones(resolution, next, rollup && next.length > 0)
      onChange(updated)
      setEditing(undefined)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save milestones. Please try again.')
    } finally {
      setPending(undefined)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const date = String(form.get('targetDate'))
    const item: Milestone = {
      id: draft?.id ?? crypto.randomUUID(),
      title: String(form.get('title')).trim(),
      weight: Number(form.get('weight')),
      completed: draft?.completed ?? false,
      ...(date && { targetDate: date }),
    }
    void save(draft ? items.map(m => m.id === item.id ? item : m) : [...items, item])
  }

  function move(index: number, offset: number) {
    const next = [...items]
    const [item] = next.splice(index, 1)
    next.splice(index + offset, 0, item)
    void save(next)
  }

  function remove(item: Milestone) {
    const warning = weighted && items.length === 1 ? ' Progress will return to manual entries.' : ''
    if (window.confirm(`Delete “${item.title}”?${warning}`)) {
      void save(items.filter(m => m.id !== item.id))
    }
  }

  return (
    <section className="content-section milestones" aria-labelledby="milestones-title">
      <div className="flex items-center justify-between gap-3">
        <h2 id="milestones-title" className="section-title">Milestones</h2>
        {!editing && <button className="button-secondary" disabled={busy} onClick={() => setEditing('new')}>Add milestone</button>}
      </div>
      {!items.length && !editing && <p className="text-muted">Break this goal into smaller steps and give each one a weight.</p>}
      {items.length > 0 && (
        <fieldset disabled={busy || !!editing}>
          <p className="milestone-summary" role="status">
            {completed} of {items.length} done · {Math.round(fraction * 100)}% of total weight
          </p>
          <ol>
            {items.map((item, index) => (
              <li key={item.id} className="milestone-row">
                <label>
                  <input type="checkbox" checked={item.completed} aria-label={item.title}
                    onChange={() => void save(items.map(m => m.id === item.id ? { ...m, completed: !m.completed } : m))} />
                  <span>
                    <strong>{item.title}</strong>
                    <small>Weight {item.weight} · {Math.round(item.weight / totalWeight * 100)}%
                      {item.targetDate && <time dateTime={item.targetDate}> · Due {format(parseISO(item.targetDate), 'MMM d, yyyy')}</time>}
                    </small>
                  </span>
                </label>
                <div className="milestone-actions">
                  <button aria-label={`Move ${item.title} up`} disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
                  <button aria-label={`Move ${item.title} down`} disabled={index === items.length - 1} onClick={() => move(index, 1)}>↓</button>
                  <button aria-label={`Edit ${item.title}`} onClick={() => setEditing(item)}>Edit</button>
                  <button aria-label={`Delete ${item.title}`} onClick={() => remove(item)}>Delete</button>
                </div>
              </li>
            ))}
          </ol>
          <label className="milestone-mode">
            <input type="checkbox" checked={pending?.weighted ?? weighted} onChange={() => void save(items, !weighted)} />
            Use milestone weights for progress
          </label>
          {weighted && <p className="milestone-help">Manual entries stay in your history. Turn this off to use their total again.</p>}
        </fieldset>
      )}
      {editing && (
        <form onSubmit={submit}>
          <fieldset disabled={busy} className="milestone-form">
            <label className="field"><span>Milestone title</span>
              <input name="title" autoFocus required defaultValue={draft?.title} />
            </label>
            <label className="field"><span>Weight</span>
              <input name="weight" type="number" step="any" required defaultValue={draft?.weight ?? 1} />
            </label>
            <label className="field"><span>Target date (optional)</span>
              <input name="targetDate" type="date" min={resolution.startDate} max={resolution.deadline} defaultValue={draft?.targetDate} />
            </label>
            <div className="flex gap-2">
              <button className="button-primary">Save milestone</button>
              <button type="button" className="button-secondary" onClick={() => { setEditing(undefined); setError('') }}>Cancel</button>
            </div>
          </fieldset>
          <p className="milestone-help">A step with weight 2 counts twice as much as a step with weight 1.</p>
        </form>
      )}
      {error && <ErrorMessage>{error}</ErrorMessage>}
    </section>
  )
}
