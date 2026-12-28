/**
 * Today's plan says what to do, and never how well it is going.
 *
 * Step 6 of the coaching brief. The three rules that matter most, each of
 * which this caught or would have caught:
 *
 *   - It never invents a training step for a client with no program. Five of
 *     eighteen have none, and lib/attention.ts already says so.
 *   - It never reports how much anybody has eaten. The brief is explicit that
 *     an incomplete food log is not confirmed consumption, so the eating step
 *     is a yes-or-no about logging.
 *   - The headline cannot contradict the list under it. It read "Today, done"
 *     above two outstanding steps until this was written.
 *
 * And the ranking bug worth remembering: with drink above check_in and the
 * list capped at four, a coached client's weekly check-in -- the one item a
 * human actually reads -- fell off the bottom in favour of a water nudge. Total
 * water logged by anybody in this database, ever, is 0 oz.
 */
import { readFileSync } from 'node:fs'
import { gamePlan, planHeadline, stepsLeft, MAX_STEPS, type PlanInput } from '../lib/game-plan.ts'
import { WATER_GOAL_OZ } from '../lib/nutrition-goals.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  \u2713 ${label}${extra ? '  \u2014 ' + extra : ''}`) }
  else { failed++; console.log(`  \u2716 ${label}${extra ? '  \u2014 ' + extra : ''}`) }
}
const blankComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
     .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

const B: PlanInput = {
  hasProgram: true, restDay: false, nextLabel: null, trainedToday: false,
  readinessAnswered: false, foodLoggedToday: false, waterOz: 0,
  waterGoalOz: WATER_GOAL_OZ, coached: false, checkInDoneThisWeek: null,
}
const kinds = (i: PlanInput) => gamePlan(i).map((s) => s.kind)
const find = (i: PlanInput, k: string) => gamePlan(i).find((s) => s.kind === k)

console.log('\nIt gives a plan at all')
/* ANTI-VACUOUS. Everything below describes what the plan does NOT do, which
   is worthless if it does nothing. */
ok(gamePlan(B).length >= 3, 'an ordinary training day produces a plan', `${gamePlan(B).length} steps`)
ok(gamePlan({ ...B, coached: true, checkInDoneThisWeek: false }).length === MAX_STEPS,
  'and a coached one fills it', `${MAX_STEPS} steps`)

console.log('\nIt never invents a training step')
for (const [label, i] of [
  ['with no program', { ...B, hasProgram: false }],
  ['with no program on what would be a rest day', { ...B, hasProgram: false, restDay: true, nextLabel: 'tomorrow' }],
] as const) {
  const k = kinds(i)
  ok(!k.includes('train') && !k.includes('rest'), `no training or rest step ${label}`, k.join(', ') || 'none')
  ok(!k.includes('readiness'), `and no readiness step ${label}`)
}
ok(gamePlan({ ...B, hasProgram: false, foodLoggedToday: null, waterOz: null }).length === 0,
  'and nothing at all when there is nothing to say')

console.log('\nA rest day is done, not missed')
const rest = find({ ...B, restDay: true, nextLabel: 'tomorrow' }, 'rest')
ok(!!rest, 'a rest day produces a rest step')
ok(rest?.done === true, 'and it is already done -- resting is following the plan')
ok(!kinds({ ...B, restDay: true }).includes('train'), 'with no competing train step')
ok((rest?.detail ?? '').includes('tomorrow'), 'and it names the next session when it can', rest?.detail ?? '')
ok(find({ ...B, restDay: true, nextLabel: null }, 'rest')?.detail === null,
  'and says nothing when it cannot')

console.log('\nTraining ticks off')
ok(find(B, 'train')?.done === false, 'an untrained day is not done')
ok(find({ ...B, trainedToday: true }, 'train')?.done === true, 'a trained one is')
ok(find({ ...B, trainedToday: true }, 'train')?.detail === null, 'and stops nagging once done')

console.log('\nThe readiness check is optional, and only before training')
ok(find(B, 'readiness')?.optional === true, 'it is marked optional, as the brief requires')
ok(!kinds({ ...B, readinessAnswered: true }).includes('readiness'), 'it goes away once answered')
ok(!kinds({ ...B, trainedToday: true }).includes('readiness'), 'and is not asked after the session')
ok(!kinds({ ...B, restDay: true }).includes('readiness'), 'nor on a rest day')
/*
 * AND IT IS NOT COUNTED AS OUTSTANDING. The first version of this asserted
 * stepsLeft === 0 on a finished day, which can never contain an optional step:
 * readiness only appears when the session is still undone, and then the
 * session is outstanding too. So the assertion could never fail, and dropping
 * the !s.optional filter went unnoticed. Count it directly instead.
 */
const fresh = gamePlan(B)
const freshOptional = fresh.filter((s) => s.optional && !s.done).length
const freshUndone = fresh.filter((s) => !s.done).length
ok(freshOptional === 1, 'a fresh training day carries exactly one optional step', String(freshOptional))
ok(stepsLeft(fresh) === freshUndone - freshOptional,
  'and stepsLeft leaves it out of the count', `${stepsLeft(fresh)} of ${freshUndone} undone`)

console.log('\nIt never reports how much anybody has eaten')
const eat = find(B, 'eat')
ok(!!eat, 'there is an eating step')
ok(!/\d/.test(`${eat?.title} ${eat?.detail ?? ''}`), 'and it quotes no figure at all',
  `${eat?.title} / ${eat?.detail}`)
ok(!/calorie|kcal|protein|gram|\bg\b|target/i.test(`${eat?.title} ${eat?.detail ?? ''}`),
  'and names no macro or target')
ok(find({ ...B, foodLoggedToday: true }, 'eat')?.done === true, 'logging anything ticks it')
ok(!kinds({ ...B, foodLoggedToday: null }).includes('eat'),
  'and an unread log offers no step -- absence is not an empty plate')

console.log('\nWater, and what outranks it')
ok(!kinds({ ...B, waterOz: null }).includes('drink'), 'an unread water figure offers no step')
ok(find({ ...B, waterOz: WATER_GOAL_OZ }, 'drink')?.done === true, 'meeting the goal ticks it')
ok(find({ ...B, waterOz: WATER_GOAL_OZ + 50 }, 'drink')?.done === true, 'and so does beating it')
/* THE RANKING BUG. check_in must come before drink, or it is cut by the cap. */
const coached = gamePlan({ ...B, coached: true, checkInDoneThisWeek: false, trainedToday: true, foodLoggedToday: true })
ok(coached.map((s) => s.kind).includes('check_in'),
  'a coached client with an outstanding check-in always sees it', coached.map((s) => s.kind).join(' > '))
const ci = coached.findIndex((s) => s.kind === 'check_in')
const dr = coached.findIndex((s) => s.kind === 'drink')
ok(ci >= 0 && (dr === -1 || ci < dr), 'and it sits above the water nudge, never below it')
ok(!kinds({ ...B, coached: true, checkInDoneThisWeek: true }).includes('check_in'), 'a done check-in is not repeated')
ok(!kinds({ ...B, coached: false, checkInDoneThisWeek: false }).includes('check_in'),
  'and a self-guided client is never asked for one')

console.log('\nIt stays short, and in a fixed order')
const everything: PlanInput = { ...B, coached: true, checkInDoneThisWeek: false }
ok(gamePlan(everything).length <= MAX_STEPS, `never more than ${MAX_STEPS} steps`, `${gamePlan(everything).length}`)
ok(MAX_STEPS <= 4, 'and the ceiling itself stays low', String(MAX_STEPS))
const ranks = gamePlan(everything).map((s) => s.rank)
ok(ranks.every((r, n) => n === 0 || ranks[n - 1] <= r), 'the list is sorted by rank', ranks.join(' '))
/* The order must not depend on the input, only on the kind. */
const a1 = gamePlan({ ...everything, waterOz: 10 }).map((s) => s.kind).join(',')
const a2 = gamePlan({ ...everything, waterOz: 90 }).map((s) => s.kind).join(',')
ok(a1 === a2, 'and does not reorder itself when a figure changes', a1)
/* Compared on the whole step, not just the kind: every kind currently has its
   own rank, so a tiebreak added below rank would never show up in the kinds
   alone. */
const full = (w: number) => JSON.stringify(gamePlan({ ...everything, waterOz: w }).map((s) => [s.kind, s.rank, s.done]))
ok(full(10) === full(90), 'and the whole list is identical, not merely the kinds')

console.log('\nThe headline cannot contradict the list')
const halfDone = { ...B, coached: true, checkInDoneThisWeek: false, trainedToday: true, foodLoggedToday: true }
ok(planHeadline(halfDone, gamePlan(halfDone)) !== 'Today, done',
  'it does not claim the day is done while steps remain', planHeadline(halfDone, gamePlan(halfDone)))
const allDone = { ...B, trainedToday: true, foodLoggedToday: true, waterOz: WATER_GOAL_OZ, readinessAnswered: true }
ok(planHeadline(allDone, gamePlan(allDone)) === 'Today, done', 'and does say so when it is',
  planHeadline(allDone, gamePlan(allDone)))
ok(planHeadline({ ...B, restDay: true }, gamePlan({ ...B, restDay: true })) === 'Rest day', 'a rest day says so')
ok(planHeadline({ ...B, hasProgram: false, restDay: true }, []) === 'Today',
  'but never on a day it has no program to call restful')
ok(!/\d/.test(planHeadline(halfDone, gamePlan(halfDone))), 'and the headline carries no statistic')

console.log('\nNo step shouts, and none is a sentence at caption size')
for (const s of gamePlan(everything)) {
  ok(!/!/.test(`${s.title} ${s.detail ?? ''}`), `"${s.title}" uses no exclamation mark`)
  const d = s.detail ?? ''
  const words = d.trim().split(/\s+/).filter(Boolean).length
  /* The rule tools/verify-readable-mobile.ts enforces: 16+ chars AND
     (6+ words OR a '. ') is a sentence, and a sentence may not be set at
     caption size, which is where these details render. */
  ok(!(d.length >= 16 && (words >= 6 || d.includes('. '))), `and its detail is a fragment, not a sentence`, d || '(none)')
}

console.log('\nThe water goal has exactly one definition')
const goals = read('lib/nutrition-goals.ts')
ok((goals.match(/export const WATER_GOAL_OZ/g) ?? []).length === 1, 'declared once in lib/nutrition-goals.ts')
const today = read('app/studio/page.tsx')
const food = read('app/studio/nutrition/page.tsx')
ok(!/const WATER_GOAL_OZ\s*=/.test(food), 'the Food screen no longer keeps its own copy')
ok(!/\/ 100 oz/.test(today), 'and Today no longer hard-codes the figure in its label')
ok(!/\(\(waterOz \?\? 0\) \/ 100\)/.test(today), 'nor in its bar')
ok(today.includes('WATER_GOAL_OZ'), 'both read the shared constant')
ok(food.includes('WATER_GOAL_OZ'))

console.log('\nToday actually mounts it')
const mountAt = today.indexOf('<GamePlan')
ok(mountAt > 0, 'the plan is rendered on Today')
const mount = mountAt > 0 ? today.slice(mountAt, today.indexOf('/>', mountAt)) : ''
ok(mount.length > 200 && mount.length < 1600, 'and its props can be read on their own', `${mount.length} chars`)
for (const k of ['hasProgram', 'restDay', 'trainedToday', 'readinessAnswered', 'foodLoggedToday', 'waterOz', 'coached', 'checkInDoneThisWeek']) {
  ok(mount.includes(k), `  it is given ${k}`)
}
ok(mount.includes('fuel ? fuel.kcal > 0 : null'),
  'and the food read stays a boolean, with null when nothing was read')
/* Above the session card it points at, below the attention stack, which is
   news rather than routine. */
const sessionAt = today.indexOf('motion.div custom={0}')
const stackAt = today.indexOf('<AttentionStack')
ok(stackAt > 0 && mountAt > stackAt, 'below the attention stack')
ok(sessionAt > 0 && mountAt < sessionAt, 'and above the session card')

const plan = read('lib/game-plan.ts')
ok(!/from '@\/lib/.test(plan) && !/^import /m.test(plan),
  'and lib/game-plan.ts imports nothing, so this file can drive it')

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED (${passed} passed).`)
process.exit(failed === 0 ? 0 : 1)
