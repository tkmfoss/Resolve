import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, describe, expect, it } from 'vitest'
import { db, ResolveDatabase } from './database'
import { repository } from './repository'
import { addCalendarDays, localDateString } from '../domain/dates'
import { dailyHistory } from '../domain/recurrence'
import { restoreHabitSchedule } from './habitBackup'
import type { Habit } from '../domain/types'

afterEach(async () => { await db.delete(); await db.open() })

describe('schedule persistence and backups', () => {
  it('migrates a version-2 database to version 3 without losing records', async () => {
    await db.delete()
    const old = new Dexie('resolve-database')
    old.version(2).stores({ resolutions: 'id, archived, deadline', entries: 'id, resolutionId, date', habits: 'id, archived, resolutionId', checkIns: 'id, &[habitId+date], habitId, date', reviews: 'id, date' })
    const habit: Habit = { id:'h', title:'Read', description:'', archived:false, createdAt:'2026-01-01T00:00:00Z', updatedAt:'2026-01-01T00:00:00Z' }
    await old.table('resolutions').put({id:'goal',title:'Keep records'})
    await old.table('entries').put({id:'entry',resolutionId:'goal',value:2})
    await old.table('habits').put(habit)
    await old.table('checkIns').put({ id:'c', habitId:'h', date:'2026-01-01', createdAt:habit.createdAt })
    await old.table('reviews').put({ id:'r', date:'2026-01-01', rating:3, reflection:'saved', nextStep:'', createdAt:habit.createdAt, updatedAt:habit.updatedAt })
    old.close()
    const upgraded = new ResolveDatabase()
    try {
      await upgraded.open()
      expect(await upgraded.habits.get('h')).toEqual({ ...habit, scheduleHistory: dailyHistory() })
      expect(await upgraded.resolutions.get('goal')).toMatchObject({title:'Keep records'})
      expect(await upgraded.entries.get('entry')).toMatchObject({resolutionId:'goal',value:2})
      expect(await upgraded.checkIns.count()).toBe(1)
      expect(await upgraded.reviews.get('r')).toMatchObject({ reflection:'saved' })
    } finally { upgraded.close() }
  })
  it('preserves history on metadata changes and prevents new unscheduled records', async () => {
    const today = localDateString()
    const id = await repository.saveHabit({ title:'Walk', description:'' }, undefined, { effectiveFrom: today, recurrence:{kind:'daily'} })
    await repository.setCheckIn(id, today, true)
    const tomorrow = addCalendarDays(today, 1)
    await repository.saveHabit({ title:'Walk', description:'weekly' }, id, { effectiveFrom:tomorrow, recurrence:{kind:'weekly', weekdays:[1]} })
    await repository.saveHabit({ title:'Walk again', description:'' }, id)
    expect((await db.habits.get(id))?.scheduleHistory).toHaveLength(2)
    expect(await db.checkIns.count()).toBe(1)
    await expect(repository.setCheckIn(id, addCalendarDays(today,-1), true)).rejects.toThrow('not scheduled')
    await expect(repository.saveHabit({title:'Walk',description:''}, id, {effectiveFrom:today,recurrence:{kind:'daily'}})).rejects.toThrow('tomorrow')
    await repository.setCheckIn(id,today,false)
    expect(await db.checkIns.count()).toBe(0)
  })
  it('round-trips version-1 habit history and retains local history on legacy imports', () => {
    const legacy: Habit = {id:'h', title:'Read', description:'', archived:false, createdAt:'', updatedAt:''}
    const local = { ...legacy, scheduleHistory:[{effectiveFrom:'2026-01-01',recurrence:{kind:'monthly' as const,day:31}}] }
    expect(restoreHabitSchedule(legacy).scheduleHistory).toEqual(dailyHistory())
    expect(restoreHabitSchedule(legacy,local).scheduleHistory).toEqual(local.scheduleHistory)
    expect(restoreHabitSchedule(JSON.parse(JSON.stringify(local)))).toEqual(local)
    expect(() => restoreHabitSchedule({...legacy,scheduleHistory:[]})).toThrow()
  })
})
