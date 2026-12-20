import 'fake-indexeddb/auto'
import { afterEach, expect, it } from 'vitest'
import { db } from './database'
import { repository } from './repository'
import { applyBackupMergePlan, exportBackupPayload, previewBackupImport } from './backupRepository'
import { addCalendarDays, localDateString } from '../domain/dates'

afterEach(async () => { await db.delete(); await db.open() })
const today = localDateString()
const range = { start: today, end: addCalendarDays(today, 2) }
const draft = { title: 'Run', description: '' }

it('serializes competing check-ins and breaks and retains breaks when editing', async () => {
  const id = await repository.saveHabit(draft)
  await repository.setCheckIn(id, today, true)
  await expect(repository.changeHabitBreak(id, { action: 'schedule', range })).rejects.toThrow(/existing check-in/)
  await repository.setCheckIn(id, today, false)
  await repository.changeHabitBreak(id, { action: 'schedule', range })
  await repository.saveHabit({ ...draft, title: 'Jog' }, id)
  await expect(repository.setCheckIn(id, today, true)).rejects.toThrow(/not scheduled/)
  expect(await repository.checkIns()).toHaveLength(0)
  await repository.changeHabitBreak(id, { action: 'resume', range })
  await repository.setCheckIn(id, today, true)
  expect(await repository.checkIns()).toHaveLength(1)
})

it('round trips breaks, preserves them on legacy merge, and recognizes an explicit cancellation', async () => {
  const id = await repository.saveHabit(draft)
  await repository.changeHabitBreak(id, { action: 'schedule', range })
  const backup = await exportBackupPayload()
  await repository.deleteHabit(id)
  const restore = await previewBackupImport(JSON.stringify(backup))
  await applyBackupMergePlan(restore.plan!)
  expect((await db.habits.get(id))?.breaks).toEqual([range])
  const habit = backup.habits[0]
  delete habit.breaks
  habit.title = 'Jog'
  const legacy = await previewBackupImport(JSON.stringify(backup), 'use-imported')
  await applyBackupMergePlan(legacy.plan!)
  expect(await db.habits.get(id)).toMatchObject({ title: 'Jog', breaks: [range] })
  habit.breaks = []
  const cancel = await previewBackupImport(JSON.stringify(backup), 'use-imported')
  expect(cancel.plan?.conflicts).toHaveLength(1)
  await applyBackupMergePlan(cancel.plan!)
  expect((await db.habits.get(id))?.breaks).toEqual([])
})

it('blocks malformed ranges and rolls back a merge that would hide a local check-in', async () => {
  const id = await repository.saveHabit(draft)
  const backup = await exportBackupPayload()
  backup.habits[0].breaks = [range, range]
  expect((await previewBackupImport(JSON.stringify(backup))).plan).toBeNull()
  backup.habits[0].breaks = [range]
  backup.habits.push({ ...backup.habits[0], id: 'other' })
  await repository.setCheckIn(id, today, true)
  const preview = await previewBackupImport(JSON.stringify(backup), 'use-imported')
  await expect(applyBackupMergePlan(preview.plan!)).rejects.toThrow(/overlaps a check-in/)
  expect(await repository.habits()).toHaveLength(1)
  expect((await db.habits.get(id))?.breaks).toBeUndefined()
  expect(await repository.checkIns()).toHaveLength(1)
})
