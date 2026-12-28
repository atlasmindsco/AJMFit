/**
 * Milestones reaching the community without lying, repeating, or exposing a
 * body measurement.
 *
 * WHAT WAS ALREADY HERE. lib/milestones.ts has existed for weeks, derived
 * from real training, and its own header says it is deliberately not
 * gamified. The Progress screen shows it. What did not exist was any way
 * for a milestone to reach the feed -- and community_profiles had an
 * auto_share_achievements column, defaulting to false, that the library
 * read and wrote while NOTHING set it and NOTHING acted on it. A dead
 * setting is the same false-promise shape as the unblock function that
 * existed in December while nothing called it.
 *
 * THE FOUR RULES, each from the brief, each invisible in a diff when wrong:
 *
 *   1. Body data never leaves. "20 lbs down" is a body measurement and a
 *      member ticking "share my achievements" has not authorised the feed
 *      to announce their weight.
 *   2. A streak announces at thresholds, not weekly. milestones() keys a
 *      streak by its length, so without a tier list a member on a run posts
 *      every Monday -- the notification fatigue the brief asks to prevent.
 *   3. Opting in does not narrate your history. One member has six
 *      shareable milestones and a fourteen-week streak.
 *   4. Nothing posts twice. Milestones are DERIVED and recomputed on every
 *      load, so without a ledger an auto-share reposts on every page view.
 *      The primary key on community_achievements is the real guarantee;
 *      application checks are the convenience.
 */
import { readFileSync } from 'node:fs'
import {
  isShareable,
  pendingShares,
  postFor,
  shareableKeys,
  STREAK_TIERS,
  MAX_PER_POST,
  PRIVATE_KEY_PREFIXES,
} from '../lib/achievements.ts'
import { milestones } from '../lib/milestones.ts'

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
const M = (key: string) => ({ key, label: key, detail: 'd' })

console.log('\nA body measurement never reaches the feed\n')
{
  /* Generated from the real milestone builder rather than typed here, so a
     new weight tier added to milestones() is covered without anybody
     remembering to update this file. */
  const withWeight = milestones({
    workoutCount: 0,
    firstWorkoutAt: null,
    prs: [],
    weekStreak: 0,
    metrics: [
      { weight_lb: 170, recorded_on: '2026-12-20' },
      { weight_lb: 210, recorded_on: '2026-06-01' },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ] as any,
  })
  const weightKeys = withWeight.map((m) => m.key).filter((k) => k.startsWith('weight-'))
  ok(weightKeys.length >= 4, 'the builder really does produce weight milestones (anti-vacuous)',
    weightKeys.join(', '))
  for (const k of weightKeys) ok(!isShareable(k), `  ${k} is never shareable`)
  ok(shareableKeys(withWeight).length === 0, 'and none of them survives the filter',
    shareableKeys(withWeight).join(', '))
  /* Not even when the caller asks directly. */
  ok(pendingShares(withWeight.map((m) => ({ ...m })), new Set()).length === 0,
    'nor when something asks for them by hand')
  ok(PRIVATE_KEY_PREFIXES.includes('weight-'), 'weight is on the private list')
}

console.log('\nA streak announces at thresholds, not every week\n')
{
  for (const n of STREAK_TIERS) ok(isShareable(`streak-${n}`), `  ${n} weeks is worth saying`)
  for (const n of [1, 2, 3, 5, 7, 13, 14, 25, 51]) ok(!isShareable(`streak-${n}`), `  ${n} weeks is not`)
  ok(!isShareable('streak-'), 'a malformed streak key is not shareable')
}

console.log('\nAnything unrecognised is private by default\n')
{
  /* This was a denylist ending in "return true", so a milestone type added
     to lib/milestones.ts later would have been public from the day it was
     written, with nobody deciding that. */
  for (const k of ['body-fat-18', 'measurement-waist', 'photo-first', 'invented', 'weight', 'streak', 'workouts-', 'WORKOUTS-10'])
    ok(!isShareable(k), '  ' + k + ' is private until somebody says otherwise')
  ok(isShareable('first-workout') && isShareable('workouts-10') && isShareable('first-pr'),
    'and the known training milestones still pass (anti-vacuous)')
}

console.log('\nNothing is announced twice, and several become one post\n')
{
  const all = [M('first-workout'), M('workouts-10'), M('streak-4'), M('first-pr'), M('workouts-25')]
  ok(pendingShares(all, new Set()).length === MAX_PER_POST, 'at most three go out at once',
    String(pendingShares(all, new Set()).length))
  ok(pendingShares(all, new Set(all.map((m) => m.key))).length === 0, 'nothing already recorded goes again')
  ok(postFor(pendingShares(all, new Set(all.map((m) => m.key)))) === null, 'and that means no post at all')
  const one = postFor(pendingShares([M('first-workout')], new Set()))
  ok(one !== null && one.title === 'first-workout', 'one milestone is one plain title', one?.title)
  const many = postFor(pendingShares(all, new Set()))
  ok(many !== null && /and 2 more/.test(many.title), 'three milestones are ONE post, not three', many?.title)
  ok(many !== null && many.body.split('\n').length === 3, 'with each named in the body')
  /* The brief rules out optimising for engagement; a feed of hype is what
     that looks like once it is built. */
  ok(many !== null && !/!|crush|smash|amazing|beast|legend/i.test(`${many.title} ${many.body}`),
    'and it is written flatly')
}

console.log('\nThe ledger is what actually prevents a repeat\n')
{
  const mig = read('supabase/migrations/20261227_community_achievements.sql')
  ok(/primary key \(user_id, milestone_key\)/.test(mig),
    'the database refuses a second row for the same milestone')
  ok(/enable row level security/.test(mig), 'row level security is on')
  ok(/current_user_id\(\) = user_id/.test(mig), 'and a member sees only their own')
  /* set null, not cascade: deleting the post must not make the achievement
     eligible to be announced all over again. */
  ok(/post_id uuid references public\.posts\(id\) on delete set null/.test(mig),
    'deleting the post does not delete the record of it')
  ok(!/on delete cascade/.test(mig.split('post_id')[1] ?? ''), 'and definitely does not cascade')

  const store = read('lib/achievements-store.ts')
  ok(/onConflict: 'user_id,milestone_key'/.test(store), 'the writes expect a conflict and tolerate it')
  /* supabase-js RETURNS its errors. A failed read must mean "do not post". */
  ok(/if \(error \|\| !data\) return new Set/.test(store), 'a failed read of the ledger posts nothing')
  const shareAt = store.indexOf('export async function shareNewAchievements')
  const shareFn = shareAt < 0 ? '' : store.slice(shareAt)
  ok(shareFn.length > 300, 'found the share function to inspect', `${shareFn.length}`)
  ok(shareFn.indexOf('createPost') < shareFn.indexOf("from('community_achievements')"),
    'the post is written before the ledger, so a failure repeats rather than vanishes')
  ok(/catch \{/.test(shareFn), 'and a refused post is swallowed, not surfaced')
}

console.log('\nOpting in does not narrate your history\n')
{
  const profile = read('app/studio/community/profile/page.tsx')
  ok(/seedFromCurrent\(userId\)/.test(profile), 'turning it on records what is already earned')
  ok(/!sharedAtLoad/.test(profile), 'and only on the transition, not on every save')
  const store = read('lib/achievements-store.ts')
  const seedAt = store.indexOf('export async function seedSharedKeys')
  const seed = seedAt < 0 ? '' : store.slice(seedAt, store.indexOf('export', seedAt + 10))
  ok(seed.length > 200, 'found the seed to inspect', `${seed.length}`)
  ok(/post_id: null/.test(seed), 'the seed records a null post, meaning never announced')
  ok(!/createPost/.test(seed), 'and it posts nothing')
}

console.log('\nThe setting is real, and says what it does\n')
{
  const profile = read('app/studio/community/profile/page.tsx')
  ok(/autoShareAchievements: visible && autoShare/.test(profile), 'the toggle is saved')
  ok(/label="Post my milestones to the feed"/.test(profile), 'and it exists on the screen')
  const toggles = (profile.match(/<Toggle\s/g) ?? []).length
  ok(toggles === 3, 'there are three switches now', String(toggles))
  /* Going invisible must take both of the public ones with it. */
  ok(/setOnBoard\(false\)\n\s+setAutoShare\(false\)/.test(profile),
    'going invisible turns sharing off too')
  /* The leaderboard caption was left describing a monthly count of workouts
     after the ranking changed on 27 December. */
  ok(!/monthly list of workouts/.test(profile), 'the stale leaderboard wording is gone')
  ok(/not by who trains most/.test(profile), 'and it describes the real ranking')
  /* The weight promise is made IN the UI, so it has to be kept in code --
     the checks at the top of this file are what keep it. */
  ok(/weight and measurements are never posted/.test(profile), 'the screen promises weight is never posted')

  const page = read('app/studio/progress/page.tsx')
  ok(/shareNewAchievements\(id, earnedNow\)/.test(page), 'the Progress screen announces new milestones')
  ok(/!p\?\.autoShareAchievements \|\| !p\.visible \|\| p\.restrictedAt/.test(page),
    'but only when opted in, visible and not restricted')
}

console.log(`\n${failed === 0 ? `All ${passed} checks passed.` : `${failed} CHECKS FAILED`}\n`)
process.exit(failed === 0 ? 0 : 1)
