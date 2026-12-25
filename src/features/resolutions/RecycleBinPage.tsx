import { useCallback, useEffect, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { repository } from '../../data/repository'
import type { DeletedResolution } from '../../domain/types'
import { ErrorMessage } from '../../components/ErrorMessage'

export function RecycleBinPage() {
  const [items, setItems] = useState<DeletedResolution[]>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const refresh = useCallback(async () => setItems(await repository.deletedResolutions()), [])
  useEffect(() => { void refresh().catch(() => setError('Could not load the recycle bin.')) }, [refresh])
  async function restore(item: DeletedResolution) {
    setError(''); setMessage('')
    try {
      const result = await repository.restoreResolution(item.id)
      await refresh()
      setMessage(`Restored “${item.resolution.title}” and ${item.entries.length} progress entries.${result.skippedHabits ? ` ${result.skippedHabits} linked habit(s) were left unchanged because they have changed since deletion.` : ''}`)
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not restore this resolution.') }
  }
  async function purge(item: DeletedResolution) {
    if (!window.confirm(`Permanently delete “${item.resolution.title}” and its saved recovery data? This cannot be undone.`)) return
    try { await repository.permanentlyDeleteResolution(item.id); await refresh() } catch { setError('Could not permanently delete this item.') }
  }
  return <section><p className="eyebrow">RECOVERY</p><h1 className="page-title">Recycle bin</h1><p className="text-muted">Deleted resolutions stay here until you restore or permanently delete them.</p>{error && <ErrorMessage>{error}</ErrorMessage>}{message && <p role="status" className="success-message">{message}</p>}{items.length === 0 ? <p className="empty-state">The recycle bin is empty.</p> : <ul className="content-section">{items.map(item => <li className="entry-row" key={item.id}><div><strong>{item.resolution.title}</strong><p className="text-sm text-muted">Deleted {format(parseISO(item.deletedAt), 'MMM d, yyyy')} · {item.entries.length} progress entries · {item.linkedHabits.length} linked habits</p></div><div className="entry-actions"><button className="text-action" onClick={() => void restore(item)}>Restore</button><button className="text-action danger" onClick={() => void purge(item)}>Delete forever</button></div></li>)}</ul>}</section>
}
