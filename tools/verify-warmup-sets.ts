/**
 * A warm-up is recorded, and it does not count.
 *
 * WHY THIS FILE EXISTS. The community brief says not to count warm-up sets
 * as achievements. That was impossible to honour because nothing recorded
 * the fact: every set in workout_sets was a working set, so an empty-bar ten
 * before a heavy triple was a third of the session's set count and part of
 * its volume.
 *
 * Adding the tick was the small half. The real risk is a flag the app
 * IGNORES -- a tick that promises the set will not count, next to totals
 * that still count it. That is the same false-promise shape as the "you can
 * undo this from your profile" line that shipped on 27 December next to an
 * unblock function nothing called. So the property held here is not "there
 * is a column" but "every read that adds sets up filters on it".
 *
 * WHAT A WARM-UP STILL DOES, and these are checked too, because quietly
 * making warm-ups invisible would be its own bug:
 *   - it is saved, and it is listed in the session history,
 *   - it is marked there, and named in the sentence that explains the gap,
 *   - it is restored when a session is resumed.
 *
 * EVERY EXISTING ROW IS false. There is no way to tell retroactively which
 * of the 2,589 sets already logged were warm-ups, so history reads exactly
 * as it did before and the distinction starts from the tick.
 */
import { readFileSync } from 'node:fs'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) passed++
  else failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}

/* Comments are blanked before anything is searched: a check satisfied by a
   sentence ABOUT the code is worse than no check. Same helper as
   verify-community-foundation.ts, same reason. */
const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
    .replace(/^[ \t]*--.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

console.log('\nThe column exists, and it starts false\n')
{
  const mig = read('supabase/migrations/20261227_warmup_sets.sql')
  ok(/add column if not exists is_warmup boolean not null default false/.test(mig),
    'is_warmup is not null and defaults to false')
  ok(/comment on column public\.workout_sets\.is_warmup/.test(mig),
    'and the column says what it means in the database itself')
  ok(!/update\s+public\.workout_sets/i.test(mig) && !/update\s+workout_sets/i.test(mig),
    'and no existing row is guessed at')
}

console.log('\nEvery read that adds sets up filters on it\n')
{
  /*
   * THE CORE CHECK, and it is written as a COUNT rather than a list of
   * individual assertions on purpose.
   *
   * A list of "this file filters" checks grows a hole the moment somebody
   * adds a thirtieth query, because nothing fails when a new aggregating
   * read forgets the filter. Counting the queries and counting the filters
   * means a new unfiltered read moves one number and not the other.
   */
  const files = [
    'lib/workout.ts',
    'lib/admin.ts',
    'lib/programs.ts',
    'lib/assistant-context.ts',
    'app/api/community/leaderboard/route.ts',
  ]
  let filters = 0
  for (const f of files) {
    const src = read(f)
    const n = (src.match(/\.eq\('(?:workout_sets\.)?is_warmup', false\)/g) ?? []).length
    ok(n > 0, `${f} filters warm-ups out`, `${n} filters`)
    filters += n
  }
  /*
   * FIFTEEN SINCE 28 DECEMBER 2026, up from fourteen.
   *
   * The new one is the session-history read in gatherClientFacts, which feeds
   * the progression engine's verdicts to the assistant. It was audited when it
   * was added: warm-ups out, completed sets only, a finished session, and a
   * load and rep count actually entered.
   *
   * Counting exactly, rather than >= 14, is the point. A read added without a
   * warm-up filter would otherwise pass unnoticed -- which is how 220 ticked
   * sets with no reps got counted as achievements in the first place. Raising
   * this number means someone looked at the new read.
   */
  ok(filters === 15, 'and the filter count is exactly what was audited', `${filters}`)

  /* Anti-vacuous: there have to BE reads of workout_sets for the above to
     mean anything. If somebody deletes the queries the counts go to zero
     and every check above would otherwise pass trivially. */
  let reads = 0
  for (const f of files) reads += (read(f).match(/from\('workout_sets'\)/g) ?? []).length
  /* Fifteen since 28 December 2026: the assistant's session-history read. */
  ok(reads === 15, 'and there are workout_sets reads to check', `${reads}`)

  /* THE THREE READS THAT DELIBERATELY DO NOT FILTER, named so the count
     above cannot be satisfied by filtering one of them by mistake:
       - fetchWorkoutDetail selects is_warmup, because the history sheet
         LISTS warm-ups and marks them;
       - the in-progress read selects it, so resuming restores the ticks;
       - saveSet writes it.
     Each of those must select or write the column and must not filter. */
  const w = read('lib/workout.ts')
  for (const sel of ['is_intensity_set, intensity_technique, is_warmup, completed, logged_at',
                     "is_intensity_set, intensity_technique, is_warmup, completed'"]) {
    ok(w.includes(sel), 'a read that must SHOW warm-ups still selects the column', sel.slice(0, 40))
  }
  ok(w.includes('is_warmup: input.isWarmup ?? false'), 'and saveSet writes it')
}

console.log('\nA warm-up is never a personal record\n')
{
  const w = read('lib/workout.ts')
  /* Pinned to the body of upsertPR, not to the identifier: a check that
     matches "isWarmup" anywhere passes on the interface field above it. */
  const at = w.indexOf('export async function upsertPR(')
  const body = at < 0 ? '' : w.slice(at, at + 900)
  ok(at >= 0 && body.length > 400, 'found upsertPR to inspect', `${body.length} chars`)
  ok(/if \(input\.isWarmup\) return/.test(body),
    'upsertPR refuses a warm-up before it reads anything')

  /* And the caller does not even judge it, so no banner is shown. The
     refusal lives in both places deliberately -- the function is the
     guarantee, the caller is the silence. */
  const logger = read('app/studio/programs/page.tsx')
  ok(/if \(!row\.warmup && r && \(hold \|\| \(w && needsWeight\)\)\) \{/.test(logger),
    'and the logger does not judge one either')
}

console.log('\nThe tick is on the screen, and it is a tap target\n')
{
  const logger = read('app/studio/programs/page.tsx')
  ok(/aria-pressed=\{log\.warmup\}/.test(logger), 'the toggle reports its state to a screen reader')
  ok(/h-taplg w-full rounded-control border/.test(logger), 'and it is 48px tall')
  ok(/warmup: !updated\[si\]\.warmup/.test(logger), 'and tapping it flips the set')
  ok(/isWarmup: row\.warmup/.test(logger), 'and what was ticked is what gets saved')
  /*
   * NOT INHERITED, and this is a BOUNDED SLICE rather than a regex over the
   * whole file.
   *
   * The first version of this check was an either-or of two loose patterns
   * and it passed when the push was changed to "warmup: last?.warmup ??
   * false" -- found by mutation on 27 December. An extra set added at the
   * end of an exercise is working volume; copying the mark from set one
   * would drop it out of the totals without anybody asking for that.
   */
  const pushAt = logger.indexOf('rows.push({')
  const pushed = pushAt < 0 ? '' : logger.slice(pushAt, logger.indexOf('})', pushAt) + 2)
  /* Measured with whitespace collapsed: blankComments leaves a comment
     behind as spaces of the same length, so the raw slice reads 1,266
     characters for a block that is six lines of code. */
  const pushedTight = pushed.replace(/\s+/g, ' ')
  ok(pushAt >= 0 && pushedTight.length > 60 && pushedTight.length < 300,
    'found the add-a-set block to inspect', `${pushedTight.length} chars`)
  ok(/warmup: false,/.test(pushed), 'and an added set does not inherit the mark')
  ok(!/warmup: last/.test(pushed), 'and does not copy it from the set above')
  ok(/warmup: set\.is_warmup === true/.test(logger),
    'and resuming a session restores the ticks')

  /*
   * EDITING A NUMBER MUST NOT CLEAR THE MARK.
   *
   * Editing un-ticks the set, deliberately -- a changed number is not a
   * confirmed one. It does not stop the set being a warm-up. Without this
   * the sequence "tick W, then fix the reps" silently promoted the set back
   * to working volume, which is exactly the kind of quiet wrong number this
   * whole change exists to stop. Found by mutation, not by reading.
   */
  const editAt = logger.indexOf('const handleLogChange =')
  const editFn = editAt < 0 ? '' : logger.slice(editAt, logger.indexOf('setSetLogs', editAt))
  const editTight = editFn.replace(/\s+/g, ' ')
  ok(editAt >= 0 && editTight.length > 80 && editTight.length < 500,
    'found the edit handler to inspect', `${editTight.length} chars`)
  ok(/warmup: backingLogs\[si\]\?\.warmup/.test(editFn),
    'and editing a number keeps the warm-up mark')

  /*
   * BOTH PATHS, counted.
   *
   * There are two places that rewrite a set row: the edit handler above and
   * the tick that confirms it. The check above is file-wide, so with only
   * that one, clearing the mark in the CONFIRM path still passed -- the
   * edit handler's copy satisfied it. Found by mutation on 27 December,
   * same lesson as the import trap: a match somewhere is not a match where
   * it matters.
   */
  const keeps = (logger.match(/warmup: backingLogs\[si\]\?\.warmup \?\? false,/g) ?? []).length
  ok(keeps === 2, 'and confirming a set keeps it too', `${keeps} of 2 paths`)
}

console.log('\nIt is still shown, and still explained\n')
{
  const sheet = read('components/studio/WorkoutDetailSheet.tsx')
  ok(/isWarmup: s\.isWarmup/.test(sheet), 'the totals are told which sets were warm-ups')
  ok(/>Warm-up</.test(sheet), 'and the row says so')

  const sum = read('lib/session-summary.ts')
  ok(/if \(row\.isWarmup\) continue/.test(sum), 'sessionTotals skips them')

  const det = read('lib/workout-detail.ts')
  ok(/countsTowardTotals: r\.is_warmup !== true &&/.test(det),
    'and a warm-up never counts toward totals, whatever its reps say')
  ok(/if \(s\.isWarmup\) warmups\+\+/.test(det),
    'and the gap sentence counts them separately from a missing rep count')
  ok(/'one set was a warm-up'/.test(det), 'and names them in plain words')
}

console.log(`\n${failed === 0 ? `All ${passed} checks passed.` : `${failed} CHECKS FAILED`}\n`)
process.exit(failed === 0 ? 0 : 1)
