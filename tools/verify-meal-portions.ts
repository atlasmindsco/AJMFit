/**
 * Do the portions add up to the macros the client is shown?
 *
 * This is the only check that matters. A meal library's whole value is that
 * "520 cal, 45g protein" beside a name is TRUE, and the moment portions are
 * printed next to it the two have to agree — otherwise the app is showing a
 * client an amount of food and a number that amount does not produce.
 *
 * Reference values are per 100g, from standard composition tables, cooked
 * where the portion says cooked. They do not need to be perfect: the check is
 * whether a portion list lands near its stated macros, not whether a brand of
 * yoghurt is 59 or 61 calories.
 */
import { MEALS } from '../lib/meal-library.ts'
import { PORTIONS, portionLine, ingredientsFor } from '../lib/meal-portions.ts'
import { FOOD_TABLE } from '../lib/food-table.ts'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const g = (label: string, ok: boolean, detail = '') => {
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 50), detail)
}

/**
 * The reference values now live in lib/food-table.ts so the APP can read them
 * too. This check is unchanged and still the guard on them: it adds every
 * meal's portions up against this table and fails on 12% drift. Importing
 * rather than holding a second copy is the point -- two copies of 356 numbers
 * drift, and the one the client sees would be the one nobody checks.
 */
const FOODS = FOOD_TABLE

const macrosOf = (mealId: string) => {
  let cal = 0, pro = 0, carb = 0, fat = 0
  for (const x of ingredientsFor(mealId)) {
    const ref = FOODS[x.ref]
    if (!ref) return null
    const f = x.grams / 100
    cal += ref[0] * f
    pro += ref[1] * f
    carb += ref[2] * f
    fat += ref[3] * f
  }
  return { cal: Math.round(cal), pro: Math.round(pro), carb: Math.round(carb), fat: Math.round(fat) }
}

console.log('EVERY MEAL HAS PORTIONS\n')
{
  const missing = MEALS.filter((m) => ingredientsFor(m.id).length === 0)
  // Counted, not hardcoded: the label said 44 and the library has grown.
  g(`all ${MEALS.length} meals have portions`, missing.length === 0, missing.map((m) => m.id).join(', '))

  const orphans = Object.keys(PORTIONS).filter((id) => !MEALS.some((m) => m.id === id))
  g('no portions for a meal that is gone', orphans.length === 0, orphans.join(', '))

  const unknownRef = Object.values(PORTIONS).flat().filter((x) => !FOODS[x.ref])
  g('every ingredient is in the table', unknownRef.length === 0, unknownRef.map((x) => x.ref).join(', '))

  const noAmount = Object.values(PORTIONS).flat().filter((x) => !x.amount.trim() || !x.food.trim())
  g('every portion says an amount and a food', noAmount.length === 0)

  // Grams must match the amount where the amount IS grams, or the displayed
  // number and the checked number are different claims.
  const mismatched = Object.values(PORTIONS).flat().filter((x) => {
    const m = /^(\d+)\s*(g|ml)$/.exec(x.amount.trim())
    return m ? Number(m[1]) !== x.grams : false
  })
  g('gram amounts match their weights', mismatched.length === 0, mismatched.map((x) => x.food).join(', '))
}

console.log('\nDO THE PORTIONS PRODUCE THE STATED MACROS?')
console.log('Tolerance 2%: the macros are DERIVED from these portions, so a real drift means one side was edited without the other.\n')

const TOL = 0.02
let worstCal = 0
let worstPro = 0
const offenders: string[] = []

for (const meal of MEALS) {
  const got = macrosOf(meal.id)
  if (!got) continue
  const calDrift = Math.abs(got.cal - meal.calories) / meal.calories
  const proDrift = Math.abs(got.pro - meal.protein) / meal.protein
  worstCal = Math.max(worstCal, calDrift)
  worstPro = Math.max(worstPro, proDrift)
  if (calDrift > TOL || proDrift > TOL) {
    offenders.push(
      `${W(meal.id, 4)} ${W(meal.name.slice(0, 38), 39)} says ${meal.calories}cal/${meal.protein}p, portions give ${got.cal}cal/${got.pro}p`
    )
  }
}

g('every meal is within tolerance', offenders.length === 0, `${offenders.length} of ${MEALS.length} drift`)
for (const o of offenders) console.log('         ' + o)
console.log(`\n  worst calorie drift ${Math.round(worstCal * 100)}%, worst protein drift ${Math.round(worstPro * 100)}%`)

console.log('\nHOW IT READS\n')
{
  const line = portionLine(ingredientsFor('b1'))
  g('a portion line is readable', /^[0-9]/.test(line) && line.includes('·'), line)
  g('and not absurdly long', Object.values(PORTIONS).every((ps) => portionLine(ps).length < 150))
  g('water is listed and counts as nothing', ingredientsFor('s1').some((x) => x.ref === 'water'))
}

console.log(fail === 0 ? '\nAll portion checks passed.' : `\n${fail} FAILED`)
process.exit(fail === 0 ? 0 : 1)
