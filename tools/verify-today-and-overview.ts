/**
 * Phase 2: what the Today screen answers, and what an exercise card says.
 *
 * Section 3 asks the home screen for block progress, weekly consistency and a
 * nutrition summary. Two of those were already computed and thrown away:
 * `weekOfBlock` was being handed to the AI assistant and never shown to the
 * client it describes, and the trained-days list was fetched purely to work
 * out which session was next.
 *
 * Calories are the delicate one. They came OFF this screen in a deliberate
 * clear-out -- eleven things competed for the first five seconds and the
 * session sat fourth -- so they return as ONE line that links to Food, not as
 * the four tiles, weekly chart and macro breakdown that were removed. The
 * checks below pin that down, because "add a nutrition summary" is exactly
 * the instruction that rebuilds a dashboard by accident.
 *
 * Section 4 names one label directly: replace "3X / Rest" with a real
 * prescription. "Rest" there was a literal word with no value after it -- the
 * duration was never interpolated -- so the row promised a number it did not
 * carry.
 */
import { readFileSync } from 'fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${label}${extra ? '   ' + extra : ''}`)
}
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const codeOnly = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

const today = codeOnly(read('app/studio/page.tsx'))
const prog = codeOnly(read('app/studio/programs/page.tsx'))

console.log('\nWhat Today answers, and what a card says\n')

// --- section 4: the label the brief names ---------------------------------
ok(!/\$\{totalSets\}X\` *\} *\/ Rest/.test(prog) && !/X`} \/ Rest/.test(prog),
  'the "3X / Rest" label is gone')
ok(/sets &middot; \{exercise\.reps\} reps/.test(prog),
  'the collapsed row names sets and reps')
ok(/\{exercise\.rest\} rest/.test(prog), '  and the rest duration it always had')
ok(/\{ex\.sets\} sets &middot; \{ex\.reps\} reps/.test(prog),
  'the pre-start overview names them too')
ok(/\$\{ex\.rest\} rest/.test(prog), '  including rest, so the session can be timed')

// --- section 3: block progress -------------------------------------------
ok(/setBlockWeek\(/.test(today), 'the block week is worked out')
ok(/Week \{blockWeek\.n\}/.test(today), '  and shown to the client it is about')
ok(/blockWeek\.of \? ` of \$\{blockWeek\.of\}`/.test(today), '  with the block length when known')

// --- section 3: exercises AND sets ---------------------------------------
ok(/totalSetsToday/.test(today), 'the session card counts its sets')
ok(/\$\{totalSetsToday\} sets/.test(today), '  and says so beside the exercise count')

// --- section 3: weekly consistency ---------------------------------------
ok(/weekCells/.test(today), 'the week is drawn as cells')
ok(/length: 7/.test(today), '  seven of them')
/* Three states, not two. Drawing only trained-or-not makes a rest day look
   like a missed one -- the same accusation the rest-day copy avoids. */
ok(/c\.trained/.test(today) && /c\.scheduled/.test(today),
  '  distinguishing trained, scheduled and rest')
ok(/localWeekStart/.test(today), '  starting on the same day the rest of the app does')

// --- section 3: nutrition, now the mockup\u2019s three rings ----------------
/* THIS USED TO ASSERT THE OPPOSITE: that Today showed calories and protein
   only, and specifically NOT carbs or fats, so the summary could not grow
   back into the Food dashboard. Anthony supplied a mockup with all three
   rings and asked for it, so the rule changed.

   What has NOT changed is the boundary the old rule was protecting. Today
   shows figures and links to Food; it does not rebuild the weekly chart and
   it does not edit a meal. Those checks are still below, and they are the
   part that actually kept this screen from doubling. */
ok(/setFuel\(/.test(today), 'today\u2019s intake is loaded')
ok(/fuel\.target\.toLocaleString\(\)\} kcal/.test(today), '  shown against the target, in kcal')

/* Every macro has to be drawn against its own goal. A ring with no target
   behind it is decoration: 210 means nothing without 290. */
for (const m of ['protein', 'carbs', 'fats'] as const) {
  const target = m === 'protein' ? 'proteinTarget' : `${m}Target`
  ok(
    new RegExp(`fuel\\.${m}\\b`).test(today) && new RegExp(`fuel\\.${target}\\b`).test(today),
    `  ${m} is shown against its own target`,
  )
}
ok(/<MacroRing/.test(today), '  using the shared ring, not a second hand-rolled one')
ok(/href="\/studio\/nutrition"/.test(today), '  and still linking to Food rather than replacing it')

/* The boundary that survived the change. */
ok(!/fetchWeeklyCalories/.test(today), '  Today does not rebuild the weekly chart')
ok(!/addFoodLog|deleteFoodLog|updateFoodLog/.test(today), '  and cannot edit a meal from here')

/* Water is the one thing Today writes. It must write the SAME row the Food
   screen reads, against the same goal -- 72/100 on one screen and 72/128 on
   the other would make a client trust neither. */
ok(/setWater\(/.test(today), 'water uses the shared helper, not its own write')
const foodScreen = readFileSync('app/studio/nutrition/page.tsx', 'utf8')
/*
 * THIS USED TO COMPARE TWO LITERALS -- a `const WATER_GOAL_OZ = 100` on the
 * Food screen against a "/ 100 oz" on Today -- and assert they matched. It did
 * its job: it is why the two never drifted. But matching literals was always
 * the weaker guarantee, and when the daily game plan needed the same figure a
 * THIRD copy was the obvious next step.
 *
 * The figure now lives once, in lib/nutrition-goals.ts, so the check is now
 * that neither screen keeps its own. That cannot drift at all, rather than
 * being verified not to have drifted yet.
 */
const declaresOwn = (src: string) => /const WATER_GOAL_OZ\s*=/.test(src)
ok(!declaresOwn(foodScreen), '  with the Food screen keeping no copy of the goal')
ok(!declaresOwn(today), '  nor Today')
ok(!/\/ \d+ oz/.test(today), '  and Today hard-coding no figure in its label')
ok(
  foodScreen.includes('WATER_GOAL_OZ') && today.includes('WATER_GOAL_OZ'),
  '  against the same goal the Food screen uses, from one shared constant',
)

// --- the primary action stays above what was added -----------------------
const atStart = today.indexOf('Start Workout')
const atStrip = today.indexOf('Weekly consistency')
const atFuel = today.indexOf('<MacroRing')
ok(atStart > 0 && atStrip > 0 && atFuel > 0, 'all three sections are present',
  `${atStart} / ${atStrip} / ${atFuel}`)
ok(atStart < atStrip && atStart < atFuel,
  'Start Workout still comes before everything added this phase')

console.log(failed === 0 ? '\nAll checks passed.\n' : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
