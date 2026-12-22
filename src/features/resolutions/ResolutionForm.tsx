import { readDependencyFields } from '../../domain/dependencies'
import { readMilestones } from '../../domain/milestones'
import { useState, type FormEvent } from 'react'
import { localDateString } from '../../domain/dates'
import { validateResolution } from '../../domain/progress'
import type { Resolution, ResolutionDraft } from '../../domain/types'
import { ErrorMessage } from '../../components/ErrorMessage'

export function ResolutionForm({ initial, resolutions, onSave, onCancel }: { initial?: Resolution; resolutions: Resolution[]; onSave: (draft: ResolutionDraft) => Promise<void>; onCancel: () => void }) {
  const [title, setTitle] = useState(initial?.title ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [category, setCategory] = useState(initial?.category ?? '')
  const [target, setTarget] = useState(String(initial?.target ?? ''))
  const [unit, setUnit] = useState(initial?.unit ?? '')
  const [startDate, setStartDate] = useState(initial?.startDate ?? localDateString())
  const [deadline, setDeadline] = useState(initial?.deadline ?? `${new Date().getFullYear()}-12-31`)
  const [prerequisiteIds, setPrerequisiteIds] = useState(initial?.prerequisiteIds ?? [])
  const [remainingDays, setRemainingDays] = useState(initial?.remainingDays?.toString() ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    const draft: ResolutionDraft = { title, description, category, target: Number(target), unit, startDate, deadline, prerequisiteIds, remainingDays: remainingDays === '' ? null : Number(remainingDays) }
    const validation = validateResolution(draft)
    if (validation) { setError(validation); return }
    try {
      readMilestones(draft, draft, initial)
      readDependencyFields(draft)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Check your milestone dates.')
      return
    }
    setSaving(true); setError('')
    try { await onSave(draft) } catch (err) { setError(err instanceof Error ? err.message : 'Could not save this resolution. Your form data is still here; try again.') } finally { setSaving(false) }
  }
  return <form onSubmit={submit} className="max-w-xl space-y-4">
    <Field label="Title" required><input autoFocus required value={title} onChange={e => setTitle(e.target.value)} /></Field>
    <Field label="Description"><textarea rows={3} value={description} onChange={e => setDescription(e.target.value)} /></Field>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Category"><input value={category} onChange={e => setCategory(e.target.value)} placeholder="Health, learning…" /></Field><Field label="Unit"><input value={unit} onChange={e => setUnit(e.target.value)} placeholder="books, km, hours…" /></Field></div>
    <Field label="Target" required><input required type="number" min="0.01" step="any" value={target} onChange={e => setTarget(e.target.value)} /></Field>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="Start date" required><input required type="date" value={startDate} onChange={e => setStartDate(e.target.value)} /></Field><Field label="Deadline" required><input required type="date" value={deadline} onChange={e => setDeadline(e.target.value)} /></Field></div>
    <fieldset className="dependency-editor">
      <legend className="field-label">Dependency planning (optional)</legend>
      <Field label="Remaining duration (days)"><input type="number" min="1" step="1" value={remainingDays} onChange={e => setRemainingDays(e.target.value)} placeholder="e.g. 7" /></Field>
      <p className="text-muted text-xs">Estimated calendar days of work remaining. Leave blank if unknown.</p>
      <p className="field-label mt-3">Prerequisites</p>
      <p className="text-muted text-xs">Choose goals that must be completed first.</p>
      <div className="dependency-options">{resolutions.filter(r => r.id !== initial?.id).sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id)).map(r => <label className="dependency-option" key={r.id}>
        <input type="checkbox" checked={prerequisiteIds.includes(r.id)} onChange={e => setPrerequisiteIds(previous => e.target.checked ? [...previous, r.id] : previous.filter(id => id !== r.id))} />
        <span>{r.title}{r.archived && ' (archived)'}</span>
      </label>)}</div>
      {!resolutions.some(r => r.id !== initial?.id) && <p className="text-muted text-xs">Create another resolution to add a prerequisite.</p>}
    </fieldset>
    {error && <ErrorMessage>{error}</ErrorMessage>}
    <div className="flex gap-3 pt-2"><button className="button-primary" disabled={saving}>{saving ? 'Saving…' : 'Save resolution'}</button><button type="button" className="button-secondary" onClick={onCancel}>Cancel</button></div>
  </form>
}
function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) { return <label className="field"><span>{label}{required && <span aria-hidden="true"> *</span>}</span>{children}</label> }
