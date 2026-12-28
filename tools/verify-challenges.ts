/**
 * A challenge cannot be built on a metric the brief forbids.
 *
 * THE LIST IS NOT ADVISORY. "Never rank members by: Lowest calorie
 * consumption; Fastest weight loss; Lowest body weight; Longest workout
 * duration; Excessive training volume; Ignoring scheduled rest days." Every
 * one of those is an obvious, tempting challenge to run in a fitness app --
 * "who can lose the most this month" writes itself -- so the allowed goals
 * are a CHECK constraint in the database and an allowlist in pure code, and
 * this file tests both. A rule that lives only in a dropdown is one insert
 * away from being gone.
 *
 * BOTH GOALS MEASURE YOU AGAINST YOUR OWN PLAN, which is where the
 * leaderboard went on 27 December and for the same reason: a member
 * training three days a week can finish a challenge as completely as one
 * training six, and nobody gains by training through a rest day.
 *
 * NOT A BADGE ECONOMY. The brief asks for "achievement badges" and
 * lib/milestones.ts says, deliberately, "No points, no badges". The
 * existing principle wins: what is recorded is whether somebody COMPLETED
 * the challenge, derived from real sessions, with no points balance and
 * nothing cosmetic to collect.
 *
 * WHAT THIS FILE CAUGHT. weeksTrained was counted in calendar weeks while
 * weeksTotal was counted as window-length-over-seven, so a challenge not
 * starting on a Monday produced "5 of 4 weeks". The cap kept the percentage
 * honest and nothing scored wrongly -- but it would have been printed.
 */
import { readFileSync } from 'node:fs'
import {
  progressOf,
  hasCompleted,
  weeksBetween,
  weekIndexOf,
  daysBetween,
  scheduledOver,
  phaseOf,
  isGoalType,
  isVisibleToMembers,
  GOAL_TYPES,
  FORBIDDEN_METRICS,
  MAX_GOAL_PERCENT,
  MIN_WINDOW_DAYS,
} from '../lib/challenges.ts'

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
    .replace(/^[ \t]*--.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

const pc = (g: number) => ({ goalType: 'plan_completion' as const, goalPercent: g })
const wc = { goalType: 'weekly_consistency' as const, goalPercent: null }
const S = (completed: number, scheduled: number, weeksTrained = 0, weeksTotal = 0) => ({
  completed,
  scheduled,
  weeksTrained,
  weeksTotal,
})

console.log('\nA forbidden metric is not a goal, in code or in the database\n')
{
  ok(GOAL_TYPES.length === 2, 'there are exactly two goals', GOAL_TYPES.join(', '))
  ok(FORBIDDEN_METRICS.length >= 6, 'and the forbidden list is populated (anti-vacuous)',
    String(FORBIDDEN_METRICS.length))
  for (const m of FORBIDDEN_METRICS) ok(!isGoalType(m), `  ${m} is not a goal`)
  for (const m of ['', 'anything', 'PLAN_COMPLETION', 'plan_completion ']) {
    ok(!isGoalType(m), `  ${JSON.stringify(m)} is not a goal`)
  }
  for (const g of GOAL_TYPES) ok(isGoalType(g), `  ${g} is`)

  const mig = read('supabase/migrations/20261228_community_challenges.sql')
  ok(
    /goal_type text not null check \(goal_type in \('plan_completion', 'weekly_consistency'\)\)/.test(mig),
    'the DATABASE refuses any other goal, which is the layer that matters',
  )
  for (const m of FORBIDDEN_METRICS) {
    /* A forbidden metric must not appear as a storable value. It may appear
       in the header comment explaining why -- hence blankComments above. */
    ok(!new RegExp(`'${m}'`).test(mig), `  '${m}' is nowhere in the schema as a value`)
  }
  ok(/goal_percent is null or goal_percent between 1 and 100/.test(mig),
    'and more than your whole plan cannot be asked for')
  ok(/check \(ends_on - starts_on >= 6\)/.test(mig), 'a window is at least a week')
  ok(/check \(ends_on >= starts_on\)/.test(mig), 'and cannot end before it starts')
}

console.log('\nProgress is a share of your OWN plan, capped\n')
{
  ok(progressOf(pc(80), S(4, 4)) === 100, '4 of 4 is 100%')
  ok(progressOf(pc(80), S(3, 4)) === 75, '3 of 4 is 75%')
  /* The cap is the anti-volume rule: without it the way to lead is to train
     more than you were asked to. */
  ok(progressOf(pc(80), S(99, 4)) === MAX_GOAL_PERCENT, 'and training double your plan is still 100%',
    String(progressOf(pc(80), S(99, 4))))
  ok(progressOf(pc(80), S(1, 0)) === 0, 'nothing scheduled is 0, not infinity')
  ok(progressOf(pc(80), S(0, 4)) === 0, 'nothing done is 0')
  ok(Number.isFinite(progressOf(pc(80), S(NaN, 4))), 'a broken count does not produce NaN')
  ok(progressOf(pc(80), S(NaN, 4)) === 0, '  it produces 0')
  ok(progressOf(pc(80), S(4, NaN)) === 0, '  either way round')

  ok(progressOf(wc, S(0, 0, 4, 4)) === 100, 'every week is 100%')
  ok(progressOf(wc, S(0, 0, 3, 4)) === 75, 'three of four is 75%')
  ok(progressOf(wc, S(0, 0, 9, 4)) === 100, 'and more weeks than exist is still 100%')
  ok(progressOf(wc, S(0, 0, 1, 0)) === 0, 'a zero-week window is 0, not infinity')
}

console.log('\nFinishing means finishing\n')
{
  ok(hasCompleted(pc(80), S(4, 5)) === true, '4 of 5 clears an 80% target')
  ok(hasCompleted(pc(80), S(3, 5)) === false, '3 of 5 does not')
  ok(hasCompleted(pc(100), S(4, 4)) === true, 'a 100% target is clearable')
  /* A target above 100 is unreachable through the database, which caps it,
     but hasCompleted is pure and anybody may call it. Without the ceiling
     a 150% target could never be cleared by somebody who had finished
     every session they were given -- a challenge impossible to complete by
     following your plan exactly, which is the anti-volume rule inverted. */
  ok(hasCompleted(pc(150), S(4, 4)) === true, 'and so is an impossible one, by doing your whole plan')
  ok(hasCompleted(pc(MAX_GOAL_PERCENT + 1), S(99, 4)) === true, '  however it is overshot')
  ok(hasCompleted(pc(80), S(0, 0)) === false, 'and nobody finishes with no plan')
  /* A missing target must never read as finished. */
  ok(hasCompleted({ goalType: 'plan_completion', goalPercent: null }, S(9, 1)) === false,
    'a challenge with no target is never finished')
  ok(hasCompleted({ goalType: 'plan_completion', goalPercent: 0 }, S(0, 4)) === false,
    'nor one with a zero target')
  /* "Train every week" is every week, not most of them. */
  ok(hasCompleted(wc, S(0, 0, 4, 4)) === true, 'every week finishes it')
  ok(hasCompleted(wc, S(0, 0, 3, 4)) === false, 'and most weeks does not')
}

console.log('\nWeeks are counted the same way on both sides\n')
{
  /* The bug: calendar weeks on one side, days-over-seven on the other. */
  ok(weeksBetween('2026-12-01', '2026-12-28') === 4, 'a 28-day window is 4 weeks')
  ok(weeksBetween('2026-12-05', '2027-01-01') === 4, 'however it is aligned',
    String(weeksBetween('2026-12-05', '2027-01-01')))
  ok(weeksBetween('2026-12-28', '2027-01-03') === 1, 'a 7-day window is 1 week')
  ok(weeksBetween('2027-01-03', '2026-12-28') === 0, 'and a backwards window is 0')

  for (const [from, to] of [
    ['2026-12-01', '2026-12-28'],
    ['2026-12-05', '2027-01-01'],
    ['2026-12-28', '2027-01-03'],
    ['2026-11-30', '2026-12-27'],
  ]) {
    const total = weeksBetween(from, to)
    const days = daysBetween(from, to)
    /* Every day in the window must land in a block the total covers. This
       is the invariant the old pairing broke. */
    let worst = -1
    for (let i = 0; i < days; i++) {
      const d = new Date(Date.parse(from + 'T00:00:00Z') + i * 86400000).toISOString().slice(0, 10)
      const idx = weekIndexOf(from, d, to)
      if (idx != null && idx > worst) worst = idx
    }
    ok(worst + 1 === total, `  ${from} to ${to}: the highest week reached is the total`,
      `highest ${worst + 1}, total ${total}`)
  }
  ok(weekIndexOf('2026-12-01', '2026-11-30') === null, 'a session before the start counts for nothing')
  ok(weekIndexOf('2026-12-01', '2026-12-29', '2026-12-28') === null, 'and one after the end does too')
  ok(weekIndexOf('2026-12-01', '2026-12-01') === 0, 'the first day is week 0')
  ok(weekIndexOf('2026-12-01', '2026-12-07') === 0, 'and so is the seventh')
  ok(weekIndexOf('2026-12-01', '2026-12-08') === 1, 'the eighth is week 1')
}

console.log('\nNobody is measured against a plan they were never given\n')
{
  ok(scheduledOver(4, '2026-12-28', '2027-01-24') === 16, '4 a week over 28 days is 16')
  /* Pro-rated by days. Rounding up to whole weeks would set a target
     nobody was prescribed, which on a share-of-your-plan goal quietly
     becomes "train more than your plan to pass". */
  ok(scheduledOver(4, '2026-12-28', '2027-01-06') === 6, 'a 10-day window is 6, not 8',
    String(scheduledOver(4, '2026-12-28', '2027-01-06')))
  /* Five of eighteen members have no target. A default of three a week
     would mark them failed against a plan nobody gave them. */
  ok(scheduledOver(null, '2026-12-28', '2027-01-24') === null, 'no live program is null, never a guess')
  ok(scheduledOver(undefined, '2026-12-28', '2027-01-24') === null, '  undefined too')
  ok(scheduledOver(0, '2026-12-28', '2027-01-24') === null, '  and zero is not a plan')
  ok(scheduledOver(-3, '2026-12-28', '2027-01-24') === null, '  nor a negative one')
  ok(scheduledOver(4, '2027-01-24', '2026-12-28') === null, 'a backwards window is null')
}

console.log('\nTiming is read from a date, never from a clock\n')
{
  ok(phaseOf({ startsOn: '2027-01-01', endsOn: '2027-01-28' }, '2026-12-28') === 'upcoming', 'before it starts')
  ok(phaseOf({ startsOn: '2026-12-01', endsOn: '2026-12-28' }, '2026-12-28') === 'running', 'the last day still runs')
  ok(phaseOf({ startsOn: '2026-12-01', endsOn: '2026-12-27' }, '2026-12-28') === 'finished', 'the day after is finished')
  ok(phaseOf({ startsOn: '2026-12-01', endsOn: '2026-12-28' }, '2026-12-01') === 'running', 'and the first day runs')

  const lib = read('lib/challenges.ts')
  /* On the server a clock is UTC and says tomorrow after 7pm in New York. */
  ok(!/new Date\(\)/.test(lib), 'the rules never read a clock')
  const route = read('app/api/community/challenges/route.ts')
  ok(/localDateFor\(DEFAULT_TIMEZONE\)/.test(route), 'the route asks for the local date')
  ok(!/new Date\(\)/.test(route), 'and never for the server clock')
}

console.log('\nNothing a member sends can move a number\n')
{
  const route = read('app/api/community/challenges/route.ts')
  /* "Never trust client-generated leaderboard scores or achievement
     calculations." */
  ok(/progressOf\(shaped, standing\)/.test(route), 'the server computes progress')
  ok(/hasCompleted\(shaped, standing\)/.test(route), 'and completion')
  const post = route.slice(route.indexOf('export async function POST'))
  ok(post.length > 400, 'found the write path to inspect', String(post.length))
  /* The only two things a member may send. */
  ok(!/progress|completed:|goal_percent|goal_type/.test(post),
    'and the write path touches no score, goal or completion')
  ok(/user_id: me/.test(post), 'a join is written for the AUTHENTICATED caller')
  ok(!/body\.userId|body\.user_id/.test(post), 'never for a user named in the body')
  ok(/readJsonBody\(request\)/.test(post), 'the body is size-capped')

  ok(/\.eq\('workout_sets\.is_warmup', false\)/.test(route), 'warm-ups do not count')
  ok(/\.not\('ended_at', 'is', null\)/.test(route), 'nor unfinished sessions')
  ok(/workout_sets!inner\(id\)/.test(route), 'nor sessions with no sets in them')
  ok(/if \(wErr\) return/.test(route), 'and a failed read is 503, never a silent zero')
}

console.log('\nA draft is invisible, and only the trainer writes one\n')
{
  ok(isVisibleToMembers({ publishedAt: null }) === false, 'an unpublished challenge is hidden')
  ok(isVisibleToMembers({ publishedAt: '2026-12-28T00:00:00Z' }) === true, 'a published one is not')

  const mig = read('supabase/migrations/20261228_community_challenges.sql')
  ok(/using \(published_at is not null or public\.is_trainer\(\)\)/.test(mig),
    'the read policy hides a draft from members')
  ok(/for all using \(public\.is_trainer\(\)\) with check \(public\.is_trainer\(\)\)/.test(mig),
    'and only the trainer writes a challenge')
  ok(/alter table public\.community_challenges enable row level security/.test(mig), 'RLS is on')
  ok(/alter table public\.challenge_participants enable row level security/.test(mig), '  on both tables')
  ok(/primary key \(challenge_id, user_id\)/.test(mig), 'and joining twice is impossible')

  const route = read('app/api/community/challenges/route.ts')
  ok(/\.not\('published_at', 'is', null\)/.test(route), 'the member route asks only for published ones')
  /* Pinned to the POST body, not the file. A whole-file check passed while
     the join path's own guard was deleted, because the GET path's copy
     satisfied it -- the same trap that let a guard vanish from one lookup
     in December. RLS would still refuse to return a draft row, so this is
     the second layer; a second layer that can be removed unnoticed is not
     one. */
  /* The CALL, not the name. "isVisibleToMembers" appears on the import
     line, which sits in this same slice, so the filter could be replaced
     with `true` and the check still passed. The import trap, for the third
     time in this codebase. */
  ok(
    route.includes('isVisibleToMembers({ publishedAt: r.published_at })'),
    'and checks again in code on the read path',
    'the import line alone proves nothing',
  )
  /* includes, not a regex: this check first went in through a shell that
     ate its backslashes, leaving bare ( and { as metacharacters and a
     pattern that could never match. A plain substring has nothing to
     escape. */
  ok(
    route
      .slice(route.indexOf('export async function POST'))
      .includes('isVisibleToMembers({ publishedAt: (c as ChallengeRow).published_at })'),
    '  and again before letting anybody join one',
  )

  const adminRoute = read('app/api/admin/challenges/route.ts')
  ok(/isTrainer\(auth\?\.user, roleOf\(auth\?\.user\)\)/.test(adminRoute), 'the admin route is trainer-gated')
  ok((adminRoute.match(/isTrainer\(/g) ?? []).length === 2, '  on both GET and POST',
    String((adminRoute.match(/isTrainer\(/g) ?? []).length))
  ok(/published_at: null/.test(adminRoute), 'and a new challenge is created as a draft')
  ok(/MIN_WINDOW_DAYS/.test(adminRoute) && /MAX_GOAL_PERCENT/.test(adminRoute),
    'the window and target limits are shared with the rules, not retyped')
}

console.log('\nThe screens say what is true\n')
{
  const page = read('app/studio/community/page.tsx')
  /* An empty card on a screen that already has three untaken opt-ins reads
     as a broken app rather than an invitation. */
  ok(/challengesKnown && challenges\.length > 0/.test(page), 'no challenges means no card at all')
  /* Kept short on purpose: a caption is 13px and a sentence never sits
     there. This read 'Measured against your own plan, not against anybody
     else', nine words, and verify-readable-mobile.ts refused it. */
  ok(/Against your own plan/.test(page), 'and the card says what it measures')
  ok(/cannot be measured for you/.test(page),
    'somebody with no program is told so, not shown "0 of 0"')
  ok(!/\{i \+ 1\}/.test(page.slice(page.indexOf('Challenges'), page.indexOf('Leaderboard'))),
    'the challenge card ranks nobody')

  const admin = read('components/admin/ChallengeAdmin.tsx')
  ok(/This saves as a draft/.test(admin), 'the form says a new challenge is a draft')
  ok(/people joined|person joined/.test(admin), 'and shows who is in one before it is retired')
  for (const m of FORBIDDEN_METRICS) ok(!new RegExp(`'${m}'`).test(admin), `  '${m}' is not an option`)
}

console.log(`\n${failed === 0 ? `All ${passed} checks passed.` : `${failed} CHECKS FAILED`}\n`)
process.exit(failed === 0 ? 0 : 1)
