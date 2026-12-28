/**
 * "3 of 4 sessions", and the null that must survive to make it honest.
 *
 * WHAT WAS WRONG. buildWeeklyReport has been able to say "3 of 4 sessions"
 * since it was built, and its only caller passed null with a comment saying
 * the target "lives behind a program assignment lookup this screen does not
 * do". So every client read a bare session count with nothing to measure it
 * against, and the feature was finished everywhere except the one line that
 * would have switched it on.
 *
 * THE RISK THIS FILE GUARDS. Not "is there a lookup" but "does null still
 * mean unknown". Five of eighteen clients have no live program assignment.
 * The tempting fix is a fallback -- users.training_days_per_week, or a
 * default of 3 -- and either one tells somebody they missed sessions nobody
 * ever asked them to do. A wrong denominator is worse than no denominator,
 * because the report looks authoritative either way.
 *
 * IT IS ALSO THE ENABLER FOR A FAIR LEADERBOARD. The community brief
 * forbids ranking by raw volume, rewarding extra workouts, or rewarding
 * ignored rest days. Comparing a client on three days with a client on six
 * needs each one's own denominator, which is what fetchScheduledPerWeekFor
 * is for.
 */
import { readFileSync } from 'node:fs'
import {
  scheduledFrom,
  foldAssignments,
  MIN_PER_WEEK,
  MAX_PER_WEEK,
} from '../lib/scheduled-training-rule.ts'
import { buildWeeklyReport } from '../lib/weekly-report.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) passed++
  else failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}
const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

console.log('\nThe rule, run rather than read\n')
{
  ok(scheduledFrom([1, 3, 5], 3) === 3, 'chosen weekdays and the program agree')
  ok(scheduledFrom([1, 3, 5], 5) === 3, 'and the client\u2019s own weekdays win if they drift')
  ok(scheduledFrom(null, 4) === 4, 'the program count is used when no weekdays are set')
  ok(scheduledFrom([], 4) === 4, 'an empty weekday list is not a plan of zero')
  /* The whole point of the file. */
  ok(scheduledFrom(null, null) === null, 'nothing known stays nothing known')
  ok(scheduledFrom(undefined, undefined) === null, 'and undefined is not a number')
  ok(scheduledFrom(null, 0) === null, 'zero days a week is not a plan')
  ok(scheduledFrom(null, MAX_PER_WEEK + 1) === null, 'and nor is eight')
  ok(scheduledFrom(null, MIN_PER_WEEK) === 1, 'one is allowed (anti-vacuous)')
  ok(scheduledFrom(null, MAX_PER_WEEK) === 7, 'seven is allowed (anti-vacuous)')
  /* Out of range is unknown, NOT clamped: clamping 0 up to 1 would invent a
     session the client was never asked to do. */
  ok(scheduledFrom(null, -2) === null, 'a negative is unknown, not clamped to one')
}

console.log('\nA client with no usable target is ABSENT, not zero\n')
{
  /* RUN, not read. This was the one mutation a source-text check could not
     catch: turning "if (n !== null) out.set(...)" into "out.set(id, n ?? 0)"
     left every unscheduled client in the map on 0, and a leaderboard built
     on that map would have shown somebody "0 of 0". */
  const folded = foldAssignments([
    { user_id: 'has-days', training_days: [1, 3, 5], programs: { days_per_week: 5 } },
    { user_id: 'has-program', training_days: null, programs: { days_per_week: 4 } },
    { user_id: 'embedded-as-array', training_days: null, programs: [{ days_per_week: 6 }] },
    { user_id: 'no-program', training_days: null, programs: null },
    { user_id: 'zero-days', training_days: null, programs: { days_per_week: 0 } },
    { user_id: 'newest-wins', training_days: null, programs: { days_per_week: 3 } },
    { user_id: 'newest-wins', training_days: null, programs: { days_per_week: 7 } },
    { training_days: null, programs: { days_per_week: 4 } },
  ])
  ok(folded.get('has-days') === 3, 'chosen weekdays are counted')
  ok(folded.get('has-program') === 4, 'a program count is counted')
  ok(folded.get('embedded-as-array') === 6, 'and an embedded row arriving as an array still works')
  ok(folded.get('newest-wins') === 3, 'the first row seen for a client wins')
  ok(!folded.has('no-program'), 'a client with no program is ABSENT from the map')
  ok(!folded.has('zero-days'), 'and so is a client whose plan reads zero days')
  ok(folded.size === 4, 'and nothing else crept in', `${folded.size}: ${[...folded.keys()].join(', ')}`)
  for (const [k, v] of folded) ok(v >= MIN_PER_WEEK, `  ${k} is a real target, not a zero`, String(v))
}

console.log('\nThe report says it, and refuses to guess\n')
{
  const sec = (done: number, sched: number | null) =>
    buildWeeklyReport({
      workoutsCompleted: done,
      workoutsScheduled: sched,
      setsLogged: done * 10,
      prs: [],
      liftSessions: [],
      daysFoodLogged: 0,
      weighIns: [],
      readiness: [],
    }).find((s) => s.id === 'training')!

  const a = sec(3, 4)
  ok(a.kind === 'finding' && a.headline === '3 of 4 sessions', 'a known target reads "3 of 4 sessions"',
    a.kind === 'finding' ? a.headline : a.kind)
  const b = sec(3, null)
  ok(b.kind === 'finding' && b.headline === '3 sessions', 'and no target reads "3 sessions", with no denominator',
    b.kind === 'finding' ? b.headline : b.kind)
  const z = sec(0, 5)
  ok(z.kind === 'finding' && z.headline === '0 of 5 sessions', 'a zero against a known target is still a fact')
  ok(sec(0, null).kind === 'insufficient', 'and a zero with no target is a refusal')
  /* Doing more than the plan is reported, not celebrated: the brief forbids
     rewarding unnecessary additional workouts. */
  const over = sec(7, 6)
  ok(over.kind === 'finding' && over.headline === '7 of 6 sessions', 'exceeding the plan is stated plainly')
  ok(over.kind === 'finding' && !/great|amazing|smash|crush|well done|beast/i.test(
      `${over.headline} ${over.detail ?? ''}`),
    'and extra sessions are not praised')
}

console.log('\nNo fallback has crept in\n')
{
  const rule = read('lib/scheduled-training-rule.ts')
  const store = read('lib/scheduled-training.ts')
  ok(!/training_days_per_week/.test(rule + store),
    'the intake answer is never used as a substitute')
  /* It is tempting because it exists on users, and it is wrong: it is null
     for twelve of eighteen clients and one of them answered 0. */
  ok(!/\?\?\s*3\b|\?\?\s*4\b|\|\|\s*3\b|\|\|\s*4\b/.test(rule + store),
    'and there is no default number of days')
  ok(/return null/.test(rule), 'the rule can return null at all')
  const nulls = (store.match(/return (?:null|out)\b/g) ?? []).length
  ok(nulls >= 3, 'and the lookups return nothing rather than a guess', `${nulls}`)

  /*
   * EACH FUNCTION IS SLICED AND CHECKED ON ITS OWN.
   *
   * There are two lookups in this file -- one client, and the batch the
   * leaderboard needs -- and the first version of these checks searched
   * the whole file. Deleting the ended_at guard from ONE of them still
   * passed, because the other one's copy satisfied the match. Found by
   * mutation on 27 December; the same shape as the import trap. A match
   * somewhere is not a match where it matters.
   */
  const bodyOf = (name: string) => {
    const at = store.indexOf(`export async function ${name}(`)
    if (at < 0) return ''
    const next = store.indexOf('\nexport ', at + 10)
    return store.slice(at, next < 0 ? store.length : next)
  }
  for (const name of ['fetchScheduledPerWeek', 'fetchScheduledPerWeekFor']) {
    const body = bodyOf(name)
    ok(body.length > 200 && body.length < 1800, `found ${name} to inspect`, `${body.length} chars`)
    ok(/\.is\('ended_at', null\)/.test(body), `  ${name}: only a LIVE assignment counts`)
    ok(/\.order\('assigned_at', \{ ascending: false \}\)/.test(body),
      `  ${name}: the newest one wins if there are ever two`)
    /* supabase-js RETURNS its errors. A failed read is "we do not know",
       not "zero sessions scheduled" -- so the guard has to hand back
       nothing, and the check pins what it returns, not just that it
       checked. */
    ok(/if \(error \|\| !data[^)]*\) return (?:null|out)\b/.test(body),
      `  ${name}: a failed read is unknown, not zero`)
  }

  /* The batch must actually USE the pure folder, not merely import it.
     Dropping the call and returning the empty map left every check above
     green, because they all test foldAssignments directly -- the function
     was correct and nothing called it. Same shape as the unblock that
     existed while nothing called it. */
  const batch = bodyOf('fetchScheduledPerWeekFor')
  /* Pinned to 'data', the rows it actually read. Without that,
     foldAssignments([]) satisfied the check and the batch returned an
     empty map for everybody. */
  ok(/return foldAssignments\(data\b/.test(batch),
    'the batch folds the rows it actually read, not a literal')
  ok(!/return out\s*\n\}/.test(batch), 'and does not quietly hand back an empty map')
  const single = bodyOf('fetchScheduledPerWeek')
  ok(/return scheduledFrom\(/.test(single), 'and the single lookup uses the tested rule too')
}

console.log('\nThe progress screen actually asks\n')
{
  const page = read('app/studio/progress/page.tsx')
  ok(/import \{ fetchScheduledPerWeek \} from '@\/lib\/scheduled-training'/.test(page),
    'the lookup is imported')
  /* Pinned to the CALL, not the identifier: a check matching the bare name
     passes on the import line. Same trap as blockMember in December. */
  ok(/fetchScheduledPerWeek\(id\)/.test(page), 'and called with the signed-in client')
  ok(/loadWeeklyReportInput\(id, thisWeek, scheduled\)/.test(page),
    'and what it returns is what the report is built from')
  ok(!/loadWeeklyReportInput\(id, thisWeek, null\)/.test(page),
    'and the hardcoded null is gone')
  /* A thrown lookup must not take the whole report down with it. */
  ok(/\.catch\(\(\) => null\)/.test(page), 'and a failed lookup degrades to no denominator')
}

console.log(`\n${failed === 0 ? `All ${passed} checks passed.` : `${failed} CHECKS FAILED`}\n`)
process.exit(failed === 0 ? 0 : 1)
