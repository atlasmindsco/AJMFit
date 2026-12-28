/**
 * The assistant relays the progression engine. It never computes.
 *
 * Step 8 of the coaching brief: "Separate deterministic calculations and
 * validated recommendation rules from AI-generated explanations."
 *
 * Before this, the data block carried raw sets and the prompt forbade the
 * model to calculate. So "should I go up on bench?" had no answer available to
 * it that the app did not already know -- it either refused, or guessed and
 * broke the rule. It now receives nextTarget's own verdict and sentence.
 *
 * What this pins:
 *   - the verdict comes from nextTarget, not from a second opinion
 *   - an exercise with no recorded session produces NO verdict, rather than
 *     'first_time' for all twenty movements on the programme
 *   - the block names it as the APP'S conclusion and tells the model to relay
 *   - the prompt no longer contradicts itself about picking weights
 *   - NEEDS COACH ANTHONY survives into the text the model reads
 */
import { readFileSync } from 'node:fs'
import { progressionVerdicts, renderVerdicts, MAX_EXERCISES } from '../lib/assistant-progression.ts'
import { nextTarget } from '../lib/progression.ts'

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

const S = (date: string, w: number, reps: number, rir: number | null = null) =>
  ({ date, topWeight: w, topReps: reps, lowestReps: reps, sets: 3, rir })
const base = {
  goal: 'muscle' as const,
  level: 'intermediate' as const,
  bodyWeightLb: 180,
  today: '2026-12-28',
}
/* Three sessions at the top of the range: an increase is earned. */
const earned = [S('2026-12-26', 100, 12), S('2026-12-22', 100, 12), S('2026-12-18', 100, 12)]

console.log('\nIt produces the engine\u2019s verdict, not its own')
const one = progressionVerdicts({
  ...base,
  prescriptions: [{ exercise: 'Barbell Row', reps: '8-12' }],
  sessionsByExercise: { 'barbell row': earned },
})
ok(one.length === 1, 'an exercise with history gets a verdict', String(one.length))
/* THE CHECK THAT MATTERS: identical to calling the engine directly. A second
   opinion that agrees most of the time would be worse than one source. */
const direct = nextTarget('Barbell Row', '8-12', { goal: 'muscle', level: 'intermediate', bodyWeightLb: 180, daysSinceLast: 2 }, earned)
ok(one[0]?.verdict === direct?.verdict, 'and it is the engine\u2019s verdict', `${one[0]?.verdict} vs ${direct?.verdict}`)
ok(one[0]?.advice === direct?.text, 'word for word, the sentence the card shows')
ok(one[0]?.suggestedWeight === direct?.suggestedWeight, 'and the same suggested load', String(one[0]?.suggestedWeight))
ok(one[0]?.verdict === 'add_load', 'the fixture really does earn an increase (anti-vacuous)', String(one[0]?.verdict))
ok(one[0]?.sessions === 3, 'and it reports how many sessions it read', String(one[0]?.sessions))

console.log('\nNo history, no verdict')
const none = progressionVerdicts({
  ...base,
  prescriptions: [{ exercise: 'Barbell Row', reps: '8-12' }, { exercise: 'Never Done This', reps: '8-12' }],
  sessionsByExercise: { 'barbell row': earned },
})
ok(none.length === 1, 'an untouched exercise produces nothing', `${none.length} of 2 prescribed`)
ok(!none.some((v) => v.verdict === 'first_time'), 'and never a first_time verdict for it')
ok(progressionVerdicts({ ...base, prescriptions: [], sessionsByExercise: {} }).length === 0,
  'no prescriptions means no verdicts')
ok(progressionVerdicts({ ...base, prescriptions: [{ exercise: 'Barbell Row', reps: '8-12' }], sessionsByExercise: {} }).length === 0,
  'and neither does an empty history')
/* Matching is case- and space-insensitive, because the programme and the set
   row are typed by different people. */
ok(progressionVerdicts({ ...base, prescriptions: [{ exercise: '  BARBELL ROW ', reps: '8-12' }], sessionsByExercise: { 'barbell row': earned } }).length === 1,
  'and the name match ignores case and padding')

console.log('\nTimed work has no load to add')
ok(progressionVerdicts({ ...base, prescriptions: [{ exercise: 'Plank', reps: '45 sec' }], sessionsByExercise: { plank: earned } }).length === 0,
  'a plank prescribed in seconds produces no verdict')

console.log('\nIt stays short, newest first')
const many = Object.fromEntries(
  ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((k, n) => [k, [S(`2026-12-${String(10 + n).padStart(2, '0')}`, 100, 12), ...earned.slice(1)]]),
)
const capped = progressionVerdicts({
  ...base,
  prescriptions: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((e) => ({ exercise: e, reps: '8-12' })),
  sessionsByExercise: many,
})
ok(capped.length === MAX_EXERCISES, `never more than ${MAX_EXERCISES} exercises`, String(capped.length))
ok(MAX_EXERCISES <= 6, 'and the ceiling itself stays low', String(MAX_EXERCISES))
/* h was trained most recently (12-17), a least recently (12-10). */
ok(capped[0]?.exercise === 'h', 'the most recently trained comes first', capped.map((v) => v.exercise).join(','))
ok(!capped.some((v) => v.exercise === 'a'), 'and the least recent is the one dropped')

console.log('\nThe block names it as the app\u2019s conclusion')
const rendered = renderVerdicts(one)
ok(/the app's progression engine says/.test(rendered), 'it is attributed to the engine', rendered.slice(0, 60))
ok(rendered.includes(one[0]!.advice), 'the engine\u2019s own sentence is quoted')
ok(/\bfrom 3 recorded sessions\b/.test(rendered), 'and the evidence behind it is stated')
ok(!/\d+%|probably|likely|should probably/i.test(rendered), 'with no hedge and no invented statistic')
/* A verdict needing a human must survive into the text the model reads. */
const stalled = progressionVerdicts({
  ...base,
  prescriptions: [{ exercise: 'Barbell Row', reps: '8-12' }],
  sessionsByExercise: { 'barbell row': [S('2026-12-26', 100, 30), S('2026-12-22', 100, 30), S('2026-12-18', 100, 30), S('2026-12-14', 100, 30)] },
})
ok(stalled.length === 1 && stalled[0]!.attention, 'a verdict needing a coach is flagged (anti-vacuous)', stalled[0]?.verdict)
ok(/NEEDS COACH ANTHONY/.test(renderVerdicts(stalled)), 'and says so in the block the model reads')
ok(!/NEEDS COACH ANTHONY/.test(renderVerdicts(one)), 'while an ordinary verdict does not')

console.log('\nThe context wires it, and the prompt agrees')
const ctx = read('lib/assistant-context.ts')
ok(ctx.includes('progressionVerdicts({'), 'the context calls the assembler')
ok(/progression: Known<ProgressionVerdict\[\]>/.test(ctx), 'and carries it on TrainingFacts')
ok(ctx.includes('renderVerdicts(pg.value)'), 'and renders it into the block')
ok(/no exercise has both a prescribed rep range and a recorded session yet/.test(ctx),
  'with an honest reason when there is none')
/* The goal fallback must match the exercise card or the two disagree. */
ok(/rawGoal === 'strength' \|\| rawGoal === 'lean_out' \|\| rawGoal === 'muscle' \? rawGoal : 'muscle'/.test(ctx),
  "an unset programme goal falls back to 'muscle', as the exercise card does")
const card = read('app/studio/programs/page.tsx')
ok(/programGoal \?\? 'muscle'/.test(card), 'and the card really does the same', 'checked, not assumed')

const prompt = read('lib/assistant-prompt.ts')
ok(/RELAYING THE ENGINE IS NOT PICKING A WEIGHT/.test(prompt),
  'the prompt no longer reads as forbidding the relay')
ok(/Do not write a training programme, pick someone's working weights/.test(prompt),
  'while still forbidding it to invent one')
ok(/NEEDS COACH ANTHONY is the engine saying this needs a human/.test(prompt),
  'and tells it not to talk a client round a flagged verdict')
ok(ctx.includes("Relay and explain them. Do not compute a different answer"),
  'the instruction also sits beside the data itself')

const lib = read('lib/assistant-progression.ts')
ok((lib.match(/nextTarget\(/g) ?? []).length === 1, 'the assembler calls the engine exactly once',
  String((lib.match(/nextTarget\(/g) ?? []).length))
/* Every load it reports is copied straight off the engine's answer. If any of
   these appeared, it would be deriving a weight of its own -- which is the one
   thing brief step 8 separates the layers to prevent. */
for (const forbidden of ['suggestedWeight =', 'suggestedWeight +', 'suggestedWeight *', 'topWeight *', 'topWeight +', 'Math.max(t.suggestedWeight']) {
  ok(!lib.includes(forbidden), `and never writes a load itself (${forbidden})`)
}
ok(/suggestedWeight: t\.suggestedWeight/.test(lib) && /suggestedReps: t\.suggestedReps/.test(lib),
  'it copies the engine\u2019s own figures verbatim')
ok(/advice: t\.text/.test(lib), 'and the engine\u2019s own words')

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED (${passed} passed).`)
process.exit(failed === 0 ? 0 : 1)
