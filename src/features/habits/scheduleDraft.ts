import { addCalendarDays } from '../../domain/dates'
import { normalizeRecurrence, type Recurrence, type ScheduleVersion } from '../../domain/recurrence'

export type ScheduleDraft = {
  kind: Recurrence['kind']; weekdays: number[]; every: string; anchor: string
  day: string; startDate: string; endDate: string; effectiveFrom: string
}

export function draftFor(today: string, version?: ScheduleVersion, editing = false): ScheduleDraft {
  const rule = version?.recurrence ?? { kind: 'daily' }
  const tomorrow = addCalendarDays(today, 1)
  return {
    kind: rule.kind, weekdays: rule.kind === 'weekly' ? rule.weekdays : [1, 3, 5],
    every: rule.kind === 'interval' ? String(rule.every) : '2',
    anchor: rule.kind === 'interval' ? rule.anchor : editing ? tomorrow : today,
    day: rule.kind === 'monthly' ? String(rule.day) : '1',
    startDate: rule.startDate ?? '', endDate: rule.endDate ?? '',
    effectiveFrom: editing ? (version && version.effectiveFrom > tomorrow ? version.effectiveFrom : tomorrow) : today,
  }
}

export function recurrenceFromDraft(draft: ScheduleDraft): Recurrence {
  const extra = {
    ...(draft.startDate ? { startDate: draft.startDate } : {}),
    ...(draft.endDate ? { endDate: draft.endDate } : {}),
  }
  switch (draft.kind) {
    case 'daily': return normalizeRecurrence({ kind: 'daily', ...extra })
    case 'weekly': return normalizeRecurrence({ kind: 'weekly', weekdays: draft.weekdays, ...extra })
    case 'interval': return normalizeRecurrence({ kind: 'interval', every: Number(draft.every), anchor: draft.anchor, ...extra })
    case 'monthly': return normalizeRecurrence({ kind: 'monthly', day: Number(draft.day), ...extra })
  }
}

