import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from './database'
import { applyBackupMergePlan, exportBackupPayload, previewBackupImport } from './backupRepository'
const settings = { capacity: [0, 90, 90, 90, 90, 90, 0], habitMinutes: { h: 30 }, resolutionMinutes: { r: 60 } }
afterEach(async () => { await db.delete(); await db.open() })
describe('planner storage and backups', () => {
  it('preserves settings across a database reopen and restores them from a backup', async () => {
    await db.plannerSettings.put({ id: 'weekly', ...settings })
    db.close(); await db.open()
    const backup = await exportBackupPayload()
    expect(backup.plannerSettings).toMatchObject(settings)
    await db.plannerSettings.clear()
    const preview = await previewBackupImport(JSON.stringify(backup))
    expect(preview.plan).not.toBeNull()
    await applyBackupMergePlan(preview.plan!)
    expect(await db.plannerSettings.get('weekly')).toMatchObject(settings)
  })
  it('keeps local planner settings when importing a legacy backup and rejects invalid settings', async () => {
    await db.plannerSettings.put({ id: 'weekly', ...settings })
    const backup = await exportBackupPayload()
    delete backup.plannerSettings
    const preview = await previewBackupImport(JSON.stringify(backup))
    await applyBackupMergePlan(preview.plan!)
    expect(await db.plannerSettings.get('weekly')).toMatchObject(settings)
    const invalid = await previewBackupImport(JSON.stringify({ ...backup, plannerSettings: { ...settings, capacity: [-1] } }))
    expect(invalid.plan).toBeNull()
  })
})
