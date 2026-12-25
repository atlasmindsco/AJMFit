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

// --- section 3: a nutrition SUMMARY, not the dashboard again -------------
ok(/setFuel\(/.test(today), 'today\u2019s intake is loaded')
ok(/of \{fuel\.target\.toLocaleString\(\)\} kcal/.test(today), '  and shown against the target')
ok(/\{fuel\.proteinTarget\}g protein/.test(today), '  with protein, the one macro that drives coaching')
ok(/href="\/studio\/nutrition"/.test(today), '  linking to Food rather than restating it')
/* The clear-out removed four tiles, a weekly chart and a macro breakdown.
   If any of those reappear here, the summary has become the dashboard. */
ok(!/fetchWeeklyCalories/.test(today), '  and does not rebuild the weekly chart')
ok(!/\{fuel\.carbs|fuel\.fats/.test(today), '  nor the full macro breakdown')

// --- the primary action stays above what was added -----------------------
const atStart = today.indexOf('Start Workout')
const atStrip = today.indexOf('This week')
const atFuel = today.indexOf('Today&rsquo;s fuel')
ok(atStart > 0 && atStrip > 0 && atFuel > 0, 'all three sections are present',
  `${atStart} / ${atStrip} / ${atFuel}`)
ok(atStart < atStrip && atStart < atFuel,
  'Start Workout still comes before everything added this phase')

console.log(failed === 0 ? '\nAll checks passed.\n' : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
