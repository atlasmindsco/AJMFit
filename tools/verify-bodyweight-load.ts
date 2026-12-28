/**
 * Bodyweight sitting in the load field.
 *
 * A chin-up has no weight to type, and the box used to insist on one:
 * canLogSet refused an empty load, so the client had to put SOMETHING in,
 * and the number to hand is their own bodyweight. The engine then handed it
 * back as next session's suggestion, they tapped Log Set, and it wrote
 * itself forward.
 *
 * Measured in production before the fix, by running this guard over every
 * row: 321 sets across 4 clients, 65 of them Chin-Ups averaging 165 lb, one
 * client's figure drifting 148 -> 170 as his own weight moved. They carry
 * 1,089,380 lb of 2,904,024 total volume -- 37%. Ten reached a personal
 * record: "Decline Push-Up 170 lb x 40", "Push-Ups, Close Triceps 235 lb
 * x 15", "Butt Lift (Bridge) 210 lb x 30".
 *
 * (An earlier note here said 172 sets and 16%. That came from a crude
 * name-and-over-100-lb filter written before the guard was wired in, and it
 * undercounted -- the glute bridges were missing from it.)
 *
 * THE GUARD EXISTED. It ran in one branch out of nine. This file is mostly
 * about the other eight, because a guard that is only consulted where
 * somebody remembered to consult it is not a guard.
 *
 * WHAT IS DELIBERATELY NOT FIXED: a 130 lb load on a 185 lb client. Every
 * share-of-bodyweight rule that catches it also suppresses a real 100 lb
 * weighted dip, so the existing code declined to guess and so does this.
 * Two (client, exercise) pairs in production are still read as real loads.
 */
import { readFileSync } from 'node:fs'
import { nextTarget, loadIsActuallyBodyweight } from '../lib/progression.ts'
import type { ExerciseSession } from '../lib/workout.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) passed++
  else failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}
const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')

/** The real library field, which is what the guard prefers over the regex. */
const bodyOnly = (name: string) => ({ equipment: 'body only' }) as { equipment: string }
const lookup = (n: string) => (/chin|pull|push|dip|inverted|bridge|glute.?ham/i.test(n) ? bodyOnly(n) : null)

const sess = (w: number, reps: number, over: Partial<ExerciseSession> = {}): ExerciseSession => ({
  date: '2026-12-01',
  topWeight: w,
  topReps: reps,
  lowestReps: reps,
  sets: 3,
  rir: null,
  ...over,
})

const BW = 165
const ctx = (over = {}) => ({
  goal: 'muscle' as const,
  level: 'intermediate' as const,
  daysSinceLast: 3,
  bodyWeightLb: BW,
  lookup,
  ...over,
})

console.log('\nNO BRANCH PROPOSES A LOAD THAT IS SOMEBODY\u2019S BODYWEIGHT\n')
{
  /*
   * Every situation the engine distinguishes, each driven into its own
   * branch. This is the check that matters: the bug was never that the rule
   * was wrong, it was that eight of nine paths never asked.
   */
  const cases: Array<[string, ExerciseSession[], ReturnType<typeof ctx>]> = [
    ['first session back after a layoff', [sess(BW, 10), sess(BW, 10)], ctx({ daysSinceLast: 40 })],
    ['a long layoff', [sess(BW, 10), sess(BW, 10)], ctx({ daysSinceLast: 120 })],
    ['going backwards once', [sess(BW, 8), sess(BW, 12)], ctx()],
    ['going backwards repeatedly', [sess(BW, 6), sess(BW, 8), sess(BW, 10), sess(BW, 12)], ctx()],
    ['stuck for months', Array.from({ length: 8 }, () => sess(BW, 10)), ctx()],
    ['earned an increase', [sess(BW, 12), sess(BW, 12), sess(BW, 12)], ctx()],
    ['still climbing', [sess(BW, 9), sess(BW, 8)], ctx()],
    ['declined the increase many times', Array.from({ length: 12 }, () => sess(BW, 12)), ctx()],
  ]
  for (const [label, history, c] of cases) {
    const t = nextTarget('Chin-Up', '8-12', c, history)
    ok(t !== null, `${label}: the engine has something to say`)
    if (!t) continue
    ok(t.suggestedWeight === null, `${label}: proposes no load`, `proposed ${t.suggestedWeight}`)
    ok(
      !new RegExp(`${BW}\\s*lbs?`).test(t.text),
      `${label}: and never says the number out loud`,
      t.text,
    )
    ok(t.addLoad === false, `${label}: and does not call it a load increase`)
  }
}

console.log('\nA REAL WEIGHTED DIP IS STILL A REAL WEIGHTED DIP\n')
{
  /* The case the tolerance has always been protecting. Breaking this is how
     a guard against bad data starts deleting good data. */
  const belt = [sess(25, 12), sess(25, 12), sess(25, 12)]
  const t = nextTarget('Dips - Triceps Version', '8-12', ctx(), belt)
  ok(t !== null && t.suggestedWeight !== null, 'a 25 lb belt still gets a load target', String(t?.suggestedWeight))
  ok(t !== null && t.addLoad === true, 'and still earns the increase')
  ok(t !== null && t.suggestedWeight! > 25, 'which goes up', String(t?.suggestedWeight))

  const barbell = [sess(185, 12), sess(185, 12), sess(185, 12)]
  const bb = nextTarget('Barbell Bench Press', '8-12', ctx(), barbell)
  ok(bb !== null && bb.suggestedWeight !== null, 'a barbell lift at the same number as a bodyweight is untouched', String(bb?.suggestedWeight))
  ok(bb !== null && bb.suggestedWeight! > 185, 'and still progresses', String(bb?.suggestedWeight))
}

console.log('\nTHE GUARD ITSELF\n')
{
  ok(loadIsActuallyBodyweight('Chin-Up', 165, 165, lookup), 'a load equal to their bodyweight')
  ok(loadIsActuallyBodyweight('Chin-Up', 170, 165, lookup), 'and one just above it')
  ok(loadIsActuallyBodyweight('Chin-Up', 220, 165, lookup), 'and a drifting one well above it')
  ok(!loadIsActuallyBodyweight('Chin-Up', 25, 165, lookup), 'but not a 25 lb belt')
  ok(!loadIsActuallyBodyweight('Barbell Squat', 165, 165, null), 'and not a barbell lift that happens to match')

  /* No bodyweight on file for 13 of 18 clients, so the library has to carry
     it alone. */
  ok(loadIsActuallyBodyweight('Chin-Up', 230, null, lookup), 'the library alone is enough when no bodyweight is on file')
  ok(!loadIsActuallyBodyweight('Chin-Up', 230, null, null), 'the name regex alone is NOT', 'two guesses stacked on each other')
}

console.log('\nTHE CLIENT CAN STILL LOG A CHIN-UP\n')
{
  const page = read('app/studio/programs/page.tsx')
  ok(/const bodyLoaded = isBodyweightMovement\(displayName, equipLookup\)/.test(page), 'the screen knows which movements the body loads')
  ok(
    /canLogSet\(needsWeight && !bodyLoaded \? weightEntry : null, repsEntry\)/.test(page),
    'and does not demand a load on one',
    'without this, suggesting nothing disables the Log Set button entirely',
  )
  ok(
    /boxPlaceholder\(weightEntry, bodyLoaded \? null : prevWeight,/.test(page),
    'and the placeholder does not fall through to last session\u2019s number',
    'which is the bodyweight this change exists to stop echoing',
  )
  ok(/bodyLoaded \? 'Added \(lbs\)' : 'Weight \(lbs\)'/.test(page), 'the column says what the box is for')
  ok(/bodyLoaded \? 'body' : 'lbs'/.test(page), 'and so does the empty box')
}

console.log('\nAND IT DOES NOT BECOME A RECORD\n')
{
  const page = read('app/studio/programs/page.tsx')
  /* Through to the END of the notify fetch: the email is the last thing in
     this path and the first draft of this slice stopped just short of it,
     so the check that the email is guarded passed on an empty tail. */
  const at = page.indexOf('const loadIsBody =')
  const end = page.indexOf('}).catch(() => {})', at)
  const block = at < 0 || end < 0 ? '' : page.slice(at, end)
  ok(at >= 0 && end > at && block.length > 0, 'found the record path to inspect')
  /* 4,490 chars today. The bound is here to catch a slice that runs away
     into the rest of a 7,000-line file, not to police this one. */
  ok(block.length < 5200, 'and the slice is that path, not the rest of the screen', `${block.length} chars`)
  ok(/pr-notify/.test(block), 'and it reaches as far as the email', 'a short slice would pass the email check vacuously')

  ok(/loadIsActuallyBodyweight\(displayName, w, bodyWeightLb, equipLookup\)/.test(block), 'the record path asks the same question')
  ok(/judgeSet\(\{ weight: loadIsBody \? 0 : \(w as number\), reps: r \}/.test(block), 'a bodyweight figure is not judged as a load')
  ok(/const storedWeight = loadIsBody \? 0 : \(w as number\)/.test(block), 'nor stored as one')
  ok(
    !/weight: w \?\? 0/.test(block),
    'and no path round the back still passes the raw number',
    'the celebration headline and the email to Anthony both took it',
  )
  ok(/weight: storedWeight \|\| 0, reps: r, previousWeight/.test(block), 'including the email Anthony gets')
}

console.log(`\n${failed === 0 ? `All ${passed} checks passed.` : `${failed} CHECKS FAILED`}\n`)
process.exit(failed === 0 ? 0 : 1)
