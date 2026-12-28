/**
 * Recovery may hold a load increase back. It may never cause one.
 *
 * Two things are pinned here, found on 28 December 2026.
 *
 * ONE: readiness_at was stamped whether or not anybody answered. Three rows in
 * daily_logs said "answered" with all five scales null, because the save
 * button was disabled only while saving. A record that argues against looking.
 *
 * TWO: lib/progression.ts -- the file that decides whether a lift goes up --
 * contained no mention of readiness, soreness, sleep or pain, while the
 * coaching brief lists Recovery as an input the engine must account for. A
 * client could report pain and a bad night and still be told to add weight.
 *
 * The asymmetry is the property worth defending: holding back costs one
 * session, pushing on a bad morning is how somebody gets hurt. A high score
 * must NEVER add load beyond what the sets already earned.
 */
import { readFileSync } from 'node:fs'
import { hasAnyAnswer, type ReadinessInput, type ReadinessVerdict } from '../lib/readiness.ts'
import { holdIncreaseFor } from '../lib/readiness-progression.ts'
import { nextTarget, type TargetContext } from '../lib/progression.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) {
    passed++
    console.log(`  \u2713 ${label}${extra ? '  \u2014 ' + extra : ''}`)
  } else {
    failed++
    console.log(`  \u2716 ${label}${extra ? '  \u2014 ' + extra : ''}`)
  }
}

const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

console.log('\nAn empty readiness form is not an answer')
const EMPTY: ReadinessInput = {
  sleepHours: null, sleepQuality: null, energy: null,
  soreness: null, stress: null, motivation: null, pain: null,
}
ok(hasAnyAnswer(EMPTY) === false, 'an untouched form is not an answer')
ok(hasAnyAnswer({ ...EMPTY, energy: 3 }) === true, 'one scale is')
ok(hasAnyAnswer({ ...EMPTY, pain: false }) === true, 'and so is saying nothing hurts')
ok(hasAnyAnswer({ ...EMPTY, sleepHours: 7 }) === true, 'and so is hours slept')
ok(hasAnyAnswer({ ...EMPTY, sleepHours: 0 }) === false, 'zero hours is not a night anyone had')
ok(hasAnyAnswer({ ...EMPTY, energy: 50 }) === false, 'an out-of-range scale is not an answer')
ok(hasAnyAnswer({ ...EMPTY, energy: NaN }) === false, 'nor is NaN')

console.log('\nThe write path refuses what the screen refuses')
const store = read('lib/readiness-store.ts')
ok(store.includes('if (!hasAnyAnswer(input)) return'), 'saveReadiness returns early on an empty answer')
const upsertAt = store.indexOf("from('daily_logs').upsert")
const guardAt = store.indexOf('if (!hasAnyAnswer(input)) return')
ok(guardAt > 0 && upsertAt > 0 && guardAt < upsertAt, 'and the refusal comes BEFORE the write, not after')
ok(/readiness_at: new Date\(\)\.toISOString\(\)/.test(store), 'the timestamp is still written for a real answer')
const check = read('components/studio/ReadinessCheck.tsx')
ok(check.includes('disabled={saving || !hasAnyAnswer(answers)}'), 'and the save button is off until something is answered')
/* And the card must not treat a bare row as an answered check: a daily_logs
   row can exist for water alone. This rendered "Not answered" inside the
   ANSWERED card, with the form hidden behind a Change link. */
ok(check.includes('existing !== null && hasAnyAnswer(existing)'), 'and a row with no answers is not an answered check')

console.log('\nReadiness holds an increase back')
const V = (band: 'low' | 'normal' | 'high', pain = false, shortSleep = false): ReadinessVerdict =>
  ({ kind: 'scored', score: band === 'low' ? 2 : band === 'high' ? 4.5 : 3, band, answered: 5, used: [], pain, shortSleep })
ok(holdIncreaseFor(V('low')) !== null, 'a low morning holds it')
ok(holdIncreaseFor(V('low', false, true)) !== null, 'and so does a low morning on short sleep')
ok(holdIncreaseFor(V('normal', false, false)) === null, 'an ordinary morning holds nothing')
ok(holdIncreaseFor(V('normal', true)) !== null, 'but reported pain holds it on an ordinary morning')

console.log('\nAnd it NEVER causes one')
ok(holdIncreaseFor(V('high')) === null, 'feeling good earns no extra load')
ok(holdIncreaseFor(V('high', false, true)) === null, 'nor does feeling good on short sleep')
/* THE ONE THAT MATTERS MOST. Pain is checked before the band in
   lib/readiness-progression.ts for exactly this case: somebody can sleep
   well, feel strong, and still have a shoulder that hurts. */
ok(holdIncreaseFor(V('high', true)) !== null, 'and a high score can NEVER clear a hold that pain placed')
ok(holdIncreaseFor({ kind: 'unanswered' }) === null, 'an unanswered check holds nothing')
ok(holdIncreaseFor({ kind: 'thin', answered: 2, needed: 3 }) === null, 'and neither does a part-answered one')
ok(holdIncreaseFor(null) === null, 'null holds nothing')
ok(holdIncreaseFor(undefined) === null, 'and so does undefined')

for (const [v, l] of [[V('low'), 'a low morning'], [V('normal', true), 'reported pain']] as const) {
  const h = holdIncreaseFor(v)
  ok(!!h && h.why.trim().length > 12, `${l} explains itself`, h?.why.slice(0, 44))
  ok(!!h && !/\d/.test(h.why), `and ${l} quotes no number it did not measure`)
}

console.log('\nThe engine gates the increase, and only the increase')
const base: TargetContext = { goal: 'muscle', level: 'intermediate', bodyWeightLb: 180 }
/*
 * Sessions at the top of the range, so an increase is earned.
 *
 * lowestReps IS THE FIELD THAT DECIDES IT -- sessionsAtTopOfRange reads the
 * lowest working set, not the top one, because topping the range on set one
 * and falling apart on set three has not earned anything. The first version
 * of this fixture left lowestReps off and the engine correctly answered
 * "push toward 12", which the anti-vacuous check below caught.
 */
const S = (date: string, w: number, reps: number) =>
  ({ date, topWeight: w, topReps: reps, lowestReps: reps, sets: 3, rir: null })
const earned = [S('2026-12-26', 100, 12), S('2026-12-22', 100, 12), S('2026-12-18', 100, 12)]
const free = nextTarget('Barbell Row', '8-12', base, earned)
/* ANTI-VACUOUS: there must BE an increase to withhold, or every check below
   passes by describing nothing. */
ok(free?.verdict === 'add_load', 'without a hold, an earned increase is still offered', String(free?.verdict))
ok(free?.addLoad === true && (free?.suggestedWeight ?? 0) > 100, 'and it really does ask for more weight', String(free?.suggestedWeight))

const held = nextTarget('Barbell Row', '8-12', { ...base, holdIncrease: { why: 'you told us something hurts today' } }, earned)
ok(held?.verdict === 'repeat', 'with a hold it becomes repeat, not add_load', String(held?.verdict))
ok(held?.addLoad === false, 'and nothing highlights an increase')
ok(held?.suggestedWeight === 100, 'the box prefills the weight they are already on', String(held?.suggestedWeight))
/* THE REPS TOO, and this was missing. Staying at the same weight means doing
   the reps they already proved they could do -- the top of the range. Dropping
   the prefill to the bottom would quietly turn a held session into an easier
   one, which is a change to the training nobody asked for. A line-targeted
   mutation swapped range.max for range.min here and nothing failed. */
ok(held?.suggestedReps === 12, 'and the reps they already hit, not the bottom of the range', String(held?.suggestedReps))
ok((held?.text ?? '').includes('you told us something hurts today'), 'the reason is said to the client')
ok(/\b105\b|\b102\.5\b|earned/.test(held?.text ?? ''), 'and the increase they earned is still named', (held?.text ?? '').slice(0, 56))
ok(held?.attention === false, 'a hold is not an alarm')

/* A hold must not reach any other verdict. A lift sliding backwards still
   says so; a stall still routes to Anthony. */
const sliding = [S('2026-12-26', 60, 8), S('2026-12-20', 70, 8), S('2026-12-14', 80, 8), S('2026-12-08', 90, 8)]
const slideFree = nextTarget('Barbell Row', '8-12', base, sliding)
const slideHeld = nextTarget('Barbell Row', '8-12', { ...base, holdIncrease: { why: 'x' } }, sliding)
ok(slideFree?.verdict === slideHeld?.verdict, 'a sliding lift reads the same held or free', `${slideFree?.verdict}`)
ok(slideFree?.text === slideHeld?.text, 'and says the same words')
const firstFree = nextTarget('Barbell Row', '8-12', base, [])
const firstHeld = nextTarget('Barbell Row', '8-12', { ...base, holdIncrease: { why: 'x' } }, [])
ok(firstFree?.verdict === firstHeld?.verdict, 'a first session reads the same held or free', `${firstFree?.verdict}`)
ok(firstFree?.text === firstHeld?.text, 'and says the same words')
/* Not at the top of the range: reps are still the instruction, not load. */
const mid = [S('2026-12-26', 100, 9)]
const midFree = nextTarget('Barbell Row', '8-12', base, mid)
const midHeld = nextTarget('Barbell Row', '8-12', { ...base, holdIncrease: { why: 'x' } }, mid)
ok(midFree?.verdict === midHeld?.verdict, 'mid-range advice reads the same held or free', `${midFree?.verdict}`)
ok(midFree?.text === midHeld?.text, 'and says the same words')

console.log('\nThe gate sits at the one place that asks for weight')
const prog = read('lib/progression.ts')
ok((prog.match(/verdict: 'add_load'/g) ?? []).length === 1, 'there is exactly one add_load return to gate',
  String((prog.match(/verdict: 'add_load'/g) ?? []).length))
ok((prog.match(/ctx\.holdIncrease/g) ?? []).length === 2, 'and holdIncrease is read exactly twice: the test and the reason',
  String((prog.match(/ctx\.holdIncrease/g) ?? []).length))
const gateAt = prog.indexOf('if (ctx.holdIncrease) {')
const addAt = prog.indexOf("verdict: 'add_load'")
ok(gateAt > 0 && addAt > 0 && gateAt < addAt, 'the gate is reached before the increase is returned')
ok(addAt - gateAt < 900, 'and sits immediately on it, not a screen away', `${addAt - gateAt} chars apart`)
/* lib/progression.ts imports nothing but a type, which is what lets this
   verifier drive it with invented numbers. Keep it that way. */
const progImports = (prog.match(/^import .*$/gm) ?? [])
ok(progImports.length === 1 && progImports[0].includes('import type'), 'progression.ts still imports only a type',
  progImports.join(' | ') || 'none')
const gate = read('lib/readiness-progression.ts')
ok(!/band === 'high'[\s\S]{0,120}return \{/.test(gate), 'and nothing in the gate returns a hold for a high band')

console.log('\nThe screen actually asks for it')
const page = read('app/studio/programs/page.tsx')
/*
 * THE CALL SITE, NOT THE DECLARATION. This read page.includes('holdIncrease,')
 * and passed while the argument was deleted from nextTarget, because
 * `const [holdIncrease, setHoldIncrease] = useState(...)` contains that exact
 * text. Fifth time a check in this codebase has been satisfied by a line that
 * only NAMES the thing. Slice the call and look inside it.
 */
const callAt = page.indexOf('nextTarget(')
const callEnd = page.indexOf('exerciseHist\n', callAt)
const call = callAt > 0 && callEnd > callAt ? page.slice(callAt, callEnd) : ''
ok(call.length > 150 && call.length < 900, 'the nextTarget call can be read on its own', `${call.length} chars`)
ok(call.includes('holdIncrease,'), 'and the workout screen passes holdIncrease INSIDE it')
ok(call.includes('lookup: equipLookup'), 'alongside the arguments that were already there')
ok(page.includes('fetchTodaysReadiness(id)'), 'and reads today\u2019s answers to build it')
ok(page.includes('holdIncreaseFor(scoreReadiness(r))'), 'through the one function allowed to decide it')
ok(/\.catch\(\(\) => setHoldIncrease\(null\)\)/.test(page), 'a failed read holds nothing back')
ok(/useState<\{ why: string \} \| null>\(null\)/.test(page), 'and it starts null, so an unanswered day changes nothing')

console.log(
  failed === 0
    ? `\nAll ${passed} checks passed.`
    : `\n${failed} CHECKS FAILED (${passed} passed).`,
)
process.exit(failed === 0 ? 0 : 1)
