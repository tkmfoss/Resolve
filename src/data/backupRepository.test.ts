import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { db } from './database'
import { repository } from './repository'
import { applyBackupMergePlan, exportBackupPayload, previewBackupImport, StaleMergePlanError } from './backupRepository'
import { BACKUP_FORMAT } from '../domain/backup'

afterEach(async () => {
  vi.restoreAllMocks()
  await db.delete()
  await db.open()
})

describe('transactional backup repository', () => {
  it('restores related records and makes repeated imports idempotent', async () => {
    const payload = {
      format: BACKUP_FORMAT,
      version: 1,
      resolutions: [
        {
          id: 'res-1',
          title: 'Run 100 km',
          description: '',
          category: 'Fitness',
          target: 100,
          unit: 'km',
          startDate: '2026-01-01',
          deadline: '2026-12-31',
          archived: false,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      entries: [
        {
          id: 'ent-1',
          resolutionId: 'res-1',
          value: 15,
          date: '2026-02-01',
          note: 'First run',
          createdAt: '2026-02-01T08:00:00.000Z',
          updatedAt: '2026-02-01T08:00:00.000Z',
        },
      ],
      habits: [
        {
          id: 'hab-1',
          title: 'Stretch',
          description: '',
          resolutionId: 'res-1',
          archived: false,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      checkIns: [
        { id: 'ci-1', habitId: 'hab-1', date: '2026-02-01', createdAt: '2026-02-01T09:00:00.000Z' },
      ],
      reviews: [
        {
          id: 'rev-1',
          date: '2026-02-01',
          rating: 5,
          reflection: 'Strong start',
          nextStep: 'Keep stretching',
          createdAt: '2026-02-01T20:00:00.000Z',
          updatedAt: '2026-02-01T20:00:00.000Z',
        },
      ],
    }

    const firstPreview = await previewBackupImport(JSON.stringify(payload))
    expect(firstPreview.validation.valid).toBe(true)
    expect(firstPreview.plan?.summary.newCount).toBe(2)
    expect(firstPreview.plan?.summary.dependentCount).toBe(3)

    const firstApply = await applyBackupMergePlan(firstPreview.plan!)
    expect(firstApply.totalApplied).toBe(5)

    const secondPreview = await previewBackupImport(JSON.stringify(payload))
    expect(secondPreview.plan?.summary.identicalCount).toBe(5)
    expect(secondPreview.plan?.summary.newCount).toBe(0)

    const secondApply = await applyBackupMergePlan(secondPreview.plan!)
    expect(secondApply.totalApplied).toBe(0)

    const exported = await exportBackupPayload()
    expect(exported.resolutions).toHaveLength(1)
    expect(exported.entries).toHaveLength(1)
    expect(exported.habits).toHaveLength(1)
    expect(exported.checkIns).toHaveLength(1)
    expect(exported.reviews).toHaveLength(1)
  })

  it('replaces compound-key check-in conflicts cleanly without constraint errors', async () => {
    const habitId = await repository.saveHabit({ title: 'Journal', description: '' })
    await repository.setCheckIn(habitId, '2026-12-01', true)
    const [existingCheckIn] = await repository.checkIns()

    const payload = {
      format: BACKUP_FORMAT,
      version: 1,
      resolutions: [],
      entries: [],
      habits: [],
      checkIns: [
        {
          id: 'imported-checkin-id',
          habitId,
          date: '2026-12-01',
          createdAt: '2026-12-05T12:00:00.000Z',
        },
      ],
      reviews: [],
    }

    const preview = await previewBackupImport(JSON.stringify(payload), 'use-imported')
    expect(preview.plan?.conflicts).toHaveLength(1)
    expect(preview.plan?.conflicts[0]?.reason).toBe('compound-key')

    const result = await applyBackupMergePlan(preview.plan!)
    expect(result.totalApplied).toBe(1)

    const finalCheckIns = await repository.checkIns()
    expect(finalCheckIns).toHaveLength(1)
    expect(finalCheckIns[0]?.id).toBe('imported-checkin-id')
    expect(finalCheckIns[0]?.id).not.toBe(existingCheckIn.id)
  })

  it('rejects stale merge plans if local database changes after preview generation', async () => {
    const payload = {
      format: BACKUP_FORMAT,
      version: 1,
      resolutions: [
        {
          id: 'res-new',
          title: 'New goal',
          description: '',
          category: '',
          target: 5,
          unit: 'items',
          startDate: '2026-01-01',
          deadline: '2026-12-31',
          archived: false,
          createdAt: '',
          updatedAt: '',
        },
      ],
      entries: [],
      habits: [],
      checkIns: [],
      reviews: [],
    }

    const preview = await previewBackupImport(JSON.stringify(payload))
    await repository.saveResolution({
      title: 'Concurrent local edit',
      description: '',
      category: '',
      target: 1,
      unit: 'x',
      startDate: '2026-01-01',
      deadline: '2026-12-31',
    })

    await expect(applyBackupMergePlan(preview.plan!)).rejects.toThrow(StaleMergePlanError)
    expect(await db.resolutions.get('res-new')).toBeUndefined()
  })

  it('rolls back all writes if a transaction write fails mid-apply', async () => {
    await repository.saveResolution({
      title: 'Existing local goal',
      description: '',
      category: '',
      target: 10,
      unit: 'days',
      startDate: '2026-01-01',
      deadline: '2026-12-31',
    })

    const payload = {
      format: BACKUP_FORMAT,
      version: 1,
      resolutions: [
        {
          id: 'res-rollback',
          title: 'Should roll back',
          description: '',
          category: '',
          target: 10,
          unit: 'days',
          startDate: '2026-01-01',
          deadline: '2026-12-31',
          archived: false,
          createdAt: '',
          updatedAt: '',
        },
      ],
      entries: [
        {
          id: 'ent-rollback',
          resolutionId: 'res-rollback',
          value: 4,
          date: '2026-02-01',
          note: '',
          createdAt: '',
          updatedAt: '',
        },
      ],
      habits: [],
      checkIns: [],
      reviews: [],
    }

    const preview = await previewBackupImport(JSON.stringify(payload))
    vi.spyOn(db.entries, 'bulkPut').mockRejectedValueOnce(new Error('Simulated IndexedDB write failure'))

    await expect(applyBackupMergePlan(preview.plan!)).rejects.toThrow('Simulated IndexedDB write failure')
    expect(await db.resolutions.get('res-rollback')).toBeUndefined()
    expect(await repository.resolutions()).toHaveLength(1)
  })
})

describe('milestones in version 1 backups', () => {
  const draft = {
    title: 'Ship a project', target: 100, unit: 'points', description: '', category: '',
    startDate: '2026-01-01', deadline: '2026-12-31',
  }
  const steps = [
    { id: 'a', title: 'Plan', completed: true, weight: 1 },
    { id: 'b', title: 'Ship', completed: false, weight: 2, targetDate: '2026-12-31' },
  ]
  const create = () => repository.saveResolution({ ...draft, milestones: steps, milestoneRollup: true })

  it('round-trips the ordered list and treats a repeated import as identical', async () => {
    const id = await create()
    const backup = await exportBackupPayload()
    expect(backup.version).toBe(1)
    await repository.deleteResolution(id)
    const text = JSON.stringify(backup)
    await applyBackupMergePlan((await previewBackupImport(text)).plan!)
    expect(await db.resolutions.get(id)).toMatchObject({ milestones: steps, milestoneRollup: true })
    expect((await previewBackupImport(text)).plan?.summary.identicalCount).toBe(1)
  })

  it('preserves checkpoints through ordinary edits and legacy imports, but honors an explicit clear', async () => {
    const id = await create()
    await repository.saveResolution({ ...draft, title: 'Edited' }, id)
    const legacy = { ...draft, id, archived: false }
    const backup = await exportBackupPayload()
    expect(backup.resolutions[0].milestones).toEqual(steps)
    const raw = JSON.stringify({ ...backup, resolutions: [legacy] })
    await applyBackupMergePlan((await previewBackupImport(raw, 'use-imported')).plan!)
    expect(await db.resolutions.get(id)).toMatchObject({ title: draft.title, milestones: steps, milestoneRollup: true })
    const clear = JSON.stringify({ ...backup, resolutions: [{ ...legacy, milestones: [] }] })
    await applyBackupMergePlan((await previewBackupImport(clear, 'use-imported')).plan!)
    expect(await db.resolutions.get(id)).toMatchObject({ milestones: [], milestoneRollup: false })
  })

  it('previews milestone-only conflicts and applies the chosen version', async () => {
    const id = await create()
    const backup = await exportBackupPayload()
    const imported = backup.resolutions[0]
    imported.milestoneRollup = false
    expect((await previewBackupImport(JSON.stringify(backup))).plan?.conflicts).toHaveLength(1)
    imported.milestoneRollup = true
    imported.milestones = [...steps].reverse()
    const text = JSON.stringify(backup)
    const keep = await previewBackupImport(text, 'keep-local')
    expect(keep.plan?.conflicts).toHaveLength(1)
    await applyBackupMergePlan(keep.plan!)
    expect((await db.resolutions.get(id))?.milestones).toEqual(steps)
    await applyBackupMergePlan((await previewBackupImport(text, 'use-imported')).plan!)
    expect((await db.resolutions.get(id))?.milestones).toEqual(imported.milestones)
  })

  it('skips invalid data and rejects changes that would strand a milestone outside the goal dates', async () => {
    const id = await create()
    const backup = await exportBackupPayload()
    backup.resolutions[0].milestones = [steps[0], steps[0]]
    const preview = await previewBackupImport(JSON.stringify(backup), 'use-imported')
    expect(preview.validation.recordIssues[0].code).toBe('invalid-milestones')
    await applyBackupMergePlan(preview.plan!)
    await expect(repository.saveResolution({ ...draft, deadline: '2026-05-01' }, id)).rejects.toThrow(/target date/)
    expect((await db.resolutions.get(id))?.milestones).toEqual(steps)
  })

  it('prevents a stale tab from overwriting a concurrent checkpoint edit', async () => {
    const id = await create()
    const previous = (await db.resolutions.get(id))!
    await repository.saveMilestones(previous, [steps[1]], false)
    await expect(repository.saveMilestones(previous, [steps[0]], true)).rejects.toThrow(/another tab/)
    expect((await db.resolutions.get(id))?.milestones).toEqual([steps[1]])
  })

  it('invalidates an existing preview when a checkpoint changes', async () => {
    const id = await create()
    const original = (await db.resolutions.get(id))!
    const preview = await previewBackupImport(JSON.stringify(await exportBackupPayload()))
    await repository.saveMilestones(original, [steps[0]], true)
    await expect(applyBackupMergePlan(preview.plan!)).rejects.toBeInstanceOf(StaleMergePlanError)
  })
})
