/**
 * Read-only: compare every existing client's stored nutrition targets against
 * what the corrected engine would produce now.
 *
 * Nothing is written. This exists so Anthony can see, before any client does,
 * whose numbers move and by how much — particularly anyone whose stored target
 * sits below a floor the new engine would have refused to go under.
 */
import { readFileSync } from 'node:fs'
import pg from 'pg'

function loadLocalEnv() {
  let raw
  try {
    raw = readFileSync(new URL('../../.env.local', import.meta.url), 'utf8')
  } catch {
    return
  }
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line)
    if (!m || process.env[m[1]] !== undefined) continue
    let v = m[2].trim()
    if (v.length > 1 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) v = v.slice(1, -1)
    process.env[m[1]] = v
  }
}
loadLocalEnv()

const { calculateNutritionTargets, validateSetup } = await import('../../lib/nutrition-goals.ts')

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
})
await client.connect()

const { rows } = await client.query(`
  select name, current_weight, goal_weight, height, age, sex, activity_level, nutrition_goal,
         daily_cal_target, protein_target, fat_target, carb_target, custom_cal_target
  from public.users
  where nutrition_goal_setup_complete = true
  order by name`)

const W = (s, n) => String(s ?? '').padEnd(n)
console.log(`\n${rows.length} clients with nutrition setup complete\n`)
console.log(
  W('CLIENT', 18), W('CAL', 13), W('PROTEIN', 12), W('FAT', 11), W('CARB', 13),
  W('CLAMP', 14), W('OUTSIDE AMDR', 18), 'NOTE'
)
console.log('-'.repeat(130))

let moved = 0
let clamped = 0
for (const r of rows) {
  const setup = {
    currentWeight: Number(r.current_weight),
    goalWeight: Number(r.goal_weight),
    height: Number(r.height),
    age: Number(r.age),
    sex: r.sex,
    activityLevel: r.activity_level,
    goal: r.nutrition_goal,
  }
  const errs = validateSetup(setup)
  if (errs.length) {
    console.log(W(r.name, 18), W(r.daily_cal_target, 8), 'would now be REJECTED:', errs[0].slice(0, 50))
    continue
  }
  const next = calculateNutritionTargets(setup)
  const oldCal = Number(r.daily_cal_target)
  const oldP = Number(r.protein_target)
  const oldF = Number(r.fat_target)
  const oldC = Number(r.carb_target)
  const notes = []
  if (r.custom_cal_target !== null) notes.push('coach override in force')
  const floor = r.sex === 'female' ? 1200 : r.sex === 'male' ? 1500 : 1350
  if (oldCal < floor) notes.push(`OLD TARGET WAS BELOW ${floor} FLOOR`)
  if (next.clamp) clamped++
  if (Math.abs(next.dailyCalories - oldCal) > 25 || Math.abs(next.proteinGrams - oldP) > 5) moved++

  // Fat and carbohydrate are shown because the macro SPLIT can move while the
  // calorie target does not. That is exactly what the 6 Dec 2026 removal of
  // the 0.3 g/lb fat floor did, and a report that only printed calories and
  // protein would have shown nothing at all for the two clients it affected.
  const arrow = (a, b) => (a === b ? `${a}g` : `${a}->${b}g`)
  console.log(
    W(r.name, 18),
    W(arrow(oldCal, next.dailyCalories).replace(/g$/, ''), 13),
    W(arrow(oldP, next.proteinGrams), 12),
    W(arrow(oldF, next.fatGrams), 11),
    W(arrow(oldC, next.carbGrams), 13),
    W(next.clamp ?? '-', 14),
    W(next.outsideAmdr.length ? next.outsideAmdr.join(',') : '-', 18),
    notes.join(' | ')
  )
}

console.log(`\n${moved} of ${rows.length} would see a meaningful change. ${clamped} hit a guardrail.`)
console.log('Nothing was written.\n')
console.log('OUTSIDE AMDR lists any macro outside the Institute of Medicine band for')
console.log('adults (fat 20-35%, protein 10-35%, carbohydrate 45-65% of calories). It is')
console.log('information, not an error: see CONF-003 in lib/research.ts for why a client')
console.log('losing fat can sit outside a general-population range and be correct.\n')
await client.end()
