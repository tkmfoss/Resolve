# Issue #16: habit recurrence implementation

## Architecture and decisions

- `src/domain/recurrence.ts` is the pure calendar engine. Daily, selected weekdays, anchored N-day intervals and monthly day-of-month rules support optional inclusive start/end dates.
- Monthly dates that do not exist are skipped. Intervals use calendar days rather than elapsed 24-hour periods. Next/previous searches jump between occurrences; daily, weekly and interval counts use arithmetic.
- Each habit carries an ordered, effective-dated `scheduleHistory`. Edits apply tomorrow or later and may replace the latest future version, but cannot rewrite earlier versions. Existing check-ins are retained. New check-ins on unscheduled dates are rejected; historical check-ins can still be undone.
- Dexie version 3 upgrades legacy habits to an unbounded daily baseline. Existing five stores and their indexes remain unchanged. New default-daily habits retain legacy seven-day backfill behavior; new custom schedules begin on creation day or an explicitly earlier start date.
- Streaks advance across expected occurrences rather than every calendar day. Today's pending occurrence does not break a streak until tomorrow; unscheduled days do not break streaks. Completion rates divide completed scheduled occurrences by expected occurrences (zero when none). Resolution pace and reflection reminder semantics remain unchanged.
- The habit editor previews the next 30 days (up to seven displayed), shows future changes, and marks the backfill states. Today and Insights use the local date hook from #9.

## Backup interoperability (#12 / PR #15)

Keep the existing version-1 backup envelope and the same five record collections. Schedule history is an additive optional property on habit records. `restoreHabitSchedule(imported, local?)` validates/normalizes a complete history, defaults missing legacy history to daily for new habits, and retains an existing local history for a matching legacy habit. Explicit malformed histories are rejected; do not silently downgrade them. The recovery preview normalizes imported history against its local snapshot; the atomic apply checks the snapshot digest before writing.

PR #15 initially reconstructed habit objects without schedule history. The integration now applies the following compatibility changes:
1. Normalize imported habit history with `restoreHabitSchedule` using the matching existing habit; report validation errors through its record-issue mechanism, rather than stripping fields.
2. Compare normalized histories in habit equality, so schedule-only differences receive the same conflict decision as other habit changes. A legacy record with missing history inherits matching local history; explicit history is a deliberate imported value.
3. Preserve the chosen history in the existing atomic transaction and snapshot digest. No additional stores or backup collections are required.
4. Rerun backup merge/restore, stale-plan, schedule-history and browser tests on the combined branch.

PR #15 has since merged into upstream at 98ff709. The merge resolution retains its recovery preview, atomic restore, and #9 reminder settings, with the previously tested recurrence compatibility changes.

## Progress checklist

- [x] Analyze upstream #6, #9 and pending #12/#15.
- [x] Implement deterministic recurrence engine.
- [x] Implement effective-dated history.
- [x] Migrate IndexedDB and retain legacy backup compatibility.
- [x] Integrate schedule-aware analytics.
- [x] Implement schedule editor, dashboard and backfill UI.
- [x] Add unit, migration, backup and browser regression tests.
- [x] Integrate the merged backup engine and add compatibility coverage.
- [ ] Confirm final upstream CI before merge.


## Verification update — 2026-12-09

- Resolution pace E2E passed on the production build of `1626cca` with explicit save-completion and route-transition assertions (test-only change).
- PR #15 (`f095884898d8b0c2fda37257d6137e46eb7378d0`) remains unmerged. A separate local combined checkout resolved Settings conflicts, preserved #9 reminder events/local export filenames, normalized backup habit histories, compared normalized histories for conflicts, and displayed schedule history in recovery previews.
- Combined checkout: 57/57 unit/integration tests, lint, type-check and build passed. The monthly recurrence/legacy import/delete-and-restore recovery preview browser scenario passed. Five added integration tests cover round-trip/idempotency, legacy preservation/defaults, keep-local/use-imported, malformed history rejection and stale previews.
- Do not merge the other contributor's PR as part of #16. See the separate integration verification branch for the tested combination; recheck against the actual merged upstream revision.

## Upstream merge — 2026-12-11

Merged upstream main at `98ff709` into the signed-off feature branch. Kept upstream Settings and its reminder event/local export filename behavior. Added schedule history to backup validation, conflict comparison and recovery preview; updated recurrence E2E to confirm recovery explicitly.
