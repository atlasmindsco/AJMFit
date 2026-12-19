# Training blocks — where they stand

*18 December 2026*

## Why this exists

Eleven training blocks were open. **Three were running to plan.** The other
eight had either run past their end date or gone quiet, and **nothing on any
screen said so.**

The coach signals that already existed — stalled lifts and runaway lifts — both
watch what happens *inside* a block. Neither notices that the block itself
finished in October.

## What the dashboard shows now

> **Training blocks**
> 3 of 11 running to plan. **8 have logged nothing recently.**

| Verdict | Count | What it means |
|---|---|---|
| `never_logged` | **3** | Assigned, nothing ever logged. One is 20 weeks into 8. |
| `overrun_quiet` | **3** | Past the end *and* quiet — 6, 9 and 11 weeks over. |
| `quiet` | **2** | Inside the block, but nothing logged for 3 and 5 weeks. |
| `overrun_training` | 0 | Training and out of programme. Doesn't currently occur. |
| `running` | 3 | Healthy. Hidden from the list. |

Only the eight that want attention are shown, worst first. Healthy blocks are
hidden — a list that opens with three fine blocks is a list he scrolls past.

## The distinction this is built around

An overrun block means **two opposite things**, and the right response to each
is the reverse of the other:

- **Out of programme and still training** → write the next block.
- **Out of programme and quiet** → *ask first.* Writing a new programme over
  silence answers a question nobody asked and lets the job feel done.

A single "8 overrun" count would have produced **the wrong action for six of the
eight real cases.** So the verdicts never merge, and a quiet client is never
told to write a programme. There is a check that fails if that word ever
appears in the quiet advice.

## What it does not claim

**"Logged nothing" is a fact about the records, not a claim that anybody
stopped training.** A client who trains hard and logs none of it is
indistinguishable from one who quit. Every verdict is phrased as what the
records show; the reason stays the coach's to find out. The panel says so on
screen, and a check sweeps the advice strings for accusing language.

## It reads nothing of its own

This began as a `fetchBlockStatuses()` in `lib/admin.ts` that queried
`program_assignments` — same table, same `ended_at`/`completed_at` filters, same
newest-first dedupe as `fetchActiveBlocks()` in `lib/programs.ts`, **a function
the dashboard was already calling on the same screen.** Two reads of one table,
free to disagree after any future change to either.

Deleted. The logic now takes the map the dashboard already has and the
`last_workout_at` already on the client row. **Zero extra queries.** A check
asserts the portal library reads that table at most once.

## Two bugs found by printing real numbers

**Silence waited for the block to expire.** Quiet was only considered once a
block had overrun, which put two real clients — five and three weeks without a
logged workout, both *inside* an eight-week block — under `running` with nothing
asked about either. Going quiet in week three of eight is the same fact as going
quiet in week nine, and more useful, because there is still a block to salvage.
The same "only reports the first problem" mistake as the meal-plan worklist,
made again in a different file.

**A brand-new assignment was flagged as quiet.** With nothing ever logged there
is no date to measure silence from, and treating that as instant evidence meant
a block assigned two days ago went straight onto the list — nagging the coach
about an assignment he had just made. Silence is now measured from the
assignment when there is no workout to measure from.

Neither was caught by a check. Both were caught by printing the eleven real
blocks and reading them.

## Checks

**16 regressions, all 16 caught. 112 verifiers green in both timezones.
Typecheck clean.**

## Not verified

The panel has not been seen on a screen. Its verdicts are confirmed against all
eleven production blocks by direct query; the rendering is not.
