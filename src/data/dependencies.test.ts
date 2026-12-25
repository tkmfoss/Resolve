import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from './database'
import { repository } from './repository'
import { exportBackupPayload, previewBackupImport, applyBackupMergePlan, loadLocalSnapshot } from './backupRepository'
import type { ResolutionDraft } from '../domain/types'

const draft = (title: string, extra: Partial<ResolutionDraft> = {}): ResolutionDraft => ({
  title, description: '', category: '', target: 1, unit: '', startDate: '2026-01-01',
  deadline: '2026-12-31', ...extra,
})
afterEach(async () => { await db.delete(); await db.open() })

describe('dependency persistence and recovery', () => {
  it('serializes concurrent edits so only one edge of a cycle is persisted', async () => {
    const a = await repository.saveResolution(draft('A'))
    const b = await repository.saveResolution(draft('B'))
    const results = await Promise.allSettled([
      repository.saveResolution(draft('A', { prerequisiteIds: [b] }), a),
      repository.saveResolution(draft('B', { prerequisiteIds: [a] }), b),
    ])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter(r => r.status === 'rejected')).toHaveLength(1)
    const current = await repository.resolutions()
    expect(current.flatMap(r => r.prerequisiteIds ?? [])).toHaveLength(1)
  })
  it('rejects stale dependency edits and protects referenced records and their progress from deletion', async () => {
    const a = await repository.saveResolution(draft('A'))
    const b = await repository.saveResolution(draft('B'))
    const previous = (await db.resolutions.get(b))!
    await repository.saveResolution(draft('B', { prerequisiteIds: [a] }), b)
    await expect(repository.saveResolution(draft('B', { prerequisiteIds: [] }), b, previous)).rejects.toThrow(/another tab/)
    await repository.saveEntry({ resolutionId: a, value: 1, date: '2026-01-01', note: '' })
    const before = await loadLocalSnapshot()
    await expect(repository.deleteResolution(a)).rejects.toThrow(/prerequisite/)
    expect(await loadLocalSnapshot()).toEqual(before)
    await repository.saveResolution(draft('B', { prerequisiteIds: [] }), b)
    await repository.deleteResolution(a)
    expect(await db.resolutions.get(a)).toBeUndefined()
  })
  it('rejects restoration when a prerequisite has been deleted without changing recovery data', async () => {
    const prerequisite = await repository.saveResolution(draft('Prerequisite'))
    const dependent = await repository.saveResolution(draft('Dependent', { prerequisiteIds: [prerequisite] }))
    await repository.deleteResolution(dependent)
    await repository.deleteResolution(prerequisite)
    const before = await loadLocalSnapshot()
    await expect(repository.restoreResolution(dependent)).rejects.toThrow(/no longer exists/)
    expect(await loadLocalSnapshot()).toEqual(before)
    await repository.restoreResolution(prerequisite)
    await repository.restoreResolution(dependent)
    expect(await db.resolutions.get(dependent)).toMatchObject({ prerequisiteIds: [prerequisite] })
  })
  it('rejects restoration that would create a cycle without writing anything', async () => {
    const a = await repository.saveResolution(draft('A'))
    const b = await repository.saveResolution(draft('B', { prerequisiteIds: [a] }))
    await repository.deleteResolution(b)
    await repository.saveResolution(draft('A'), a)
    const deleted = (await db.deletedResolutions.get(b))!
    await db.resolutions.update(a, { prerequisiteIds: [b] })
    const before = await loadLocalSnapshot()
    await expect(repository.restoreResolution(b)).rejects.toThrow(/cycle/)
    expect(await loadLocalSnapshot()).toEqual(before)
    expect(await db.deletedResolutions.get(b)).toEqual(deleted)
  })
  it('preserves legacy fields, detects explicit changes and restores a graph idempotently', async () => {
    const a = await repository.saveResolution(draft('A', { remainingDays: 2 }))
    const b = await repository.saveResolution(draft('B', { prerequisiteIds: [a], remainingDays: 3 }))
    const backup = await exportBackupPayload()
    const legacy = { ...backup, resolutions: backup.resolutions.map(r => {
      const copy = { ...r }; delete copy.prerequisiteIds; delete copy.remainingDays; return copy
    }) }
    const legacyPlan = (await previewBackupImport(JSON.stringify(legacy))).plan!
    expect(legacyPlan.conflicts).toHaveLength(0)
    await applyBackupMergePlan(legacyPlan)
    expect(await db.resolutions.get(b)).toMatchObject({ prerequisiteIds: [a], remainingDays: 3 })
    const cleared = { ...backup, resolutions: backup.resolutions.map(r => r.id === b ? { ...r, prerequisiteIds: [], remainingDays: null } : r) }
    const clearPlan = (await previewBackupImport(JSON.stringify(cleared), 'use-imported')).plan!
    expect(clearPlan.conflicts).toHaveLength(1)
    await applyBackupMergePlan(clearPlan)
    expect(await db.resolutions.get(b)).toMatchObject({ prerequisiteIds: [], remainingDays: null })
    await db.resolutions.clear()
    await applyBackupMergePlan((await previewBackupImport(JSON.stringify(backup))).plan!)
    expect(await db.resolutions.get(b)).toMatchObject({ prerequisiteIds: [a], remainingDays: 3 })
    expect((await applyBackupMergePlan((await previewBackupImport(JSON.stringify(backup))).plan!)).totalApplied).toBe(0)
  })
  it('rejects cycles formed only by the selected conflict decisions without writing unrelated records', async () => {
    const a = await repository.saveResolution(draft('A'))
    const b = await repository.saveResolution(draft('B', { prerequisiteIds: [a] }))
    const before = await loadLocalSnapshot()
    const backup = await exportBackupPayload()
    const imported = { ...backup, resolutions: backup.resolutions.map(r =>
      r.id === a ? { ...r, prerequisiteIds: [b] } : { ...r, prerequisiteIds: [] }),
      reviews: [{ id: 'review', date: '2026-01-01', rating: 4, reflection: '', nextStep: '', createdAt: '', updatedAt: '' }] }
    const plan = (await previewBackupImport(JSON.stringify(imported))).plan!
    expect(plan.conflicts).toHaveLength(2)
    await expect(applyBackupMergePlan(plan, { ['resolution:' + a]: 'use-imported', ['resolution:' + b]: 'keep-local' })).rejects.toThrow(/cycle/)
    expect(await loadLocalSnapshot()).toEqual(before)
    await applyBackupMergePlan(plan, { ['resolution:' + a]: 'use-imported', ['resolution:' + b]: 'use-imported' })
    expect(await db.resolutions.get(a)).toMatchObject({ prerequisiteIds: [b] })
  })
  it('rejects malformed fields during preview and dangling selected graphs before restore', async () => {
    const id = await repository.saveResolution(draft('A'))
    const backup = await exportBackupPayload()
    const malformed = { ...backup, resolutions: [{ ...backup.resolutions[0], remainingDays: -5 }] }
    expect((await previewBackupImport(JSON.stringify(malformed))).plan).toBeNull()
    const dangling = { ...backup, resolutions: [{ ...backup.resolutions[0], prerequisiteIds: ['missing'] }] }
    const plan = (await previewBackupImport(JSON.stringify(dangling), 'use-imported')).plan!
    await expect(applyBackupMergePlan(plan)).rejects.toThrow(/no longer exists/)
    expect(await db.resolutions.get(id)).toEqual(backup.resolutions[0])
  })
})
