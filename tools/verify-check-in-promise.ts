/* THE REPLY WINDOW EACH PLAN SOLD, MEASURED AGAINST THE CLOCK
 *
 * Three plans are sold on a weekly check-in and a reply inside a stated
 * window: 72 hours on The Momentum, 48 on The Accelerator, 24 on The Full
 * Experience. The coach's screen is the only thing that turns those numbers
 * into a reply. If it does not escalate when a window passes, the promise is
 * a sentence on a pricing page and nothing more.
 *
 * `check_ins` has 0 rows. The whole mechanism has never run in production --
 * there is one coached client and they are on trial -- so until now nothing
 * had exercised it at all. This runs it with synthetic check-ins at each
 * plan's own boundary and reads what the coach would be shown.
 *
 * It takes the window from TIER_EXPERIENCE rather than naming 72, 48 and 24
 * here, so changing what a plan promises changes what is tested.
 *
 * WHAT IT CANNOT DO. It calls clientStatus directly. It does not press the
 * submit button, render the page, or send the email -- the studio is behind a
 * login. The database side was exercised separately, as the real signed-in
 * users, and the policy refused a Blueprint client there.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-check-in-promise.ts
 */

/* clientStatus is pure -- no database access, no async, every input passed
   in. But it imports two date helpers from lib/check-ins.ts, and THAT file
   constructs the Supabase browser client at module load, which throws
   without a URL and key. The client is built and never used by anything
   called here.

   This verifier was pushed reading those values from .env.local, with a
   try/catch for when the file is absent. CI has no .env.local, so the
   catch was reached, the values stayed undefined, and the import threw.
   96 verifiers passed on my machine and the suite failed on CI -- a check
   that only runs where it was written is not a check.

   Placeholders when the real values are missing. They are never dialled. */
const PLACEHOLDER_URL = 'http://localhost:54321'
const PLACEHOLDER_KEY = 'verifier-placeholder-never-used'
for (const [k, fallback] of [
  ['NEXT_PUBLIC_SUPABASE_URL', PLACEHOLDER_URL],
  ['NEXT_PUBLIC_SUPABASE_ANON_KEY', PLACEHOLDER_KEY],
] as const) {
  if (process.env[k]) continue
  process.env[k] = fallback
}
const { clientStatus } = await import('@/lib/client-status')
const { TIER_EXPERIENCE, isCoached } = await import('@/lib/tiers')
const { TIER_ORDER, TIER_LABELS } = await import('@/lib/stripe/catalog')
/* The Monday of the current week, the same function the app uses to key a
   check-in. See THIS_WEEK below for why a literal date was a time bomb. */
const { weekOf } = await import('@/lib/check-ins')
type Tier = (typeof TIER_ORDER)[number]

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${!cond && extra ? '  — ' + extra : ''}`)
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600000).toISOString()

/* A real check-in shape. The 1-5 scales matter: the table has CHECK
   constraints on them, and a fixture outside those ranges would be testing a
   row the database would refuse. */
/**
 * THIS USED TO BE THE LITERAL '2026-12-07', and it broke a week later.
 *
 * 7 Dec 2026 was the Monday this file was written, so "a reply clears it"
 * passed for seven days and then started reporting check_in_due forever:
 * clientStatus keys a check-in to its week, the fixture was stuck in a past
 * one, and "no check-in for this week yet" is the correct answer to a fixture
 * from last week. The suite went red on CI on Monday 14 Dec at 00:00 UTC --
 * on a commit that had nothing to do with check-ins -- and it would have
 * stayed red every day after that.
 *
 * It hid for the same reason it was written: a developer five hours behind UTC
 * sees Sunday for another five hours, so the same commit passed locally and
 * failed on CI, which is the exact failure mode the comment at the top of this
 * file already describes for the environment variables.
 *
 * Derived from the clock now, through the app's own weekOf, so the fixture is
 * always the week clientStatus is about to ask for.
 */
const THIS_WEEK = weekOf()

const checkIn = (submittedHoursAgo: number, answered: boolean) => ({
  id: 'fixture',
  user_id: 'fixture',
  week_of: THIS_WEEK,
  weight_lb: 180,
  workouts_completed: 3,
  nutrition_adherence: 4,
  energy: 4,
  hunger: null,
  sleep_quality: null,
  training_performance: null,
  win: null,
  obstacle: null,
  submitted_at: hoursAgo(submittedHoursAgo),
  coach_response: answered ? 'replied' : null,
  coach_responded_at: answered ? hoursAgo(1) : null,
})

/* Everything else deliberately healthy, so the only thing under test is the
   check-in and its reply. A missed workout or a stalled lift would raise the
   status for its own reasons and the result would prove nothing. */
const healthy = {
  lastWorkoutAt: hoursAgo(20),
  hasProgram: true,
  signedUpAt: hoursAgo(24 * 60),
  stalledLifts: [],
  painSwaps: [],
}

// ---- every coached plan, at its own boundary ---------------------------

for (const tier of TIER_ORDER) {
  if (!isCoached(tier as Tier)) continue
  const promise = TIER_EXPERIENCE[tier as Tier].responseHours
  const label = TIER_LABELS[tier as Tier]

  ok(promise !== null && promise > 0, `${label} states a reply window`, 'a coached plan with no window promises nothing measurable')
  if (!promise) continue

  /* Inside the window: the coach should still be told there is something to
     answer -- that is the job -- but it must not be reported as broken. */
  const inside = clientStatus({ ...healthy, coached: true, responseHours: promise, checkIns: [checkIn(promise - 1, false)] })
  ok(
    inside.status !== 'on_track',
    `${label}: an unanswered check-in is on the coach's list`,
    `status came back ${inside.status}, so it would not surface`,
  )
  ok(
    !/past the/.test(inside.reason),
    `${label}: and is not called late while still inside ${promise}h`,
    `at ${promise - 1}h it already says "${inside.reason}"`,
  )

  /* Past it: the reason must say so, and must name the number this plan was
     sold on rather than some other plan's. */
  const over = clientStatus({ ...healthy, coached: true, responseHours: promise, checkIns: [checkIn(promise + 2, false)] })
  ok(
    /past the/.test(over.reason),
    `${label}: past ${promise}h the coach is told the promise is broken`,
    `at ${promise + 2}h it says "${over.reason}"`,
  )
  ok(
    over.reason.includes(String(promise)),
    `${label}: and the reason names ${promise}h, this plan's own promise`,
    `says "${over.reason}"`,
  )

  /* Answered clears it, or every reply would leave a permanent mark. */
  const answered = clientStatus({ ...healthy, coached: true, responseHours: promise, checkIns: [checkIn(promise + 2, true)] })
  ok(
    answered.status === 'on_track',
    `${label}: a reply clears it`,
    `still ${answered.status}: "${answered.reason}"`,
  )
}

// ---- the self-guided plan is not judged by a promise it never made -----

for (const tier of TIER_ORDER) {
  if (isCoached(tier as Tier)) continue
  const label = TIER_LABELS[tier as Tier]
  const r = clientStatus({ ...healthy, coached: false, responseHours: null, checkIns: [] })

  ok(r.status === 'on_track', `${label}: never checking in is not a problem`, `reported ${r.status}: "${r.reason}"`)
  ok(
    !/check/i.test(r.reason),
    `${label}: and the coach is not told they are "checking in"`,
    `reads "${r.reason}" — ${label} is sold no check-in, so this describes something not in their plan`,
  )
  ok(r.status !== 'check_in_due', `${label}: is never marked check-in due`)
}

console.log(`\n(windows taken from TIER_EXPERIENCE: ${TIER_ORDER.filter((t) => isCoached(t as Tier))
  .map((t) => `${t} ${TIER_EXPERIENCE[t as Tier].responseHours}h`)
  .join(', ')})`)
console.log('(clientStatus called directly; the submit page and the email are behind a login and were not exercised)')
console.log(failed === 0 ? '\nAll check-in promise checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
