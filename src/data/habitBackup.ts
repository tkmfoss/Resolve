import { normalizeBreaks } from '../domain/breaks'
import { normalizeScheduleHistory } from '../domain/recurrence'
import type { Habit } from '../domain/types'

/** Version-1 backups may predate recurrence. Never erase a local schedule just
 * because an older backup has no scheduleHistory field. Explicit histories
 * must validate in full; malformed histories must not silently become daily.
 */
export function restoreHabitSchedule(imported: Habit, local?: Habit): Habit {
  const ranges = imported.breaks === undefined ? local?.breaks : imported.breaks
  return {
    ...imported,
    ...(ranges === undefined ? {} : { breaks: normalizeBreaks(ranges) }),
    scheduleHistory: normalizeScheduleHistory(imported.scheduleHistory === undefined ? local?.scheduleHistory : imported.scheduleHistory),
  }
}
