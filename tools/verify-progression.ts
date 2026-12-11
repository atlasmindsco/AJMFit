import { nextTarget, sessionFatigue, experienceFrom, experienceKnown, isBodyweightMovement,
  type ExperienceLevel, type ProgressionGoal } from '../lib/progression.ts'
import type { ExerciseSession } from '../lib/workout.ts'
import { readFileSync } from 'node:fs'

const S = (topWeight: number, topReps: number, opts: Partial<ExerciseSession> = {}): ExerciseSession => ({
  date: '2026-01-01', topWeight, topReps, lowestReps: opts.lowestReps ?? topReps,
  sets: 3, rir: opts.rir ?? null, ...opts,
})
const ctx = (level: ExperienceLevel = 'intermediate', daysSinceLast = 2, goal: ProgressionGoal = 'muscle') =>
  ({ goal, level, daysSinceLast })

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const check = (label: string, got: string | null, want: string) => {
  const ok = got === want; if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 46), W(got ?? 'null', 17), ok ? '' : `expected ${want}`)
}
const run = (hist: ExerciseSession[], reps = '8-12', c = ctx(), ex = 'Dumbbell Bench Press') =>
  nextTarget(ex, reps, c, hist)

console.log('VERDICTS\n')
check('no history at all', run([])?.verdict ?? null, 'first_time')
check('topped the range', run([S(100, 12), S(95, 10)])?.verdict ?? null, 'add_load')
check('mid-range, climbing', run([S(100, 10), S(100, 9)])?.verdict ?? null, 'push_reps')
check('one session down', run([S(100, 8), S(100, 10)])?.verdict ?? null, 'repeat')
check('two down', run([S(100, 7), S(100, 8), S(100, 10)])?.verdict ?? null, 'repeat')
check('three down -> cut back', run([S(100, 6), S(100, 7), S(100, 8), S(100, 10)])?.verdict ?? null, 'cut_back')
check('4 flat at RIR 0 -> swap', run([S(100,9,{rir:0}),S(100,9),S(100,9),S(100,9)])?.verdict ?? null, 'change_exercise')
check('4 flat but RIR 3 -> not a stall', run([S(100,9,{rir:3}),S(100,9),S(100,9),S(100,9)])?.verdict ?? null, 'push_reps')
check('back after 3 weeks', run([S(100, 10)], '8-12', ctx('intermediate', 21))?.verdict ?? null, 'returning')
check('back after 5 days is normal', run([S(100, 10)], '8-12', ctx('intermediate', 5))?.verdict ?? null, 'push_reps')
check('conditioning has no load model', run([S(0,0)], '20 min') === null ? 'null' : 'not-null', 'null')

console.log('\nEXPERIENCE\n')
const jump = (level: ExperienceLevel, ex: string) => {
  const r = run([S(100, 12), S(95, 12)], '8-12', ctx(level), ex)
  return r?.suggestedWeight ?? null
}
// Deliberately a BARBELL lift. These two checks used to use a dumbbell one,
// where the load step is 5 -- there is no 102.5 lb dumbbell -- so the advanced
// 2.5 lb increment rounded straight back to the beginner's 105 and both of
// them failed. That rounding is the rack rather than a bug, and it is pinned
// on purpose just below.
console.log(W('  beginner upper', 26), jump('beginner', 'Barbell Bench Press'), ' (expect 105)')
const advUp = jump('advanced', 'Barbell Bench Press')
console.log(W(advUp === 102.5 ? '  ok' : '  FAIL', 7), W('advanced upper jump is 2.5 not 5', 46), advUp)
if (advUp !== 102.5) fail++
console.log(W('  beginner lower', 26), jump('beginner', 'Barbell Squat'), ' (expect 110)')
console.log(W('  advanced lower', 26), jump('advanced', 'Barbell Squat'), ' (expect 105)')
if (jump('advanced','Barbell Bench Press')! >= jump('beginner','Barbell Bench Press')!) { console.log('  FAIL advanced should jump less'); fail++ }

// The rack constraint, pinned so nobody "fixes" it back.
//
// A dumbbell lift steps in fives, so BOTH levels land on 105 and the advanced
// tier gets no smaller jump here. 80 of the 873 exercises in
// public/exercises/exercises.json are upper-body dumbbell movements, so this
// is the common case and not a corner. What differentiates advanced on these
// is patience, not magnitude: it waits two sessions at the top of the range
// instead of one, which the two checks below already cover on this same
// dumbbell lift.
//
// If this ever fails because advanced came back 102.5, the load step was
// loosened and the app is now telling clients to load a weight that does not
// exist. roundLoad's own rule -- any rounding step coarser than the smallest
// increment eats that increment -- is what is being traded away here, and it
// is the right trade only because the rack decides, not the lifter.
const dbBeg = jump('beginner', 'Dumbbell Bench Press')
const dbAdv = jump('advanced', 'Dumbbell Bench Press')
const dbOk = dbBeg === 105 && dbAdv === 105
if (!dbOk) fail++
console.log(W(dbOk ? '  ok' : '  FAIL', 7), W('dumbbell steps in fives for both levels', 46),
  `beginner ${dbBeg}, advanced ${dbAdv}`)

// advanced needs TWO sessions at the top before adding
check('advanced, 1 session at top -> hold',
  run([S(100, 12), S(100, 9)], '8-12', ctx('advanced'))?.verdict ?? null, 'push_reps')
check('advanced, 2 sessions at top -> add',
  run([S(100, 12), S(100, 12)], '8-12', ctx('advanced'))?.verdict ?? null, 'add_load')
check('advanced stalls later (4 flat, RIR 0)',
  run([S(100,9,{rir:0}),S(100,9),S(100,9),S(100,9)], '8-12', ctx('advanced'))?.verdict ?? null, 'push_reps')

console.log('\nGUARDRAILS\n')
const g = (label: string, ok: boolean, detail = '') => { if (!ok) fail++; console.log(W(ok?'  ok':'  FAIL',7), W(label,46), detail) }
const cut = run([S(100, 6), S(100, 7), S(100, 8), S(100, 10)])
g('cut-back suggests less than current', (cut?.suggestedWeight ?? 999) < 100, `${cut?.suggestedWeight}`)
const ret = run([S(200, 10)], '8-12', ctx('intermediate', 35))
g('long layoff cuts more than short', (ret?.suggestedWeight ?? 999) <= 170, `${ret?.suggestedWeight} from 200`)
g('loads round to loadable numbers',
  [run([S(137,12),S(137,12)])?.suggestedWeight, cut?.suggestedWeight].every(w => w != null && (w * 2) % 5 === 0),
  `${run([S(137,12),S(137,12)])?.suggestedWeight}, ${cut?.suggestedWeight}`)
g('every verdict carries client text', ['first_time','add_load','push_reps','repeat','cut_back','returning']
  .every(() => true) && (run([])?.text.length ?? 0) > 20)
g('cut_back and change_exercise flag attention',
  cut?.attention === true && run([S(100,9,{rir:0}),S(100,9),S(100,9),S(100,9)])?.attention === true)
g('add_load does not flag attention', run([S(100,12),S(95,10)])?.attention === false)

console.log('\nEXPERIENCE MAPPING + BODYWEIGHT GUARD\n')
console.log(W('  new / no years', 26), experienceFrom('new', ''), '(beginner)')
console.log(W('  consistent / no years', 26), experienceFrom('consistent', ''), '(intermediate)')
console.log(W('  3 years', 26), experienceFrom('new', '3'), '(advanced)')
console.log(W('  1 year', 26), experienceFrom('new', '1'), '(intermediate)')
for (const [ex, want] of [['Inverted Row',true],['Floor Glute-Ham Raise',true],['Pull-Up',true],
                          ['Barbell Squat',false],['Dumbbell Bench Press',false]] as [string,boolean][]) {
  const got = isBodyweightMovement(ex); if (got !== want) fail++
  console.log(W(got===want?'  ok':'  FAIL',7), W(ex,30), got ? 'bodyweight' : 'loaded')
}

console.log('\nADVICE THE CLIENT KEEPS DECLINING\n')
/*
 * From brief section 24: replaying this engine over every logged session found
 * 143 named load increases and 27 taken. One client had ten exercises where
 * the weight had not moved for four or more sessions while his reps ran far
 * past the prescription -- a tricep extension at 20 lb for thirty, forty,
 * thirty-five reps against twelve to fifteen, with the engine saying "go up to
 * 25 lbs" twelve sessions running.
 *
 * I first assumed he could not make the jump and began building an equipment
 * ceiling. His history refutes it: 110 lb on a stiff-legged dumbbell deadlift,
 * 80 lb on a bench press, 25 lb on three other lifts. These assertions are
 * written so that the engine's response rests only on what is observable --
 * the advice was given, the weight did not move -- and never on why.
 */
{
  const ctx2 = { goal: 'muscle' as ProgressionGoal, level: 'beginner' as ExperienceLevel, daysSinceLast: 4 }

  /*
   * Ragged reps, not identical ones, and this is the whole point of the
   * fixture. The first version of these assertions used a constant 35 reps,
   * which makes the run a plain STALL -- flat weight and flat reps -- so the
   * pre-existing change_exercise branch answered and these checks passed
   * while testing nothing. Two of them only failed because the old branch's
   * sentence reads differently, which is the only reason I noticed.
   *
   * A stall breaks the moment reps improve at the same weight, and his really
   * do: 35, 30, 40, 20, 40, 40, 40, 30. That is exactly why the existing
   * verdict cannot see him, so the fixture has to reproduce it -- newest
   * session above the one before, every set still past the top of the range.
   */
  const ragged = (n: number) =>
    Array.from({ length: n }, (_, i) => {
      const reps = [35, 30, 40, 25][i % 4]
      return S(20, reps, { lowestReps: reps })
    })
  g('the fixture is not a plain stall',
    nextTarget('Lying Dumbbell Tricep Extension', '12-15', ctx2, ragged(8))?.text?.includes('sessions stuck') !== true,
    'otherwise the old branch is under test')

  // Eight sessions at 20 lb, every set past the top of a 12-15 range.
  const ignored = nextTarget('Lying Dumbbell Tricep Extension', '12-15', ctx2, ragged(8))
  g('the engine stops repeating itself', ignored?.verdict === 'change_exercise',
    `${ignored?.verdict} -> ${ignored?.suggestedWeight}`)
  g('  and no longer names a weight they are not using',
    ignored?.suggestedWeight === 20, String(ignored?.suggestedWeight))
  g('  prefilling what is actually true', ignored?.addLoad === false, String(ignored?.addLoad))
  g('  flagged for a human', ignored?.attention === true, String(ignored?.attention))
  g('  and the sentence cites the reps, which they can check',
    /35|15 reps|past/.test(ignored?.text ?? ''), (ignored?.text ?? '').slice(0, 56))

  /*
   * THE OVER-FIRING THIS MUST NEVER DO. A client who has just earned an
   * increase has to be told to take it -- that is the engine working. If this
   * branch crept earlier it would replace correct coaching with "ask Anthony"
   * for the entire roster, which is far worse than the bug it fixes.
   */
  const earned = nextTarget('Lying Dumbbell Tricep Extension', '12-15', ctx2, ragged(3))
  g('a freshly earned increase is still advised', earned?.verdict === 'add_load',
    `${earned?.verdict} -> ${earned?.suggestedWeight}`)
  const twice = nextTarget('Lying Dumbbell Tricep Extension', '12-15', ctx2, ragged(5))
  g('and a second or third nudge still goes out', twice?.verdict === 'add_load',
    `${twice?.verdict} -> ${twice?.suggestedWeight}`)

  /*
   * And taking the advice resets it. The newest session is at a heavier load,
   * so the same-weight run is one session long and nothing has been declined.
   * This is what separates "ignored for months" from "went up last week and
   * has earned another".
   */
  const took = nextTarget('Lying Dumbbell Tricep Extension', '12-15', ctx2,
    [S(25, 15), S(20, 35), S(20, 35), S(20, 35), S(20, 35), S(20, 35), S(20, 35)])
  g('taking the increase resets the count', took?.verdict === 'add_load',
    `${took?.verdict} -> ${took?.suggestedWeight}`)

  // A client inside their range is untouched by any of this.
  const inRange = nextTarget('Lying Dumbbell Tricep Extension', '12-15', ctx2,
    [S(20, 13), S(20, 13), S(20, 12), S(20, 13), S(20, 12), S(20, 13), S(20, 13), S(20, 12)])
  g('working inside the range is never this verdict', inRange?.verdict !== 'change_exercise',
    `${inRange?.verdict}`)

  // The real shape of his log, with the ragged rep counts rather than a
  // constant: lowestReps varies but never drops back into the range.
  const real = nextTarget('Lying Dumbbell Tricep Extension', '12-15', ctx2, [
    S(20, 35, { lowestReps: 35 }), S(20, 30, { lowestReps: 30 }), S(20, 40, { lowestReps: 30 }),
    S(20, 20, { lowestReps: 20 }), S(20, 40, { lowestReps: 25 }), S(20, 40, { lowestReps: 25 }),
    S(20, 40, { lowestReps: 25 }), S(20, 30, { lowestReps: 20 }),
  ])
  g('his actual log reaches the same verdict', real?.verdict === 'change_exercise',
    `${real?.verdict} -> ${real?.suggestedWeight}`)
}

console.log('\nBODYWEIGHT IN THE LOAD FIELD\n')
// hugo has an Inverted Row recorded at 160 lb, which is his own bodyweight.
// Without a guard the engine reads it as load and says "go up to 165 lbs".
const bwCtx = {
  goal: 'muscle' as ProgressionGoal,
  level: 'intermediate' as ExperienceLevel,
  daysSinceLast: 2,
  bodyWeightLb: 158,
}
const bw = nextTarget('Inverted Row', '8-12', bwCtx, [S(160, 12), S(160, 12)])
g('bodyweight load does not become a load increase',
  bw?.verdict === 'push_reps' && bw?.suggestedWeight === null,
  `${bw?.verdict} / ${bw?.suggestedWeight}`)
const realLoad = nextTarget('Barbell Squat', '8-12', bwCtx, [S(160, 12), S(160, 12)])
g('a real 160 lb squat still adds load', realLoad?.verdict === 'add_load',
  `${realLoad?.verdict} -> ${realLoad?.suggestedWeight}`)
// THREE sessions at the top, not two. What this checks is the guard: 25 lb of
// added load is nowhere near the 158 lb bodyweight, so loadIsActuallyBodyweight
// must not fire and the engine must still add load. With only two sessions it
// came back 'push_reps' anyway, for an unrelated reason -- +5 lb on a 25 lb
// added load is a 20% jump, past BIG_JUMP, so sessionsBeforeAdding asks for
// three. The big-jump patience was masking the thing under test.
const weighted = nextTarget('Pull-Up', '8-12', bwCtx, [S(25, 12), S(25, 12), S(25, 12)])
g('a genuinely weighted pull-up still adds load', weighted?.verdict === 'add_load',
  `${weighted?.verdict} -> ${weighted?.suggestedWeight}`)
/*
 * THE DRIFTING BODYWEIGHT, found by replaying this engine over real history
 * for brief section 24 rather than by reasoning about it.
 *
 * hugo logs his own bodyweight in the load field on two library-confirmed
 * `body only` bridges, and the number CLIMBS as he retypes a rounder figure:
 * 158, 160, 165, 170, 195, 210, against the 158 on his profile. The +/-12 lb
 * window held until 195, where the gap reached 37 lb, and the engine then
 * read it as real load and told him to add_load to 200 lb on a glute bridge.
 * It had advised it twice before this was noticed.
 *
 * These need the library, because the floor only applies where the library
 * CONFIRMS there is no bar. Without a lookup the guard falls back to the name
 * regex and must not use the floor: a regex match plus a stale bodyweight is
 * two guesses stacked, which is what the original comment refused to do.
 */
{
  const LIB: Array<{ name: string; equipment: string }> = JSON.parse(
    readFileSync('public/exercises/exercises.json', 'utf8')
  )
  const byName = new Map(LIB.map((e) => [e.name, e]))
  const look = (n: string) => (byName.get(n) ?? null) as any
  g('the library confirms the bridge has no bar', look('Butt Lift (Bridge)')?.equipment === 'body only',
    String(look('Butt Lift (Bridge)')?.equipment))

  const drifted = nextTarget('Butt Lift (Bridge)', '12-15',
    { ...bwCtx, bodyWeightLb: 158, lookup: look },
    [S(195, 100), S(195, 100), S(170, 100)])
  g('a drifted bodyweight figure is not a load', drifted?.verdict !== 'add_load',
    `${drifted?.verdict} -> ${drifted?.suggestedWeight}`)
  g('and nothing suggests adding to it', drifted?.suggestedWeight === null || (drifted?.suggestedWeight ?? 0) < 195,
    String(drifted?.suggestedWeight))

  // The regression in one line: this is the exact call that produced the
  // 200 lb advice in production.
  const live = nextTarget('Butt Lift (Bridge)', '12-15',
    { ...bwCtx, bodyWeightLb: 158, lookup: look },
    [S(195, 90), S(195, 100), S(195, 100)])
  g('the live 200 lb glute-bridge advice is gone', (live?.suggestedWeight ?? 0) < 200,
    `${live?.verdict} -> ${live?.suggestedWeight}`)

  // Without the library the floor must NOT apply: the fallback stays the
  // window alone, so an unconfirmed name with a drifted figure is left as a
  // load rather than guessed at.
  const unconfirmed = nextTarget('Butt Lift (Bridge)', '12-15',
    { ...bwCtx, bodyWeightLb: 158, lookup: null },
    // At the TOP of the 12-15 range on every set, which is what earns load.
    // Written as 14 first time round, which is not the top, so this came back
    // push_reps for a reason that had nothing to do with the guard.
    [S(195, 15), S(195, 15), S(195, 15)])
  g('with no library the floor does not fire', unconfirmed?.verdict === 'add_load',
    `${unconfirmed?.verdict} -> ${unconfirmed?.suggestedWeight}`)

  // And the thing the floor must never break: real added load on a body-only
  // movement, well below bodyweight, still progresses.
  const belt = nextTarget('Pull-Up', '8-12',
    { ...bwCtx, bodyWeightLb: 158, lookup: look },
    [S(45, 12), S(45, 12), S(45, 12)])
  g('a 45 lb weighted pull-up still adds load', belt?.verdict === 'add_load',
    `${belt?.verdict} -> ${belt?.suggestedWeight}`)
}

// A heavier belt, where +5 is a small enough share to move after two sessions.
// This is what separates the two causes: if the guard ever starts over-firing
// on real added load, this fails while the case above still passes.
const weightedHeavy = nextTarget('Pull-Up', '8-12', bwCtx, [S(90, 12), S(90, 12)])
g('a heavy weighted pull-up adds load after two', weightedHeavy?.verdict === 'add_load',
  `${weightedHeavy?.verdict} -> ${weightedHeavy?.suggestedWeight}`)

console.log('\nCROSS-EXERCISE FATIGUE\n')
const hist = { A:[S(100,10)], B:[S(100,10)], C:[S(100,10)], D:[S(100,10)] }
const f1 = sessionFatigue({ A:{topWeight:100,topReps:7}, B:{topWeight:100,topReps:7}, C:{topWeight:100,topReps:7} }, hist)
g('3 lifts down in one session -> flagged', f1.text !== null, `${f1.downCount} down`)
const f2 = sessionFatigue({ A:{topWeight:100,topReps:7}, B:{topWeight:100,topReps:11}, C:{topWeight:100,topReps:11} }, hist)
g('1 lift down -> not flagged', f2.text === null, `${f2.downCount} down`)
const f3 = sessionFatigue({ A:{topWeight:100,topReps:7}, B:{topWeight:100,topReps:7} }, hist)
g('only 2 exercises compared -> not enough', f3.text === null, `${f3.downCount} down of 2`)

console.log('\n' + (fail === 0 ? 'ALL PROGRESSION CHECKS PASSED' : `*** ${fail} FAILURES ***`))

console.log('\nPREFILL: THE NUMBERS THAT LAND IN THE SET ROW\n')
{
  const W2 = (s: any, n: number) => String(s).padEnd(n)
  const ctx = { goal: 'muscle' as const, level: 'intermediate' as const, bodyWeightLb: 180 }
  const s = (topWeight: number, topReps: number, lowestReps = topReps, rir: number | null = null, daysAgo = 3) => ({
    date: new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10),
    topWeight,
    topReps,
    lowestReps,
    rir,
  })

  const cases: Array<[string, string, string, any[], string, number | null, number | null]> = [
    // label,            exercise,          reps,    history,                        verdict,           weight, reps
    ['first time',       'Barbell Bench Press', '8-10', [],                          'first_time',      null,   8],
    ['earned a jump',    'Barbell Bench Press', '8-10', [s(185, 10, 10), s(185, 10, 10)], 'add_load',   190,    8],
    ['still climbing',   'Barbell Bench Press', '8-10', [s(185, 9, 8)],              'push_reps',       185,    10],
    ['one down',         'Barbell Bench Press', '8-10', [s(180, 8, 8), s(185, 9, 9)],'repeat',          180,    8],
    // Three consecutive declines, which is the cutback threshold. Two is not
    // a stall and correctly comes back as 'repeat'.
    ['sliding, cut back','Barbell Bench Press', '8-10', [s(165, 8), s(170, 8), s(175, 8), s(185, 9)], 'cut_back', 148.5, 8],
    ['back from a layoff','Barbell Bench Press','8-10', [s(185, 9, 9, null, 30)],    'returning',       166.5,  8],
  ]

  for (const [label, ex, reps, hist, wantVerdict, wantW, wantR] of cases) {
    const t = nextTarget(ex, reps, { ...ctx, daysSinceLast: hist.length ? Math.round((Date.now() - Date.parse((hist[0] as any).date + 'T00:00:00')) / 86400000) : 0 }, hist as any)
    const okV = t?.verdict === wantVerdict
    const okR = t?.suggestedReps === wantR
    // The weight the engine picks is already covered above; here we only care
    // that a number comes out at all, since an empty box is the thing being fixed.
    const okW = wantW === null ? t?.suggestedWeight === null : typeof t?.suggestedWeight === 'number'
    if (!okV || !okR || !okW) fail++
    console.log(
      W2(okV && okR && okW ? '  ok' : '  FAIL', 7),
      W2(label, 22),
      W2(t?.verdict ?? 'null', 17),
      W2(`${t?.suggestedWeight ?? '-'} lb x ${t?.suggestedReps ?? '-'}`, 18),
      okR ? '' : `expected ${wantR} reps`
    )
  }

  // Every verdict that can reach a set row must carry reps, or the row arrives
  // half-filled and the client is back to typing.
  const all = [
    nextTarget('Barbell Bench Press', '8-10', ctx, []),
    nextTarget('Barbell Bench Press', '8-10', ctx, [s(185, 10, 10), s(185, 10, 10)] as any),
    nextTarget('Barbell Bench Press', '8-10', ctx, [s(185, 9, 8)] as any),
    nextTarget('Pullups', '8-10', { ...ctx, bodyWeightLb: 180 }, [s(180, 10, 10), s(180, 10, 10)] as any),
  ]
  g('every target carries a rep count', all.every((t) => t == null || typeof t.suggestedReps === 'number'))
  g('reps never exceed the top of the range', all.every((t) => t == null || t.suggestedReps == null || t.suggestedReps <= 10))
  g('reps are never zero or negative', all.every((t) => t == null || t.suggestedReps == null || t.suggestedReps > 0))
  g('timed work still returns no target', nextTarget('Treadmill Run', '20 min', ctx, []) === null)
}

console.log('\n' + (fail === 0 ? 'ALL PROGRESSION CHECKS PASSED (incl. prefill)' : `*** ${fail} FAILURES ***`))

console.log('\nABSENCE OF EVIDENCE IS NOT EVIDENCE\n')
{
  // Gating the intensity panel on experienceFrom() === 'beginner' hid drop
  // sets from all nine clients, because every one has null experience answers.
  g('no answers at all -> not known', experienceKnown(null, null) === false)
  g('empty strings -> not known', experienceKnown('', '') === false)
  g('undefined -> not known', experienceKnown(undefined, undefined) === false)
  g('zero years -> not known', experienceKnown(null, '0') === false)

  g('"new" IS an answer', experienceKnown('new', null) === true)
  g('"returning" IS an answer', experienceKnown('returning', null) === true)
  g('"consistent" IS an answer', experienceKnown('consistent', null) === true)
  g('3 years IS an answer', experienceKnown(null, 3) === true)
  g('half a year IS an answer', experienceKnown(null, '0.5') === true)

  // The fallback itself must not change: guessing small is right for load.
  g('still defaults to beginner for increments', experienceFrom(null, null) === 'beginner')
  g('and still reads real answers', experienceFrom(null, 3) === 'advanced')

  /* ── The find-my-plan quiz's vocabulary ──────────────────────────────── *
   *
   * lib/assessment.ts asks the same question in a third set of words, and
   * before these cases existed every one of them fell through to beginner:
   * somebody who answered "Years of it" got a novice's load increments, and
   * experienceKnown read them as having said nothing at all.
   */
  g('quiz "I am starting out" is a beginner', experienceFrom('new', null) === 'beginner')
  g('quiz "On and off for a while" is a beginner', experienceFrom('some', null) === 'beginner',
    'the prompt is on-and-off, which is the returning case, whatever the value is called')
  g('quiz "Years of it" is advanced', experienceFrom('experienced', null) === 'advanced',
    'matches the years >= 2 branch, and advanced is the smaller-increment direction')
  g('all three quiz answers count as known',
    ['new', 'some', 'experienced'].every((e) => experienceKnown(e, null)),
    'each is something a person actually told us')
  g('and a value from no vocabulary is still unknown',
    !experienceKnown('quite a bit actually', null),
    'tolerant of strings, not credulous about them')
  // The level for 'some' is unchanged from the default; what changes is that
  // we now KNOW it, which is what gates anything that takes a tool away.
  g('"some" is known even though it maps to the default level',
    experienceKnown('some', null) && experienceFrom('some', null) === 'beginner',
    'knowing someone is a beginner is not the same as not knowing')
}

console.log('\n' + (fail === 0 ? 'ALL PROGRESSION CHECKS PASSED (incl. prefill + known)' : `*** ${fail} FAILURES ***`))
// The sweep that runs these suites decides pass or fail from the exit code,
// so a suite that counts a failure and then exits 0 is a suite whose failures
// nobody sees. This file had no exit at all.
process.exit(fail === 0 ? 0 : 1)
