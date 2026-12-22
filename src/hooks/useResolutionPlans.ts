import { liveQuery } from 'dexie'
import { useEffect, useMemo, useState } from 'react'
import { db } from '../data/database'
import { planResolutions } from '../domain/dependencies'
import type { ProgressEntry, Resolution } from '../domain/types'

type Snapshot = { resolutions: Resolution[]; entries: ProgressEntry[] }

/** Observe both stores together, including writes by other tabs. */
export function useResolutionPlans(today: string) {
  const [snapshot, setSnapshot] = useState<Snapshot>({ resolutions: [], entries: [] })
  const [error, setError] = useState('')
  useEffect(() => {
    const subscription = liveQuery(() => db.transaction('r', db.resolutions, db.entries, async () => ({
      resolutions: await db.resolutions.toArray(), entries: await db.entries.toArray(),
    }))).subscribe({
      next: value => { setSnapshot(value); setError('') },
      error: () => setError('Could not load resolution plans from local storage.'),
    })
    return () => subscription.unsubscribe()
  }, [])
  return useMemo(() => {
    try {
      return { ...snapshot, plans: planResolutions(snapshot.resolutions, snapshot.entries, today), error }
    } catch (err) {
      return { ...snapshot, plans: undefined, error: err instanceof Error ? err.message : 'Invalid resolution plan.' }
    }
  }, [snapshot, today, error])
}
