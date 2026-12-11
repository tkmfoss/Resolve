import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import { db } from './database'
import { repository } from './repository'
import { applyBackupMergePlan, exportBackupPayload, previewBackupImport, StaleMergePlanError } from './backupRepository'
import { dailyHistory, type ScheduleVersion } from '../domain/recurrence'
import { addCalendarDays, localDateString } from '../domain/dates'
import type { Habit } from '../domain/types'

afterEach(async () => { await db.delete(); await db.open() })
const monthly: ScheduleVersion[] = [{effectiveFrom:'2026-01-01',recurrence:{kind:'monthly',day:31}}]
const legacy: Habit = {id:'h',title:'Read',description:'',archived:false,createdAt:'2026-01-01T00:00:00Z',updatedAt:'2026-01-01T00:00:00Z'}
const payload = (habit: Habit) => JSON.stringify({format:'resolve-backup',version:1,resolutions:[],entries:[],habits:[habit],checkIns:[],reviews:[]})
describe('recurrence and conflict-aware backups', () => {
  it('preserves explicit schedule history across export, restore and repeated import', async () => {
    const h = {...legacy,scheduleHistory:monthly}
    const preview = await previewBackupImport(payload(h))
    await applyBackupMergePlan(preview.plan!)
    expect(await db.habits.get('h')).toEqual(h)
    const exported = await exportBackupPayload()
    expect(exported.habits[0].scheduleHistory).toEqual(monthly)
    expect((await previewBackupImport(JSON.stringify(exported))).plan?.summary.identicalCount).toBe(1)
  })
  it('preserves local recurrence for legacy imports and defaults new legacy habits to daily', async () => {
    await db.habits.put({...legacy,scheduleHistory:monthly})
    const preview = await previewBackupImport(payload({...legacy,title:'Renamed'}),'use-imported')
    await applyBackupMergePlan(preview.plan!)
    expect(await db.habits.get('h')).toMatchObject({title:'Renamed',scheduleHistory:monthly})
    await applyBackupMergePlan((await previewBackupImport(payload({...legacy,id:'new'}))).plan!)
    expect((await db.habits.get('new'))?.scheduleHistory).toEqual(dailyHistory())
  })
  it('classifies schedule-only changes as conflicts and respects keep-local and use-imported', async () => {
    await db.habits.put({...legacy,scheduleHistory:dailyHistory()})
    const raw = payload({...legacy,scheduleHistory:monthly})
    const keep = await previewBackupImport(raw,'keep-local')
    expect(keep.plan?.conflicts).toHaveLength(1)
    await applyBackupMergePlan(keep.plan!)
    expect((await db.habits.get('h'))?.scheduleHistory).toEqual(dailyHistory())
    await applyBackupMergePlan((await previewBackupImport(raw,'use-imported')).plan!)
    expect((await db.habits.get('h'))?.scheduleHistory).toEqual(monthly)
  })
  it('rejects malformed explicit histories rather than stripping them', async () => {
    await db.habits.put({...legacy,scheduleHistory:monthly})
    const preview = await previewBackupImport(payload({...legacy,scheduleHistory:[]}),'use-imported')
    expect(preview.validation.recordIssues).toEqual(expect.arrayContaining([expect.objectContaining({code:'invalid-schedule-history'})]))
    if (preview.plan) await applyBackupMergePlan(preview.plan)
    expect((await db.habits.get('h'))?.scheduleHistory).toEqual(monthly)
  })
  it('invalidates stale previews after a schedule edit', async () => {
    const id = await repository.saveHabit({title:'Run',description:''})
    const original = (await db.habits.get(id))!
    const preview = await previewBackupImport(payload({...original,title:'Walk'}),'use-imported')
    await repository.saveHabit({title:'Run',description:''},id,{effectiveFrom:addCalendarDays(localDateString(),1),recurrence:{kind:'weekly',weekdays:[1]}})
    await expect(applyBackupMergePlan(preview.plan!)).rejects.toBeInstanceOf(StaleMergePlanError)
    expect((await db.habits.get(id))?.scheduleHistory).toHaveLength(2)
  })
})
