import { useEffect, useState, type ChangeEvent } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import { Glop } from '../../components/Glop'
import {
  applyBackupMergePlan,
  exportBackupPayload,
  previewBackupImport,
  StaleMergePlanError,
} from '../../data/backupRepository'
import { REMINDER_SETTINGS_EVENT } from '../../data/reminders'
import type { BackupValidationIssue } from '../../domain/backup'
import { localDateString } from '../../domain/dates'
import { describeRecurrence, normalizeScheduleHistory } from '../../domain/recurrence'
import {
  defaultDecisionsForPlan,
  type BackupRecordUnion,
  type ConflictResolutionDecision,
  type ConflictStrategy,
  type MergePlan,
} from '../../domain/merge'
import type { CheckIn, Habit, ProgressEntry, Resolution, ResolutionReview } from '../../domain/types'

function summarizeRecord(entityType: string, record: BackupRecordUnion): string {
  if (entityType === 'resolution') {
    const r = record as Resolution
    const summary = `${r.title} (${r.target} ${r.unit || 'units'}, ${r.archived ? 'archived' : 'active'}) · Prerequisites: ${r.prerequisiteIds?.join(', ') || 'none'} · Remaining days: ${r.remainingDays ?? 'unknown'}`
    if (!r.milestones?.length) return summary
    const steps = r.milestones.map(m =>
      `${m.completed ? '✓' : '○'} ${m.title} (weight ${m.weight}${m.targetDate ? ', ' + m.targetDate : ''})`,
    )
    return `${summary} — ${r.milestoneRollup ? 'Weighted' : 'Manual'} progress · ${steps.join(' → ')}`
  }
  if (entityType === 'habit') {
    const h = record as Habit
    const breaks = h.breaks?.map(b => b.start + ' to ' + b.end).join(', ')
    return `${h.title} (${h.archived ? 'archived' : 'active'}) — ${normalizeScheduleHistory(h.scheduleHistory).map(v => v.effectiveFrom + ': ' + describeRecurrence(v.recurrence)).join('; ')}` + (breaks ? ' · Breaks: ' + breaks : '')
  }
  if (entityType === 'entry') {
    const e = record as ProgressEntry
    return `${e.value} on ${e.date}${e.note ? ` — ${e.note}` : ''}`
  }
  if (entityType === 'checkIn') {
    const c = record as CheckIn
    return `ID ${c.id.slice(0, 8)} on ${c.date}`
  }
  const v = record as ResolutionReview
  return `${v.rating}/5 on ${v.date}${v.reflection ? ` — ${v.reflection}` : ''}`
}

export function SettingsPage() {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [fatalIssues, setFatalIssues] = useState<BackupValidationIssue[]>([])
  const [reminder, setReminder] = useState(localStorage.getItem('resolve-reminder-enabled') !== 'false')
  const [interval, setIntervalValue] = useState(localStorage.getItem('resolve-reminder-days') ?? '7')
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  )

  const [rawBackupText, setRawBackupText] = useState<string | null>(null)
  const [strategy, setStrategy] = useState<ConflictStrategy>('keep-newest')
  const [plan, setPlan] = useState<MergePlan | null>(null)
  const [decisions, setDecisions] = useState<Record<string, ConflictResolutionDecision>>({})
  const [applying, setApplying] = useState(false)

  useEffect(() => {
    localStorage.setItem('resolve-reminder-enabled', String(reminder))
    localStorage.setItem('resolve-reminder-days', interval)
    window.dispatchEvent(new Event(REMINDER_SETTINGS_EVENT))
  }, [reminder, interval])

  async function exportData() {
    setError('')
    const data = await exportBackupPayload()
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `resolve-backup-${localDateString()}.json`
    a.click()
    URL.revokeObjectURL(url)
    setMessage('Your backup has been downloaded.')
  }

  async function generatePreview(text: string, selectedStrategy: ConflictStrategy) {
    setError('')
    setMessage('')
    setFatalIssues([])
    const preview = await previewBackupImport(text, selectedStrategy)
    if (!preview.validation.valid || !preview.plan) {
      setPlan(null)
      setRawBackupText(null)
      setFatalIssues(preview.validation.fatalErrors)
      setError(preview.validation.fatalErrors[0]?.message ?? 'This is not a valid Resolve backup.')
      return
    }
    setRawBackupText(text)
    setPlan(preview.plan)
    setDecisions(defaultDecisionsForPlan(preview.plan))
  }

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      await generatePreview(text, strategy)
    } catch {
      setError('Could not read the selected backup file.')
    }
  }

  async function handleStrategyChange(nextStrategy: ConflictStrategy) {
    setStrategy(nextStrategy)
    if (rawBackupText) {
      await generatePreview(rawBackupText, nextStrategy)
    }
  }

  async function confirmImport() {
    if (!plan) return
    setApplying(true)
    setError('')
    try {
      const result = await applyBackupMergePlan(plan, decisions)
      setPlan(null)
      setRawBackupText(null)
      setDecisions({})
      setMessage(
        `Recovery applied: ${result.totalApplied} record(s) saved (${result.skippedCount} unchanged or skipped).`,
      )
    } catch (err) {
      if (err instanceof StaleMergePlanError) {
        setError(err.message)
      } else {
        setError(err instanceof Error ? err.message : 'Could not apply backup recovery.')
      }
    } finally {
      setApplying(false)
    }
  }

  function cancelImport() {
    setPlan(null)
    setRawBackupText(null)
    setDecisions({})
    setFatalIssues([])
    setError('')
    setMessage('Import canceled. No local records were changed.')
  }

  async function askPermission() {
    if (typeof Notification === 'undefined') {
      setPermission('unsupported')
      return
    }
    const p = await Notification.requestPermission()
    setPermission(p)
    if (p === 'granted') {
      new Notification('Glop is here!', {
        body: 'Gentle reminders are ready on this device.',
        icon: `${import.meta.env.BASE_URL}mascot/glop-pixel.png`,
      })
    }
  }

  return (
    <section>
      <div className="page-heading-row">
        <div>
          <p className="eyebrow">Your device, your choices</p>
          <h1 className="page-title">Settings & privacy</h1>
          <p className="text-muted">Manage reminders and keep a portable copy of your progress.</p>
        </div>
        <Glop mood="gentle" size="large" />
      </div>

      <section className="surface-panel mt-6 p-5">
        <h2 className="section-title">Glop reminders</h2>
        <label className="settings-toggle">
          <input type="checkbox" checked={reminder} onChange={e => setReminder(e.target.checked)} />
          Enable gentle check-in reminders
        </label>
        <label className="field mt-4">
          <span>Remind me after this many days without a check-in</span>
          <select value={interval} onChange={e => setIntervalValue(e.target.value)}>
            <option value="3">3 days</option>
            <option value="7">7 days</option>
            <option value="14">14 days</option>
            <option value="30">30 days</option>
          </select>
        </label>
        <p className="text-muted mt-2">
          Browser notifications are checked when Resolve is open. They cannot reliably appear while the browser or app is
          closed in this local-only version.
        </p>
        <button
          className="button-secondary mt-3"
          onClick={() => void askPermission()}
          disabled={permission === 'granted' || permission === 'denied' || permission === 'unsupported'}
        >
          {permission === 'granted'
            ? 'Notifications enabled'
            : permission === 'denied'
              ? 'Blocked in browser'
              : permission === 'unsupported'
                ? 'Not supported'
                : 'Allow browser notifications'}
        </button>
      </section>

      <section className="surface-panel mt-4 p-5">
        <h2 className="section-title">Back up your data</h2>
        <p className="text-muted">
          Export your resolutions, progress, habits, check-ins, and reflections to a JSON file. Importing validates records
          and shows a recovery preview before modifying local storage.
        </p>
        <div className="flex flex-wrap gap-3 mt-4">
          <button className="button-primary" type="button" onClick={() => void exportData()}>
            Download backup
          </button>
          <label className="button-secondary cursor-pointer">
            Import backup
            <input type="file" accept="application/json,.json" className="sr-only" onChange={e => void handleFileSelect(e)} />
          </label>
        </div>

        {error && (
          <div className="mt-3">
            <ErrorMessage>{error}</ErrorMessage>
            {fatalIssues.length > 1 && (
              <ul className="settings-list mt-2">
                {fatalIssues.map((issue, idx) => (
                  <li key={`${issue.code}-${idx}`}>{issue.message}</li>
                ))}
              </ul>
            )}
            {rawBackupText && plan && (
              <button
                type="button"
                className="button-secondary mt-2"
                onClick={() => void generatePreview(rawBackupText, strategy)}
              >
                Refresh preview
              </button>
            )}
          </div>
        )}

        {message && (
          <p className="saved-note mt-3" role="status">
            {message}
          </p>
        )}

        {plan && (
          <div className="recovery-preview mt-5" role="region" aria-label="Backup recovery preview">
            <div className="recovery-preview-header">
              <div>
                <h3 className="section-title mb-1">Recovery preview</h3>
                <p className="text-muted">Review what will change before writing to IndexedDB.</p>
              </div>
              <label className="field recovery-strategy-field">
                <span>Conflict default</span>
                <select
                  aria-label="Conflict default strategy"
                  value={strategy}
                  onChange={e => void handleStrategyChange(e.target.value as ConflictStrategy)}
                >
                  <option value="keep-newest">Keep newest</option>
                  <option value="keep-local">Keep local</option>
                  <option value="use-imported">Use imported</option>
                </select>
              </label>
            </div>

            <div className="recovery-summary-grid">
              <div className="recovery-stat">
                <span>New</span>
                <strong>{plan.summary.newCount}</strong>
              </div>
              <div className="recovery-stat">
                <span>Dependent</span>
                <strong>{plan.summary.dependentCount}</strong>
              </div>
              <div className="recovery-stat">
                <span>Unchanged</span>
                <strong>{plan.summary.identicalCount}</strong>
              </div>
              <div className="recovery-stat">
                <span>Conflicting</span>
                <strong>{plan.summary.conflictingCount}</strong>
              </div>
              <div className="recovery-stat">
                <span>Invalid / skipped</span>
                <strong>{plan.summary.invalidCount}</strong>
              </div>
            </div>

            {plan.invalidIssues.length > 0 && (
              <div className="recovery-issues mt-4">
                <p className="field-label">Skipped invalid records ({plan.invalidIssues.length})</p>
                <ul className="settings-list mt-1">
                  {plan.invalidIssues.map((issue, index) => (
                    <li key={`${issue.code}-${issue.recordId ?? index}`}>{issue.message}</li>
                  ))}
                </ul>
              </div>
            )}

            {plan.conflicts.length > 0 && (
              <div className="recovery-conflicts mt-4">
                <p className="field-label mb-2">Conflicts to resolve ({plan.conflicts.length})</p>
                <div className="pace-list">
                  {plan.conflicts.map(conflict => {
                    const selected = decisions[conflict.key] ?? conflict.recommendedDecision
                    return (
                      <article key={conflict.key} className="conflict-card">
                        <div className="pace-card-top">
                          <div>
                            <strong className="consistency-name">{conflict.label}</strong>
                            <p className="pace-subtext">{conflict.decisionNote}</p>
                          </div>
                          <span className="category-pill">{conflict.reason}</span>
                        </div>
                        <div className="conflict-compare">
                          <div>
                            <span className="panel-kicker">Local</span>
                            <p>{summarizeRecord(conflict.entityType, conflict.localRecord)}</p>
                          </div>
                          <div>
                            <span className="panel-kicker">Imported</span>
                            <p>{summarizeRecord(conflict.entityType, conflict.importedRecord)}</p>
                          </div>
                        </div>
                        <div className="conflict-actions" role="group" aria-label={`Resolve ${conflict.label}`}>
                          <button
                            type="button"
                            className={selected === 'keep-local' ? 'rating-option selected conflict-btn' : 'rating-option conflict-btn'}
                            aria-pressed={selected === 'keep-local'}
                            onClick={() => setDecisions(prev => ({ ...prev, [conflict.key]: 'keep-local' }))}
                          >
                            Keep local
                          </button>
                          <button
                            type="button"
                            className={selected === 'use-imported' ? 'rating-option selected conflict-btn' : 'rating-option conflict-btn'}
                            aria-pressed={selected === 'use-imported'}
                            onClick={() => setDecisions(prev => ({ ...prev, [conflict.key]: 'use-imported' }))}
                          >
                            Use imported
                          </button>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-3 mt-4">
              <button type="button" className="button-primary" disabled={applying} onClick={() => void confirmImport()}>
                {applying ? 'Applying recovery…' : 'Confirm recovery'}
              </button>
              <button type="button" className="button-secondary" disabled={applying} onClick={cancelImport}>
                Cancel import
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="surface-panel mt-4 p-5">
        <h2 className="section-title">Privacy</h2>
        <ul className="settings-list">
          <li>Your data is stored locally in this browser using IndexedDB.</li>
          <li>There are no user accounts, analytics trackers or cloud sync in this edition.</li>
          <li>Clearing browser site data can permanently remove your records; export a backup first.</li>
          <li>Do not store sensitive medical or personal information in reflections.</li>
        </ul>
      </section>
    </section>
  )
}
