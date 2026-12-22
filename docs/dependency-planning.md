# Dependency-aware resolution planning

Resolve stores optional prerequisite IDs and remaining calendar-day estimates on resolution records, without a new database store. Legacy records have no prerequisites or estimate. Explicit empty lists and null estimates clear the fields; omitted fields in version-1 imports preserve local values.

The domain planner builds a directed acyclic graph and validates self-links, missing IDs, duplicates and cycles using Kahn's topological traversal. It groups progress entries once, respects existing manual or milestone completion, and evaluates unfinished prerequisites before dependent goals. Ready means no incomplete prerequisites (not necessarily that the configured start date is today). Archived incomplete goals are unavailable; completed prerequisites do not delay the remaining plan.

Each task occupies inclusive local calendar days. The earliest start is the latest of today, its configured start, and the day after every unfinished prerequisite's earliest finish. The controlling predecessor determines the critical path; equal predecessor dates use lexical ID order. If a configured start is later than every predecessor finish, the path starts there. Deadline slack is the difference in calendar days between estimated finish and deadline. Unknown estimates and out-of-range projections are not treated as zero. Estimates assume independent tasks run in parallel, not unlimited guarantees about personal capacity. The existing UI still requires a deadline; the domain calculator also handles an absent deadline.

A resolution save validates the entire effective graph in a write transaction. Deleting a referenced resolution is rejected before related data is removed. Backup merge uses the selected local/imported resolution records, validates the combined graph before any writes, and retains existing stale-plan and atomicity guarantees. Dexie liveQuery observes goal and progress changes from other tabs.

## Manual verification
1. Create Learn fundamentals (3 days), Learn Git (2 days), Build project (4 days, both prerequisites), and Publish portfolio (2 days, depends on Build project).
2. Starting on January 1, the portfolio is blocked, projects January 9, and reports one day late for a January 8 deadline.
3. Complete the two initial goals. Build project becomes ready, and the remaining critical path and estimate update.
4. Edit Learn fundamentals to depend on Publish portfolio. Saving must reject the cycle while preserving form input.
5. Export and recover a backup; reload and verify the graph and dates. Confirm that a merge producing a cycle or dangling reference cannot write records.

No backend, external services, or habit/coach calculations are changed.
