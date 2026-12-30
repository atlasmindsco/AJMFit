/**
 * A weekly average is built only on days that can carry the claim.
 *
 * WHAT THIS STOPS COMING BACK. The nutrition screen averaged every day with
 * any calories at all -- `weekly.filter((d) => d.calories > 0)` -- so one
 * logged apple made a day count as a logged day. Measured on the live logs,
 * 29 Dec 2026: 43 of 67 client-days are only partly logged, and two clients
 * were being shown "Average 513 cal" and "Average 390 cal" across seven and
 * five "logged days". Those are starvation figures, stated as fact, about
 * clients who had simply logged breakfast and stopped.
 *
 * The brief, three lines of it at once: "Do not treat unlogged meals or
 * missing days as zero calorie intake", "Do not infer completeness solely
 * from the number of food entries", and "Never treat incomplete food logs as
 * confirmed calorie consumption".
 *
 * The measurements behind every threshold are in lib/log-completeness.ts and
 * are restated here as literals: importing a module's constants and comparing
 * them to themselves is an assertion that cannot fail.
 */
import { readFileSync } from 'node:fs'
import {
  completenessOf,
  weeklyIntake,
  onTargetDays,
  SLOTS_FOR_SUBSTANTIAL,
  ON_TARGET_BAND,
  type LoggedDaySummary,
} from '../lib/log-completeness.ts'
import { PARTIAL_DAY_CALORIES } from '../lib/food-log-quality.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) {
    passed++
    console.log(`  ✓ ${label}${extra ? `  (${extra})` : ''}`)
  } else {
    failed++
    console.log(`  ✖ ${label}${extra ? `  [${extra}]` : ''}`)
  }
}

const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

const day = (
  calories: number,
  mealsCovered: number,
  entries = Math.max(1, mealsCovered)
): LoggedDaySummary => ({ date: '2026-12-20', calories, mealsCovered, entries })

console.log('\nlogged days: counted only where they can carry the claim\n')

// --- 1. Empty is not zero --------------------------------------------------
console.log('  -- an unlogged day is not a zero-calorie day --')

ok(completenessOf(day(0, 0, 0)) === 'empty', 'nothing logged is empty')
ok(completenessOf({ date: 'x', calories: 500, mealsCovered: 2, entries: 0 }) === 'empty',
  'and so is a day with no entries, whatever the calories say')

/*
 * A DAY OF ZERO-CALORIE ROWS IS ALSO EMPTY, and this was found by mutation
 * testing: dropping the `|| day.calories <= 0` guard passed everything above,
 * because every case had either entries or calories but never rows summing to
 * nothing. It is not hypothetical -- the Phase 2 audit measured 9 rows in
 * food_logs with all four macros at zero. Three such rows across three meal
 * slots would otherwise have been a "substantial" day averaging 0 calories,
 * which is the exact claim this whole file exists to prevent.
 */
ok(completenessOf({ date: 'x', calories: 0, mealsCovered: 3, entries: 3 }) === 'empty',
  'three slots of zero-calorie rows is empty, not a substantial day of nothing')
ok(completenessOf({ date: 'x', calories: 0, mealsCovered: 1, entries: 1 }) === 'empty',
  'and so is a single zero-calorie row')
const zeroRows = weeklyIntake([
  { date: 'a', calories: 0, mealsCovered: 3, entries: 3 },
  { date: 'b', calories: 2100, mealsCovered: 4, entries: 6 },
])
ok(zeroRows.average === 2100,
  'so a zero-calorie day never drags the average down', String(zeroRows.average))
ok(zeroRows.emptyDays === 1 && zeroRows.countedDays === 1,
  'and is counted as empty rather than averaged', `${zeroRows.emptyDays} empty`)
/* Negative calories cannot happen, but the guard should hold if they did. */
ok(completenessOf({ date: 'x', calories: -50, mealsCovered: 3, entries: 3 }) === 'empty',
  'and a negative total is empty too, not substantial')
/*
 * THE DISTINCTION THE BRIEF ASKS FOR. An empty day must never be averaged as
 * a zero, because that would say the client ate nothing. It is excluded, and
 * counted separately so the screen can say how many there were.
 */
const allEmpty = weeklyIntake([day(0, 0, 0), day(0, 0, 0), day(0, 0, 0)])
ok(allEmpty.average === null, 'a week of empty days has NO average, not an average of 0')
ok(allEmpty.emptyDays === 3, 'and they are counted as empty', String(allEmpty.emptyDays))
ok(allEmpty.partialDays === 0, 'not as partial')
ok(allEmpty.note === null, 'and nothing is said about days nobody logged')

// --- 2. Partial is not complete -------------------------------------------
console.log('\n  -- a part of a day is not a day --')

ok(SLOTS_FOR_SUBSTANTIAL === 3, 'three meal slots make a day worth averaging')
ok(completenessOf(day(300, 1)) === 'partial', 'one slot is partial')
ok(completenessOf(day(900, 2)) === 'partial', 'two slots are still partial')
ok(completenessOf(day(900, 3)) === 'substantial', 'three slots are substantial')
ok(completenessOf(day(2000, 4)) === 'substantial', 'and so are four')

/*
 * NOT THE ENTRY COUNT. The brief forbids inferring completeness from it, and
 * measurement agrees: against share of target reached, slots covered
 * correlates at 0.860 and entry count at 0.752. Five snacks is five entries
 * and one slot; it is not a day.
 */
/*
 * THESE TWO MUST CLEAR THE CALORIE FLOOR TO MEAN ANYTHING.
 *
 * They first used 600 calories, and when the shared floor was added they
 * stopped distinguishing: 600 is partial either way, so swapping mealsCovered
 * for entries in the rule passed them both. Mutation testing caught it. A
 * check that entry count is NOT the criterion has to be a day where the two
 * disagree AND the calories are high enough that the floor stays out of it.
 */
ok(completenessOf({ date: 'x', calories: 2000, mealsCovered: 1, entries: 9 }) === 'partial',
  'nine entries in one meal slot is still partial, at 2,000 calories')
ok(completenessOf({ date: 'x', calories: 2000, mealsCovered: 2, entries: 7 }) === 'partial',
  'and seven entries across two slots, at 2,000 calories')
ok(completenessOf({ date: 'x', calories: 1400, mealsCovered: 3, entries: 3 }) === 'substantial',
  'while three entries across three slots is not')

/*
 * THE CALORIE FLOOR, shared with lib/food-log-quality.ts rather than copied.
 * This check first used 600 calories across three slots and expected
 * "substantial" -- the floor caught it, which is the floor doing its job.
 * Three tiny entries across three meal slots is an abandoned log, not a day.
 */
ok(PARTIAL_DAY_CALORIES === 800, 'the shared floor is 800 calories')
ok(completenessOf({ date: 'x', calories: 600, mealsCovered: 3, entries: 3 }) === 'partial',
  'three slots totalling 600 calories is partial, not substantial')
ok(completenessOf({ date: 'x', calories: 799, mealsCovered: 4, entries: 8 }) === 'partial',
  'and so is a four-slot day one calorie under the floor')
ok(completenessOf({ date: 'x', calories: 800, mealsCovered: 3, entries: 3 }) === 'substantial',
  'while a day exactly on the floor clears it')
/*
 * AND THE TWO RULES MUST NOT DISAGREE. Measured over the live data, there is
 * not one day the calorie rule calls partial that coverage calls substantial.
 * That is now structural rather than lucky: a day has to clear both tests.
 */
let contradictions = 0
for (let cal = 0; cal <= 3000; cal += 50) {
  for (let slots = 0; slots <= 4; slots++) {
    const d = { date: 'x', calories: cal, mealsCovered: slots, entries: Math.max(1, slots) }
    const calRulePartial = cal > 0 && cal < PARTIAL_DAY_CALORIES
    if (calRulePartial && completenessOf(d) === 'substantial') contradictions++
  }
}
ok(contradictions === 0,
  'across 305 day shapes, nothing the calorie rule calls partial is called substantial here',
  `${contradictions} contradictions`)

// --- 3. The average -------------------------------------------------------
console.log('\n  -- the average, and what it leaves out --')

const mixed = [
  day(2100, 4),
  day(2300, 3),
  day(150, 1), // the logged apple
  day(0, 0, 0),
  day(400, 2),
]
const week = weeklyIntake(mixed)
ok(week.average === 2200, 'only the substantial days are averaged', String(week.average))
ok(week.countedDays === 2, 'and the count says how many', String(week.countedDays))
ok(week.partialDays === 2, 'partial days are counted apart', String(week.partialDays))
ok(week.emptyDays === 1, 'and empty days apart again', String(week.emptyDays))

/*
 * THE REAL CASE THIS WAS BUILT FOR. Client 36295fb6 was shown 1,292 cal/day
 * across seven "logged days"; four of those days were substantially logged and
 * averaged 1,913. The old rule understated them by 621 cal a day.
 */
const real = [day(2100, 4), day(1800, 3), day(2000, 3), day(1750, 3), day(120, 1), day(200, 1), day(80, 1)]
const oldWay = Math.round(real.reduce((s, d) => s + d.calories, 0) / real.filter((d) => d.calories > 0).length)
const newWay = weeklyIntake(real).average
ok(oldWay < 1300, 'the old rule really did produce a figure near 1,200', String(oldWay))
ok(newWay !== null && newWay > 1850, 'and the new one lands near 1,900', String(newWay))
ok(newWay !== null && newWay - oldWay > 500, 'a difference of over 500 cal a day',
  `${newWay! - oldWay}`)

// --- 4. The exclusions are stated -----------------------------------------
console.log('\n  -- a filtered average says what it filtered --')

ok(week.note !== null, 'a week with partial days says so')
ok(/not in this average/.test(week.note ?? ''), 'and says they are not counted')
ok(/2 other days/.test(week.note ?? ''), 'with the number', week.note?.slice(0, 40))
ok(weeklyIntake([day(2100, 4), day(2300, 3)]).note === null,
  'while a clean week says nothing extra')

const nothingUsable = weeklyIntake([day(150, 1), day(200, 1)])
ok(nothingUsable.average === null, 'no substantial day means no average at all')
ok(/not enough to average/.test(nothingUsable.note ?? ''), 'and the client is told why')
ok(/fills in/.test(nothingUsable.note ?? ''), 'and what would change it')

/*
 * NOT SHAMING. The brief: detect implausible records "without shaming users".
 * A partly logged day is a thing that happened, not a failing.
 */
const allNotes = [week.note, nothingUsable.note, weeklyIntake([day(150, 1)]).note]
  .filter((n): n is string => n !== null)
ok(allNotes.length >= 2, 'there are notes to check', String(allNotes.length))
for (const n of allNotes) {
  ok(!/fail|lazy|should have|you didn|poor|bad|only managed/i.test(n),
    'the wording carries no blame', n.slice(0, 44))
}
ok(allNotes.every((n) => !n.includes('!')), 'and does not shout')

// --- 5. One day set, not two ----------------------------------------------
console.log('\n  -- the two figures are counted on the same days --')

/*
 * "On target 2 of 7" beside an average built from 3 days is the kind of
 * mismatch that makes a client distrust the whole screen, so onTargetDays
 * filters on exactly the same rule.
 */
const t = onTargetDays(mixed, 2200)
ok(t.outOf === week.countedDays, 'the on-target denominator equals the averaged day count',
  `${t.outOf} vs ${week.countedDays}`)
ok(t.onTarget <= t.outOf, 'and the numerator never exceeds it', `${t.onTarget}/${t.outOf}`)
ok(ON_TARGET_BAND === 0.15, 'the band is 15%')
ok(onTargetDays([day(2200, 3)], 2200).onTarget === 1, 'a day on target counts')
ok(onTargetDays([day(2200, 3)], 2200).outOf === 1, 'out of one')
ok(onTargetDays([day(1000, 3)], 2200).onTarget === 0, 'a day well under does not')
/* A partial day on target must not be counted either, or the figure would
   flatter a week that was barely logged. */
ok(onTargetDays([day(2200, 1)], 2200).onTarget === 0,
  'and a partly logged day on target still does not count')
ok(onTargetDays([day(2200, 3)], 0).outOf === 1 && onTargetDays([day(2200, 3)], 0).onTarget === 0,
  'a client with no target gets no on-target claim')

// --- 6. The screen and the query ------------------------------------------
console.log('\n  -- the screen uses it, and the data reaches it --')

const page = read('app/studio/nutrition/page.tsx')
ok(!/weekly\.filter\(\(d\) => d\.calories > 0\)/.test(page),
  'the old any-calorie filter is gone from the screen')
ok(/const week = weeklyIntake\(weekly\)/.test(page), 'the screen calls weeklyIntake')
ok(/onTargetDays\(weekly, targets\.calories\)/.test(page), 'and onTargetDays')
ok(/fully logged/.test(page), 'and says "fully logged" rather than merely "logged"')
ok(/\{week\.note\}/.test(page), 'and renders the note about excluded days')
/*
 * The note is a sentence, so it must be body size -- verify-readable-mobile
 * enforces that too, but a check here names the reason.
 */
const noteBlock = page.slice(page.indexOf('{week.note && ('), page.indexOf('{week.average !== null && (', page.indexOf('{week.note && (')))
ok(/text-body/.test(noteBlock), 'at text-body, because it is a sentence')

/*
 * AND THE QUERY HAS TO SUPPLY IT. A perfect rule fed mealsCovered: 0 would
 * classify every day as partial and show nobody an average -- which would
 * pass every behavioural check above.
 */
const nutrition = read('lib/nutrition.ts')
ok(/mealsCovered: number/.test(nutrition), 'DailyCalories carries meal coverage')
ok(/\.select\('date, calories, meal_id'\)/.test(nutrition),
  'and the query actually fetches meal_id')
ok(/mealsCovered: slotsByDate\[key\]\?\.size \?\? 0/.test(nutrition),
  'and fills it from the distinct slots touched that day')
ok(/entries: entriesByDate\[key\] \?\? 0/.test(nutrition), 'with the entry count alongside')
ok(/if \(row\.meal_id\) \{/.test(nutrition),
  'a null meal_id covers no slot, rather than counting as one')

/*
 * AND THE MODULE HAS TO BUILD, WHICH 172 VERIFIERS DID NOT PROVE.
 *
 * This module first imported its sibling as './food-log-quality.ts'. Node
 * resolves that, so the whole verifier suite passed -- and `next build` then
 * failed type checking with TS5097, because allowImportingTsExtensions is off
 * for the app. The suite is not a substitute for the build. Files under lib/
 * import each other through the '@/lib/...' alias, as lib/nutrition.ts does;
 * only tools/ uses relative paths with the extension, and tools/ is not part
 * of the app build.
 */
const self = read('lib/log-completeness.ts')
const tsExtensionImports = self.match(/^import .* from '\.[^']*\.ts'/gm) ?? []
ok(tsExtensionImports.length === 0,
  'no sibling is imported with a .ts extension, which would pass here and break the build',
  tsExtensionImports.join(' '))
ok(/from '@\/lib\/food-log-quality'/.test(self),
  'the shared calorie floor comes through the project alias')
ok(/if \(day\.calories < PARTIAL_DAY_CALORIES\) return 'partial'/.test(self),
  'and is applied rather than merely imported')

console.log(
  failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED (${passed} passed)\n`
)
process.exit(failed === 0 ? 0 : 1)
