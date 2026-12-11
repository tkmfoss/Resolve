import { normalizeScheduleHistory } from '../domain/recurrence'
import type { Habit } from '../domain/types'

/** Version-1 backups may predate recurrence. Never erase a local schedule just
 * because an older backup has no scheduleHistory field. Explicit histories
 * must validate in full; malformed histories must not silently become daily.
 */
export function restoreHabitSchedule(imported: Habit, local?: Habit): Habit {
  return {
    ...imported,
    scheduleHistory: normalizeScheduleHistory(imported.scheduleHistory === undefined ? local?.scheduleHistory : imported.scheduleHistory),
  }
}
