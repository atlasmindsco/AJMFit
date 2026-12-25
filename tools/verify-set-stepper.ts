/**
 * Phase 3: the active workout screen.
 *
 * Two things the redesign brief asks for that the screen did not have:
 * increment/decrement controls on the weight and rep boxes, and a live
 * reading of how far through the session the client is.
 *
 * The stepping rules are checked as behaviour, because the grid-snap rule is
 * the easy thing to get wrong -- 112 + 5 must be 115, not 117, or the
 * five-pound grid is lost the first time anybody types an odd number.
 */
import { readFileSync } from 'node:fs'
import { REP_STEP, WEIGHT_STEP_LB, stepReps, stepWeight } from '../lib/set-stepper.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}

const page = readFileSync('app/studio/programs/page.tsx', 'utf8').replace(/\r\n/g, '\n')
const count = (hay: string, needle: string) => hay.split(needle).length - 1

console.log('\nStep sizes')
ok(WEIGHT_STEP_LB === 5, 'weight steps in fives, like plates and dumbbells', String(WEIGHT_STEP_LB))
ok(REP_STEP === 1, 'reps step one at a time', String(REP_STEP))

console.log('\nWeight, on the grid')
ok(stepWeight('115', 1) === '120', '115 up is 120', stepWeight('115', 1))
ok(stepWeight('115', -1) === '110', '115 down is 110', stepWeight('115', -1))
ok(stepWeight('112', 1) === '115', '112 up snaps to 115, it does not add five', stepWeight('112', 1))
ok(stepWeight('112', -1) === '110', '112 down snaps to 110', stepWeight('112', -1))
ok(stepWeight('47.5', 1) === '50', 'a microplate weight snaps up', stepWeight('47.5', 1))
ok(stepWeight('47.5', -1) === '45', 'a microplate weight snaps down', stepWeight('47.5', -1))
ok(stepWeight('116', 1) === '120', '116 up is 120', stepWeight('116', 1))
ok(stepWeight('116', -1) === '115', '116 down is 115', stepWeight('116', -1))

console.log('\nWeight never goes negative')
ok(stepWeight('0', -1) === '0', 'zero stays zero', stepWeight('0', -1))
ok(stepWeight('5', -1) === '0', 'five down is zero', stepWeight('5', -1))
ok(stepWeight('3', -1) === '0', 'three down is zero, not minus two', stepWeight('3', -1))
ok(stepWeight('', -1) === '0', 'an empty box down is zero', stepWeight('', -1))
ok(stepWeight('', 1) === '5', 'an empty box up is one step', stepWeight('', 1))
ok(stepWeight('abc', 1) === '5', 'nonsense in the box counts as zero', stepWeight('abc', 1))

console.log('\nReps')
ok(stepReps('8', 1) === '9', 'eight up is nine', stepReps('8', 1))
ok(stepReps('8', -1) === '7', 'eight down is seven', stepReps('8', -1))
ok(stepReps('0', -1) === '0', 'zero reps stays zero', stepReps('0', -1))
ok(stepReps('', 1) === '1', 'an empty box up is one', stepReps('', 1))
ok(stepReps('8.6', 1) === '10', 'a fractional rep count is rounded first', stepReps('8.6', 1))
ok(stepReps('abc', -1) === '0', 'nonsense in the box counts as zero', stepReps('abc', -1))

console.log('\nThe buttons are wired to the boxes')
ok(/from '@\/lib\/set-stepper'/.test(page), 'the screen imports the stepper')
ok(count(page, `handleLogChange('weight', stepWeight(shownWeight, -1))`) === 1, 'one weight-down button')
ok(count(page, `handleLogChange('weight', stepWeight(shownWeight, 1))`) === 1, 'one weight-up button')
ok(count(page, `handleLogChange('reps', stepReps(shownReps, -1))`) === 1, 'one rep-down button')
ok(count(page, `handleLogChange('reps', stepReps(shownReps, 1))`) === 1, 'one rep-up button')
/* handleLogChange is the only route in, and it un-ticks the set. A stepper
   that wrote straight to the row would change a confirmed set without
   recording it. */
ok(count(page, 'stepWeight(') === 2 && count(page, 'stepReps(') === 2,
  'the steppers go through handleLogChange and nowhere else',
  `stepWeight x${count(page, 'stepWeight(')}, stepReps x${count(page, 'stepReps(')}`)

console.log('\nThe buttons are on the set being worked on, and nowhere else')
const gates = [...page.matchAll(/\{isActive && !filled && \(needsWeight \|\| !hold\) && \(/g)].map((m) => m.index ?? -1)
ok(gates.length === 1, 'exactly one stepper gate', `x${gates.length}`)
const upAt = page.indexOf('stepWeight(shownWeight, 1)')
const gated = gates.some((g) => g < upAt && upAt - g < 2000)
ok(gated, 'the stepper row sits inside an isActive && !filled gate',
  `gates at ${gates.join(', ')}, buttons at ${upAt}`)
ok(upAt > 0 && page.indexOf('Log set {si + 1}') > upAt,
  'adjust comes before log, in that order')

console.log('\nThumb-sized')
/* The whole stepper row: from its gate to the Log Set button under it. */
const gateAt = Math.max(...gates.filter((g) => g < upAt))
const block = page.slice(gateAt, page.indexOf('Log set {si + 1}'))
ok(count(block, 'h-tap rounded-control') === 4, 'all four buttons are a full tap target tall',
  String(count(block, 'h-tap rounded-control')))
ok(!/h-(?:8|9|10|11)\b/.test(block), 'no button is shorter than a tap target')
/* Four equal buttons across the card, NOT columns aligned to the boxes
   above. Half of the rep column is 40px on a 375px screen, which is under the
   44px the redesign brief asks for, and it also meant a bare "+" whose meaning
   came only from which column it sat in. */
ok(/<div className="flex gap-1\.5 mt-1\.5 px-1">/.test(block),
  'the stepper row is one flex row of equal buttons')
ok(count(block, 'flex-1 h-tap rounded-control') === 4,
  'each button takes an equal share of the full card width',
  String(count(block, 'flex-1 h-tap rounded-control')))
ok(count(block, 'whitespace-nowrap') === 4, 'no button label wraps to a second line')

console.log('\nEach button says what it does')
ok(/&minus;\{WEIGHT_STEP_LB\} lb/.test(block) && /\+\{WEIGHT_STEP_LB\} lb/.test(block),
  'the weight buttons name the step in pounds')
ok(/&minus;\{REP_STEP\} rep/.test(block) && /\+\{REP_STEP\} rep/.test(block),
  'the rep buttons name the step in reps')

console.log('\nA hold is not stepped a second at a time')
ok(/\{!hold && \(/.test(block),
  'the rep stepper is withheld on a timed hold, where the presets are the control')
ok(/\{needsWeight && \(/.test(block),
  'the weight stepper is withheld where there is no load to change')

console.log('\nOne count, shared')
ok(count(page, 'const sessionProgress =') === 1, 'progress is derived once')
ok(count(page, 'tallySession()') >= 2 && /sessionProgress = view === 'workout' && selectedDay !== null \? tallySession\(\)/.test(page),
  'the bar counts with the same function as the end-of-session prompt')
ok(count(page, 'planned += plannedSetsFor') === 1,
  'there is only one place that decides what counts as a planned set',
  String(count(page, 'planned += plannedSetsFor')))
ok(count(page, 'sessionProgress.logged / sessionProgress.planned') === 1,
  'the bar fill is computed once')

console.log('\nThe bar says how much is left')
ok(/\$\{sessionProgress\.logged\} of \$\{sessionProgress\.planned\} sets/.test(page),
  'the pinned bar reads "N of M sets"')
ok(/sessionProgress\.planned > 0\s*\?[\s\S]{0,160}: 'Training'/.test(page),
  'it falls back to "Training" on a day with nothing countable, not "0 of 0 sets"')
const fillAt = page.indexOf('sessionProgress.logged / sessionProgress.planned')
const guardAt = page.lastIndexOf('{sessionProgress.planned > 0 && (', fillAt)
ok(guardAt > 0 && fillAt - guardAt < 900,
  'nothing divides by planned without checking it is above zero first')
ok(/Math\.min\(100, Math\.round\(\(sessionProgress\.logged \/ sessionProgress\.planned\) \* 100\)\)/.test(page),
  'the fill is capped at 100%, so an extra set cannot overrun the bar')

console.log('\nThe fill does not clip anything')
ok(!/rounded-card bg-surface-overlay\/95 backdrop-blur[^"]*overflow-hidden/.test(page),
  'the pinned bar itself is not overflow-hidden')
ok(/absolute left-3 right-3 bottom-1 h-\[3px\]/.test(page),
  'the fill is inset from the rounded corners instead')

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
