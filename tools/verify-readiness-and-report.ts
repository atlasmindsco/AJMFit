/* READINESS AND THE WEEKLY REPORT
 *
 * Both modules are pure, so this EXERCISES them rather than reading their
 * source. Every check below calls the real function with real numbers.
 *
 * The two rules worth breaking the build over:
 *
 *   1. Reported pain must never be outvoted. Four cheerful answers and a
 *      tick in the pain box must not produce "a fair day to add a little".
 *   2. Thin data must not become a conclusion. The brief says so, and on
 *      this app thin data is the normal case -- seven weigh-ins across
 *      eighteen clients when this was written.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-readiness-and-report.ts
 */
import { readFileSync } from 'node:fs'
import {
  MIN_ANSWERS_FOR_SCORE,
  READINESS_SCALES,
  explainReadiness,
  scoreReadiness,
  suggestTraining,
  type ReadinessInput,
} from '../lib/readiness.ts'
import {
  MIN_DAYS_FOOD_FOR_PATTERN,
  MIN_DAYS_SPAN_FOR_TREND,
  MIN_WEIGH_INS_FOR_TREND,
  buildWeeklyReport,
  nextWeekPriority,
  type WeeklyReportInput,
} from '../lib/weekly-report.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}

const r = (o: Partial<ReadinessInput> = {}): ReadinessInput => ({
  sleepHours: null, sleepQuality: null, energy: null,
  soreness: null, stress: null, motivation: null, pain: null, ...o,
})
const all = (v: number, extra: Partial<ReadinessInput> = {}): ReadinessInput =>
  r({ sleepQuality: v, energy: v, soreness: v, stress: v, motivation: v, ...extra })

console.log('\nREADINESS\n')

ok(READINESS_SCALES.length === 5, 'there are five scales to score (anti-vacuous)', `${READINESS_SCALES.length}`)

/* Every scale runs the same way: all fives is five, all ones is one. A
   flipped sign on soreness or stress would show up here and nowhere else. */
const best = scoreReadiness(all(5))
const worst = scoreReadiness(all(1))
ok(best.kind === 'scored' && best.score === 5, 'all fives scores 5', JSON.stringify(best))
ok(worst.kind === 'scored' && worst.score === 1, 'all ones scores 1 -- no scale is sign-flipped', JSON.stringify(worst))
ok(best.kind === 'scored' && best.band === 'high', 'and bands high')
ok(worst.kind === 'scored' && worst.band === 'low', 'and bands low')

/* Absent is not low. */
ok(scoreReadiness(r()).kind === 'unanswered', 'nothing answered is "unanswered", not a score of zero')
ok(suggestTraining(scoreReadiness(r())) === null, 'and produces no training suggestion at all')

/* Part-filled. */
const two = scoreReadiness(r({ energy: 5, motivation: 5 }))
ok(two.kind === 'thin', `${MIN_ANSWERS_FOR_SCORE - 1} answers is too thin to average`, two.kind)
ok(suggestTraining(two) === null, 'and suggests nothing')
const three = scoreReadiness(r({ energy: 5, motivation: 5, stress: 5 }))
ok(three.kind === 'scored', `${MIN_ANSWERS_FOR_SCORE} answers is enough`, three.kind)
ok(three.kind === 'scored' && three.answered === 3, 'and it says how many it used')

/* A value the database constraint should have refused must not move an
   average. 50 read as fifty would turn a bad week into a perfect one. */
const bad = scoreReadiness(r({ energy: 50, motivation: 1, stress: 1, soreness: 1 }))
ok(bad.kind === 'scored' && bad.score === 1, 'an out-of-range value is ignored, not averaged', JSON.stringify(bad))

console.log('\nPAIN IS NEVER OUTVOTED\n')

const pushy = /add a little|good day to push|fair day/i
for (const score of [5, 4, 3, 2, 1]) {
  const v = scoreReadiness(all(score, { pain: true }))
  const s = suggestTraining(v) ?? ''
  ok(!pushy.test(s), `at ${score}/5 with pain reported, nothing suggests pushing`, s.slice(0, 60))
  ok(/pain/i.test(s) && /Anthony|Coach/i.test(s), `  and it points at a human instead`)
}
/* Without pain, the high band DOES encourage -- otherwise the check above
   would pass on a module that never encourages anything. */
ok(pushy.test(suggestTraining(scoreReadiness(all(5))) ?? ''), 'without pain, 5/5 does encourage (anti-vacuous)')
/* Pain alone, with no scales answered, still speaks. */
const painOnly = suggestTraining(scoreReadiness(r({ pain: true }))) ?? ''
ok(/pain/i.test(painOnly), 'pain with nothing else answered still produces advice')

console.log('\nTHE SCORE EXPLAINS ITSELF\n')

const ex = explainReadiness(scoreReadiness(all(4)))
ok(/self-check/i.test(ex), 'the explanation calls it a self-check')
ok(/not a measurement/i.test(ex), 'and says it is not a measurement')
ok(/not been validated|has not been validated/i.test(ex), 'and that it has not been validated')
ok(/energy/.test(ex) && /motivation/.test(ex), 'and names the inputs it used', ex.slice(0, 60))
const exPartial = explainReadiness(scoreReadiness(r({ energy: 4, stress: 4, soreness: 4 })))
ok(!/motivation/.test(exPartial), 'and names only the ones answered', exPartial.slice(0, 80))

/* A suggestion is words. Nothing in the scoring module may write. */
const readinessSrc = readFileSync('lib/readiness.ts', 'utf8')
ok(!/from '@\/lib\/supabase'|\.from\(|upsert\(|insert\(/.test(readinessSrc),
  'the scoring module touches no database, so it cannot change a program')

console.log('\nTHE WEEKLY REPORT REFUSES THIN DATA\n')

const w = (o: Partial<WeeklyReportInput> = {}): WeeklyReportInput => ({
  workoutsCompleted: 0, workoutsScheduled: null, setsLogged: 0,
  prs: [], liftSessions: [], daysFoodLogged: 0, weighIns: [], readiness: [], ...o,
})
const sec = (i: WeeklyReportInput, id: string) => buildWeeklyReport(i).find((s) => s.id === id)!

const empty = buildWeeklyReport(w())
ok(empty.length === 5, 'the report has five sections (anti-vacuous)', `${empty.length}`)
ok(empty.every((s) => s.kind === 'insufficient'), 'an empty week is five refusals and no findings')
ok(empty.every((s) => s.kind !== 'insufficient' || s.whatWouldHelp.length > 10),
  'and every refusal says what would change it')

/* Weight: the two thresholds, each exercised either side. */
const dates = (n: number, span: number) =>
  Array.from({ length: n }, (_, k) => ({
    date: new Date(Date.UTC(2026, 0, 1 + Math.round((k * span) / Math.max(1, n - 1)))).toISOString().slice(0, 10),
    weightLb: 200 - k * 2,
  }))
ok(sec(w({ weighIns: dates(MIN_WEIGH_INS_FOR_TREND - 1, 30) }), 'weight').kind === 'insufficient',
  `${MIN_WEIGH_INS_FOR_TREND - 1} weigh-ins is not a trend`)
ok(sec(w({ weighIns: dates(MIN_WEIGH_INS_FOR_TREND, MIN_DAYS_SPAN_FOR_TREND - 5) }), 'weight').kind === 'insufficient',
  `${MIN_WEIGH_INS_FOR_TREND} weigh-ins inside ${MIN_DAYS_SPAN_FOR_TREND} days is still not a trend`)
ok(sec(w({ weighIns: dates(MIN_WEIGH_INS_FOR_TREND, MIN_DAYS_SPAN_FOR_TREND + 7) }), 'weight').kind === 'finding',
  `${MIN_WEIGH_INS_FOR_TREND} over ${MIN_DAYS_SPAN_FOR_TREND + 7} days IS (anti-vacuous)`)

/* Nutrition: consistency only, and the brief's rule about intake. */
ok(sec(w({ daysFoodLogged: MIN_DAYS_FOOD_FOR_PATTERN - 1 }), 'nutrition').kind === 'insufficient',
  `${MIN_DAYS_FOOD_FOR_PATTERN - 1} days logged says nothing`)
ok(sec(w({ daysFoodLogged: MIN_DAYS_FOOD_FOR_PATTERN }), 'nutrition').kind === 'finding',
  `${MIN_DAYS_FOOD_FOR_PATTERN} days does (anti-vacuous)`)
for (const days of [0, 2, 4, 7]) {
  const n = sec(w({ daysFoodLogged: days }), 'nutrition')
  const text = n.kind === 'finding' ? `${n.headline} ${n.detail ?? ''}` : `${n.why} ${n.whatWouldHelp}`
  ok(!/calorie|kcal|\bate\b|eaten/i.test(text),
    `  at ${days} days it reports logging, never intake`, text.slice(0, 70))
}

/* Training: an opened-and-abandoned session is not a workout.
 *
 * ZERO USED TO BE A REFUSAL EVEN WITH A TARGET, and that was changed on 27
 * December. The old rule was written while nothing looked up the schedule,
 * so workoutsScheduled was null for every client alive and the case was
 * theoretical. "Insufficient" means the app cannot say anything; with a
 * target of 4 and 0 finished it knows both numbers exactly, so answering
 * with a definition of the word "session" pretends it does not -- and to
 * somebody who did nothing all week it reads as though the app failed to
 * notice, or lost their sessions.
 *
 * The refusal is still the right answer when there is no target, which is
 * five of eighteen clients, and that is the check below it. */
ok(sec(w({ workoutsCompleted: 0, workoutsScheduled: 4 }), 'training').kind === 'finding',
  'zero against a KNOWN target is a finding')
{
  const t = sec(w({ workoutsCompleted: 0, workoutsScheduled: 4 }), 'training')
  ok(t.kind === 'finding' && t.headline === '0 of 4 sessions',
    '  and says so plainly', t.kind === 'finding' ? t.headline : t.kind)
  /* Flatly. The brief forbids guilt-based nudges, so the sentence that
     follows a zero is the same definition every other week gets, not a
     telling-off. */
  ok(t.kind === 'finding' && !/should|only|failed|missed|behind/i.test(`${t.headline} ${t.detail ?? ''}`),
    '  and does not scold', t.kind === 'finding' ? (t.detail ?? '') : '')
}
ok(sec(w({ workoutsCompleted: 0, workoutsScheduled: null }), 'training').kind === 'insufficient',
  'and with NO target zero is still a refusal')
ok(sec(w({ workoutsCompleted: 0, workoutsScheduled: 0 }), 'training').kind === 'insufficient',
  'as is a target of zero')
ok(sec(w({ workoutsCompleted: 3, setsLogged: 40 }), 'training').kind === 'finding', '  three sessions is a finding')

/* Strength. */
ok(sec(w({ prs: [{ exercise: 'Bench', weight: 165, reps: 5 }] }), 'strength').kind === 'finding', 'a PR is a finding')
ok(sec(w({ liftSessions: [{ exercise: 'Bench', topWeights: [135] }] }), 'strength').kind === 'insufficient',
  'one session of a lift cannot be compared')
ok(sec(w({ liftSessions: [{ exercise: 'Bench', topWeights: [135, 145] }] }), 'strength').kind === 'finding',
  'two can (anti-vacuous)')

/* Recovery reports pain over the average, the same priority as the daily
   suggestion. */
const painWeek = sec(w({ readiness: [
  { date: '2026-01-01', score: 5, pain: false },
  { date: '2026-01-02', score: 5, pain: true },
  { date: '2026-01-03', score: 5, pain: false },
] }), 'recovery')
ok(painWeek.kind === 'finding' && /pain/i.test(painWeek.headline),
  'a good week with one painful day leads with the pain',
  painWeek.kind === 'finding' ? painWeek.headline : '')

console.log('\nAND THE PRIORITY IS HONEST\n')

ok(/finished session/i.test(nextWeekPriority(buildWeeklyReport(w()), w())),
  'with nothing logged, the priority is one finished session')
const thin = w({ workoutsCompleted: 2, setsLogged: 20 })
ok(/does not know enough|logging/i.test(nextWeekPriority(buildWeeklyReport(thin), thin)),
  'with most sections refusing, it says so rather than inventing coaching')
const full = w({
  workoutsCompleted: 4, setsLogged: 60, daysFoodLogged: 7,
  weighIns: dates(4, 28), prs: [{ exercise: 'Bench', weight: 165, reps: 5 }],
  readiness: [
    { date: '2026-01-01', score: 4, pain: false },
    { date: '2026-01-02', score: 4, pain: false },
    { date: '2026-01-03', score: 4, pain: false },
  ],
})
ok(buildWeeklyReport(full).every((s) => s.kind === 'finding'),
  'a fully logged week produces five findings (anti-vacuous)')
ok(!/does not know enough/i.test(nextWeekPriority(buildWeeklyReport(full), full)),
  'and then the priority is not an apology')

console.log('\nAn unanswered check-in is never averaged')
/*
 * FOUND IN PRODUCTION, 28 DECEMBER 2026. One client had three daily_logs rows
 * stamped readiness_at with every scale null -- the save button accepted an
 * untouched form. The store turned each unscoreable check into score: 0, so
 * three empty submissions cleared the three-day threshold AND averaged to
 * zero, and the recovery section read:
 *
 *   "Ran low most days. Averaging 0 out of 5 across 3 days of self-checks."
 *
 * Zero cannot occur on a one-to-five scale. The report was telling somebody
 * how their week went from three days on which they had said nothing.
 */
const emptyWeek = w({ readiness: [
  { date: '2026-01-01', score: null, pain: false },
  { date: '2026-01-02', score: null, pain: false },
  { date: '2026-01-03', score: null, pain: false },
] })
const emptyRec = sec(emptyWeek, 'recovery')
ok(emptyRec?.kind === 'insufficient', 'three empty check-ins are not enough to judge a week', String(emptyRec?.kind))
ok(!/\b0\b/.test(JSON.stringify(emptyRec ?? {})), 'and no zero is reported anywhere in that section',
  JSON.stringify(emptyRec?.why ?? ''))
ok(!/ran low|average/i.test(JSON.stringify(emptyRec ?? {})), 'and it draws no conclusion about how they felt')

/* Mixed: two answered, one not. The answered ones must not be dragged down. */
const mixedRec = sec(w({ readiness: [
  { date: '2026-01-01', score: 4, pain: false },
  { date: '2026-01-02', score: null, pain: false },
  { date: '2026-01-03', score: 4, pain: false },
] }), 'recovery')
ok(mixedRec?.kind === 'insufficient', 'two answered of three is still under the threshold', String(mixedRec?.kind))
const fourRec = sec(w({ readiness: [
  { date: '2026-01-01', score: 4, pain: false },
  { date: '2026-01-02', score: null, pain: false },
  { date: '2026-01-03', score: 4, pain: false },
  { date: '2026-01-04', score: 4, pain: false },
] }), 'recovery')
ok(fourRec?.kind === 'finding', 'three answered of four is enough', String(fourRec?.kind))
ok(/`4`|Felt good/.test(JSON.stringify(fourRec ?? {})), 'and the empty day does not drag the average down',
  JSON.stringify(fourRec?.detail ?? fourRec?.headline ?? ''))
ok(/3 days|three days/i.test(JSON.stringify(fourRec ?? {})), 'the day count is the answered days, not the rows',
  JSON.stringify(fourRec?.detail ?? ''))

/* Pain is read from every row, scored or not: somebody can tick "it hurts"
   and answer nothing else, and that must still be heard. */
const painNoScore = sec(w({ readiness: [
  { date: '2026-01-01', score: null, pain: true },
  { date: '2026-01-02', score: 4, pain: false },
  { date: '2026-01-03', score: 4, pain: false },
  { date: '2026-01-04', score: 4, pain: false },
] }), 'recovery')
ok(/pain/i.test(JSON.stringify(painNoScore ?? {})), 'pain on an otherwise empty day is still reported',
  JSON.stringify(painNoScore?.headline ?? ''))

/*
 * AND THE STORE, BY SOURCE. lib/weekly-report-store.ts imports the Supabase
 * client, so it cannot be imported here and driven with invented rows -- the
 * checks above can only prove buildWeeklyReport behaves once a null arrives.
 * Putting 0 back in the store was missed by every one of them, so the shape of
 * what the store emits is pinned here instead.
 */
const storeSrc = readFileSync('lib/weekly-report-store.ts', 'utf8').replace(/\r\n/g, '\n')
const scoreLine = (storeSrc.match(/^\s*score: v\.kind === 'scored'.*$/m) ?? [''])[0]
ok(scoreLine.trim().length > 0, 'the store still maps a verdict to a score', scoreLine.trim())
ok(/: null,\s*$/.test(scoreLine), 'and an unscoreable check becomes null, never a number', scoreLine.trim())
/* AND IT MUST NOT KEY ON kind ALONE. scoreReadiness returns
   { kind: 'scored', score: 0, used: [] } for a check with pain ticked and
   nothing else answered -- deliberately, so the pain message still reaches
   the client. Keying on kind let that 0 back into the average. Pinned here
   by driving the real function, not by reading the line. */
const painOnlyVerdict = scoreReadiness({ sleepHours: null, sleepQuality: null, energy: null, soreness: null, stress: null, motivation: null, pain: true })
ok(painOnlyVerdict.kind === 'scored', 'a pain-only check is still reported as scored, so the pain is heard', painOnlyVerdict.kind)
ok(painOnlyVerdict.kind === 'scored' && painOnlyVerdict.used.length === 0, 'but no scale fed it')
ok(/v\.used\.length > 0/.test(storeSrc), 'so the store checks used.length, not kind alone')
ok(!/: 0,/.test(scoreLine), 'and certainly never zero, which this scale cannot produce')

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
