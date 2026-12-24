/**
 * Holds lib/food-log-quality.ts to the real food log, and the real food log to
 * what brief section 14 asks of it.
 *
 * TWO JOBS, and they fail differently. The synthetic half pins the pure
 * functions: reconciliation arithmetic, the thresholds, the severity choices,
 * the provenance vocabulary. The live half MEASURES production and reports —
 * a figure moving there is news, not a bug, and the assertions are confined to
 * things that would be defects at any size of data set.
 *
 * THE ASSERTION THAT MATTERS MOST is the one on the write paths: every call to
 * addFoodLog must pass a source. All 214 rows written before 6 Dec 2026 have
 * source null because the parameter did not exist, and the cheapest way for
 * that to happen again is a new logging path that forgets. So the source files
 * are read and checked, not just the types — a required field catches it at
 * compile time, and this catches somebody making it optional again.
 *
 * Needs DATABASE_URL for the live half. Without it the synthetic half still
 * runs and the live half is skipped loudly.
 */
import { readFileSync } from 'node:fs'
import {
  FOOD_LOG_SOURCES,
  RECONCILE_NOTE_PCT,
  RECONCILE_WARN_PCT,
  PARTIAL_DAY_CALORIES,
  KCAL_PER_G,
  caloriesFromMacros,
  reconcile,
  reviewFoodLog,
  reviewDay,
  trustOf,
  sourceLabel,
  needsEstimateMark,
  type FoodLogLike,
} from '../lib/food-log-quality.ts'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const g = (label: string, ok: boolean, detail = '') => {
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 58), detail)
}
const eq = (label: string, got: any, want: any) => g(label, got === want, got === want ? String(got) : `got ${got}, expected ${want}`)

const row = (over: Partial<FoodLogLike> = {}): FoodLogLike => ({
  foodName: 'test food',
  calories: 200,
  protein: 10,
  carbs: 20,
  fats: 8,
  source: 'usda',
  servingSize: '100 g',
  ...over,
})

/* ── Atwater arithmetic ────────────────────────────────────────────────── */
console.log('ATWATER FACTORS\n')
eq('protein is 4 kcal/g', KCAL_PER_G.protein, 4)
eq('carbohydrate is 4 kcal/g', KCAL_PER_G.carbs, 4)
eq('fat is 9 kcal/g', KCAL_PER_G.fats, 9)
eq('10p 20c 8f derives to 192', caloriesFromMacros({ protein: 10, carbs: 20, fats: 8 }), 192)
eq('all zero derives to 0', caloriesFromMacros({ protein: 0, carbs: 0, fats: 0 }), 0)

/* ── Reconciliation ────────────────────────────────────────────────────── */
console.log('\nRECONCILIATION\n')
{
  const r = reconcile({ calories: 200, protein: 10, carbs: 20, fats: 8 })
  eq('200 stated vs 192 derived agrees', r.verdict, 'agrees')
  eq('  and reports the 4% gap', r.errorPct, 4)
  eq('  signed difference points the right way', r.difference, -8)
}
{
  // The real worst row in production: "creamy pasta with apple dessert".
  const r = reconcile({ calories: 450, protein: 24, carbs: 45, fats: 72 })
  eq('450 stated vs 924 derived warns', r.verdict, 'warn')
  g('  and the gap is the one measured live', r.errorPct !== null && r.errorPct > 100, `${r.errorPct}%`)
  g('  with the sign saying the macros imply MORE', r.difference > 0, `${r.difference} cal`)
}
{
  // Exactly on each threshold, so an off-by-one in the comparison shows up.
  const atNote = reconcile({ calories: 100, protein: 0, carbs: 0, fats: 110 / 9 })
  eq(`${RECONCILE_NOTE_PCT}% exactly still agrees`, atNote.verdict, 'agrees')
  const pastNote = reconcile({ calories: 100, protein: 0, carbs: 0, fats: 111 / 9 })
  eq(`just past ${RECONCILE_NOTE_PCT}% is a note`, pastNote.verdict, 'note')
  const atWarn = reconcile({ calories: 100, protein: 0, carbs: 0, fats: 125 / 9 })
  eq(`${RECONCILE_WARN_PCT}% exactly is still a note`, atWarn.verdict, 'note')
  const pastWarn = reconcile({ calories: 100, protein: 0, carbs: 0, fats: 126 / 9 })
  eq(`just past ${RECONCILE_WARN_PCT}% warns`, pastWarn.verdict, 'warn')
}
{
  // A genuine zero-calorie food. Dividing by it would be the obvious bug.
  const r = reconcile({ calories: 0, protein: 0, carbs: 0, fats: 0 })
  eq('a zero-calorie row is not applicable, not an error', r.verdict, 'not_applicable')
  eq('  and errorPct is null rather than Infinity or NaN', r.errorPct, null)
}
g('reconcile never resolves which number is wrong',
  !Object.keys(reconcile(row())).some((k) => /corrected|fixed|resolved/i.test(k)),
  'it reports the gap and leaves both numbers alone, by design')

/* ── Provenance vocabulary ─────────────────────────────────────────────── */
console.log('\nPROVENANCE\n')
/* A tripwire, and it caught the right thing: 'plan' was added on 16 December
   for meals logged straight from a generated plan. Moved deliberately, in the
   same commit, which is what makes adding a provenance value a reviewable act
   rather than a silent one. Every new source still has to earn a trust level
   and a client-facing label in the loop below. */
eq('eight sources', FOOD_LOG_SOURCES.length, 8)
for (const s of FOOD_LOG_SOURCES) {
  g(`${W(s, 8)} has a trust level and a client-facing label`,
    trustOf(s) !== 'unknown' && sourceLabel(s) !== sourceLabel(null),
    `${trustOf(s)} — "${sourceLabel(s)}"`)
}
eq('null is unknown, not silently trusted', trustOf(null), 'unknown')
eq('an unrecognised string is unknown too', trustOf('wikipedia'), 'unknown')
eq('usda is a database figure', trustOf('usda'), 'database')
eq('off (a product label) is too', trustOf('off'), 'database')
eq('mixed is partial', trustOf('mixed'), 'partial')
eq('gpt is an estimate', trustOf('gpt'), 'estimated')
eq('a hand-typed number is an estimate as well', trustOf('manual'), 'estimated')
eq('so is a hand-edited lookup', trustOf('edited'), 'estimated')
eq('a repeat inherits rather than resolving', trustOf('repeat'), 'inherited')

// The client-facing mark is narrower than the analysis trust level, and the
// difference is deliberate. Asserted so nobody "tidies" the two together.
g('the client sees a mark only where the APP estimated',
  needsEstimateMark('gpt') && needsEstimateMark('mixed'),
  'gpt and mixed are marked')
g('  and not on numbers the client typed themselves',
  !needsEstimateMark('manual') && !needsEstimateMark('edited'),
  'they know where those came from; they put them there')
g('  and not on the 214 rows with no provenance recorded',
  !needsEstimateMark(null),
  'they may well have been lookups — marking them would invent a fact')
g('  and not on a database figure',
  !needsEstimateMark('usda') && !needsEstimateMark('off'), '')

/* ── Findings on a row ─────────────────────────────────────────────────── */
console.log('\nROW FINDINGS\n')
const codes = (r: FoodLogLike) => reviewFoodLog(r).map((f) => f.code).sort()

g('a clean USDA row says nothing', codes(row()).length === 0, JSON.stringify(codes(row())))
g('a row of four zeros warns',
  reviewFoodLog(row({ calories: 0, protein: 0, carbs: 0, fats: 0 }))
    .some((f) => f.code === 'all_zero' && f.severity === 'warn'),
  'nine live rows look like this and at least one is not really zero-calorie')
g('  and a genuine zero-calorie drink cannot be told apart from it',
  reviewFoodLog(row({ foodName: 'Coca-Cola Zero', calories: 0, protein: 0, carbs: 0, fats: 0 }))
    .some((f) => f.code === 'all_zero'),
  'which IS the finding — the row cannot carry the difference')
g('a null source is a note, not a warning',
  reviewFoodLog(row({ source: null })).some((f) => f.code === 'no_provenance' && f.severity === 'note'),
  'nothing is wrong with the row; it just cannot be vouched for')
g('an estimated row is noted as an estimate',
  reviewFoodLog(row({ source: 'gpt', confidence: 'low' }))
    .some((f) => f.code === 'estimated_values' && f.severity === 'note'),
  'an estimate the client accepted beats an unlogged meal')
g('  and the note carries the confidence when there is one',
  reviewFoodLog(row({ source: 'gpt', confidence: 'low' }))
    .some((f) => f.code === 'estimated_values' && /confidence low/.test(f.detail)), '')
g('a contradictory row warns',
  reviewFoodLog(row({ calories: 450, protein: 24, carbs: 45, fats: 72 }))
    .some((f) => f.code === 'macros_disagree' && f.severity === 'warn'),
  'one of the two numbers is wrong and both are being counted')
g('  and the warning refuses to say which one',
  reviewFoodLog(row({ calories: 450, protein: 24, carbs: 45, fats: 72 }))
    .some((f) => f.code === 'macros_disagree' && /nothing here changes either number/.test(f.detail)), '')
g('a missing serving size is noted',
  reviewFoodLog(row({ servingSize: null })).some((f) => f.code === 'no_serving_size'),
  'macros cannot be re-scaled or sanity-checked without it')
g('a USDA row is never marked as an estimate',
  !reviewFoodLog(row({ source: 'usda' })).some((f) => f.code === 'estimated_values'), '')

/* ── Findings on a day ─────────────────────────────────────────────────── */
console.log('\nDAY FINDINGS\n')
{
  // Priya Raman's real average: 390 calories across a logged day.
  const day = reviewDay([
    row({ foodName: 'iced coffee', calories: 8, protein: 0, carbs: 2, fats: 0 }),
    row({ foodName: 'protein bar', calories: 190, protein: 20, carbs: 18, fats: 6 }),
    row({ foodName: 'salad', calories: 192, protein: 6, carbs: 12, fats: 13 }),
  ], 1400)
  g('a 390-calorie day is read as partial, not as a deficit',
    day.looksPartial && day.findings.some((f) => f.code === 'partial_day' && f.severity === 'warn'),
    `${day.totalCalories} cal over ${day.entries} entries`)
  g('  and the finding names the target it is being read against',
    day.findings.some((f) => f.code === 'partial_day' && /target of 1400/.test(f.detail)), '')
  g('  which is section 15 outright: missing logs are not an empty stomach',
    day.findings.some((f) => f.code === 'partial_day' && /not finished/.test(f.detail)), '')
}
{
  const day = reviewDay([
    row({ calories: 700, protein: 40, carbs: 70, fats: 25 }),
    row({ calories: 800, protein: 50, carbs: 80, fats: 28 }),
    row({ calories: 600, protein: 30, carbs: 60, fats: 22 }),
  ], 2100)
  g('a complete day says nothing about completeness',
    !day.looksPartial && !day.findings.some((f) => f.code === 'partial_day'),
    `${day.totalCalories} cal`)
}
{
  const day = reviewDay([row({ calories: 1200, protein: 70, carbs: 120, fats: 44 })], 2000)
  g('one big entry clears the threshold but is still noted',
    !day.looksPartial && day.findings.some((f) => f.code === 'single_entry_day' && f.severity === 'note'),
    'plausible as one large meal, unlikely to be the whole day')
}
{
  const day = reviewDay([
    row({ calories: 900, source: 'gpt', protein: 50, carbs: 90, fats: 32 }),
    row({ calories: 300, source: 'usda', protein: 20, carbs: 30, fats: 10 }),
  ], 1800)
  g('a mostly-estimated day is noted',
    day.findings.some((f) => f.code === 'mostly_estimated'),
    `${Math.round(day.estimatedShare * 100)}% of calories estimated`)
  eq('  and the share is computed by calories, not by row count', day.estimatedShare, 0.75)
}
{
  const day = reviewDay([
    row({ calories: 450, protein: 24, carbs: 45, fats: 72 }),
    row({ calories: 500, protein: 30, carbs: 50, fats: 18 }),
  ], 1800)
  g('a day whose own totals contradict each other warns',
    day.findings.some((f) => f.code === 'day_disagrees' && f.severity === 'warn'),
    'both totals are shown to the client and cannot both be right')
}
eq('an empty day is not called partial', reviewDay([], 2000).looksPartial, false)
eq('  and produces no findings at all', reviewDay([], 2000).findings.length, 0)

/* ── The write paths must all record provenance ────────────────────────── */
console.log('\nEVERY WRITE PATH RECORDS WHERE THE NUMBERS CAME FROM\n')
{
  const nutritionLib = readFileSync('lib/nutrition.ts', 'utf8')
  g('source is a REQUIRED field on AddFoodInput',
    /\n  source: FoodLogSource\b/.test(nutritionLib),
    'optional is what let 214 rows be written without one')
  g('addFoodLog writes it',
    /source: input\.source/.test(nutritionLib), '')
  g('addFoodLog writes confidence too',
    /confidence: confidenceFor\(input\.source, input\.confidence\)/.test(nutritionLib),
    'through the guard, not straight through')
  // This used to pin the literal `confidence: input.confidence ?? null`, which
  // was the line the comment above it contradicted: the comment said a lookup
  // has no confidence to report and the code wrote whatever it was handed. A
  // barcode scan on 7 Dec landed as source 'off' with confidence 'high' and
  // the live half of this suite caught it. Now the rule is a function.
  g('  and a lookup cannot carry one',
    /function confidenceFor\(/.test(nutritionLib) &&
      /trust === 'estimated' \|\| trust === 'partial' \? confidence : null/.test(nutritionLib),
    'enforced in code, not asserted in a comment')
  g('a hand edit re-stamps the row as edited',
    /source: 'edited' satisfies FoodLogSource/.test(nutritionLib),
    'leaving it claiming usda after an overwrite would make the provenance a lie')
  g('  and clears the confidence with it',
    /source: 'edited' satisfies FoodLogSource,\s*\r?\n\s*confidence: null/.test(nutritionLib),
    'the pipeline’s confidence in its own estimate says nothing about a typed number')
  g('every food_logs read goes through one column list',
    (nutritionLib.match(/\.select\(FOOD_LOG_COLUMNS\)/g) ?? []).length === 3 &&
      /source, confidence'/.test(nutritionLib),
    'so provenance cannot be dropped by one caller')

  // Count the call sites and insist each one passes a source. A new logging
  // path that forgets is the exact failure this file exists to prevent.
  const callers = ['app/studio/nutrition/page.tsx', 'components/studio/FoodSearchSheet.tsx']
  let sites = 0
  for (const f of callers) {
    const src = readFileSync(f, 'utf8')
    /* addFoodLogSafely since 24 Dec 2026, when the food queue landed and
       every screen moved to the one write that cannot lose the row. The rule
       below is unchanged and still the point: a call that forgets `source`
       writes a row whose numbers have no provenance. */
    for (const call of src.split('addFoodLogSafely({').slice(1)) {
      sites++
      // A fixed window rather than a search for the closing brace. The first
      // attempt cut at the first `})`, which in FoodSearchSheet falls inside
      // a template literal — `${selected.brand})` — and truncated the body
      // before the field being looked for. Matching braces properly is not
      // worth it here; a window comfortably longer than any of these calls is.
      const body = call.slice(0, 900)
      g(`  ${f.split('/').pop()} call ${sites} passes a source`,
        /\n\s+source: /.test(body),
        (body.match(/\n\s+source: ([^,\n]+)/) ?? ['', '?'])[1].trim())
    }
  }
  eq('three call sites in all', sites, 3)
}
{
  const page = readFileSync('app/studio/nutrition/page.tsx', 'utf8')
  g('a lookup that was then hand-edited records edited, not the lookup',
    /macroFieldsTouchedRef\.current \? 'edited' : analysisSource/.test(page),
    'the ref already existed; capturing it costs nothing')
  g('a blank calorie field is refused rather than saved as 0',
    /addForm\.calories\.trim\(\) === '' \? NaN/.test(page) &&
      !/calories: parseInt\(addForm\.calories\) \|\| 0/.test(page),
    'parseInt("") || 0 is how nine rows of four zeros got written')
  g('  and a real zero-calorie food can still be logged',
    /or 0 if it really has none/.test(page),
    'the client is told to type 0 rather than leave it empty')
}
{
  const migration = readFileSync('supabase/migrations/20261206_food_log_provenance.sql', 'utf8')
  g('the migration adds confidence', /add column if not exists confidence/.test(migration), '')
  g('  and documents the vocabulary on the column',
    /comment on column public\.food_logs\.source/.test(migration), '')
  g('  and says not to backfill the existing rows',
    /do not backfill/i.test(migration),
    'a guessed provenance is worse than an admitted blank')
  g('  and warns that calories need not equal the macros',
    /NOT guaranteed to equal/.test(migration), '')
  g('no CHECK constraint on source',
    !/check\s*\(\s*source/i.test(migration),
    'a bad deploy should fail the deploy, not the client logging a sandwich')
}

/* ── Live measurement ──────────────────────────────────────────────────── */
console.log('\nTHE REAL FOOD LOG\n')

const url = (() => {
  try {
    const raw = readFileSync('.env.local', 'utf8')
    for (const line of raw.split(/\r?\n/)) {
      const m = /^\s*DATABASE_URL\s*=\s*(.*)$/.exec(line)
      if (!m) continue
      let v = m[1].trim()
      if (v.length > 1 && ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'")))) v = v.slice(1, -1)
      return v
    }
  } catch {
    /* no local env */
  }
  return process.env.DATABASE_URL ?? null
})()

if (!url) {
  console.log('  SKIPPED — no DATABASE_URL. The synthetic checks above still ran.')
} else {
  const pg = (await import('pg')).default
  const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
  await c.connect()
  const { rows } = await c.query(`
    select l.user_id, u.name, l.date, l.food_name, l.calories,
           l.protein, l.carbs, l.fats, l.serving_size, l.source, l.confidence
    from food_logs l join users u on u.id = l.user_id
    order by l.date, l.created_at`)
  await c.end()

  const logs: Array<FoodLogLike & { date: string; who: string }> = rows.map((r: any) => ({
    foodName: r.food_name,
    calories: Number(r.calories),
    protein: Number(r.protein),
    carbs: Number(r.carbs),
    fats: Number(r.fats),
    servingSize: r.serving_size,
    source: r.source,
    confidence: r.confidence,
    date: r.date instanceof Date ? r.date.toISOString().slice(0, 10) : String(r.date),
    who: r.name,
  }))

  console.log(`  ${logs.length} rows logged by ${new Set(logs.map((l) => l.who)).size} people\n`)

  // Provenance coverage. The legacy rows stay null for good; the assertion is
  // that nothing NEW is null, which only has teeth once new rows exist.
  const withSource = logs.filter((l) => l.source)
  const withoutSource = logs.length - withSource.length
  console.log(`  provenance recorded on ${withSource.length} of ${logs.length} rows`)
  if (withSource.length === 0) {
    console.log('    all null — every row predates 6 Dec 2026. Expected until something is logged.')
  } else {
    const bySource = new Map<string, number>()
    for (const l of withSource) bySource.set(l.source!, (bySource.get(l.source!) ?? 0) + 1)
    for (const [s, n] of [...bySource].sort((a, b) => b[1] - a[1])) {
      console.log(`    ${W(s, 8)} ${String(n).padStart(4)}  ${sourceLabel(s)}`)
    }
    g('every recorded source is in the vocabulary',
      [...bySource.keys()].every((s) => (FOOD_LOG_SOURCES as readonly string[]).includes(s)),
      [...bySource.keys()].filter((s) => !(FOOD_LOG_SOURCES as readonly string[]).includes(s)).join(',') || 'all known')
    g('confidence only appears on estimates',
      withSource.every((l) => !l.confidence || trustOf(l.source) === 'estimated' || trustOf(l.source) === 'partial'),
      'a database lookup has no confidence to report')
  }
  console.log(`  ${withoutSource} rows predate provenance recording and are left null deliberately`)

  // Reconciliation across the whole table. These are reported, not asserted:
  // the numbers are the clients' own and will move.
  const priced = logs.filter((l) => l.calories > 0)
  const errs = priced
    .map((l) => ({ l, r: reconcile(l) }))
    .filter((x) => x.r.errorPct !== null)
    .sort((a, b) => b.r.errorPct! - a.r.errorPct!)
  const pctAt = (q: number) => errs.length ? errs[Math.floor((errs.length - 1) * (1 - q))].r.errorPct!.toFixed(1) : '-'
  console.log(`\n  reconciliation across ${priced.length} rows with calories:`)
  console.log(`    median ${pctAt(0.5)}%   p75 ${pctAt(0.75)}%   p90 ${pctAt(0.9)}%   max ${errs[0]?.r.errorPct ?? '-'}%`)
  console.log(`    ${errs.filter((x) => x.r.verdict === 'note').length} notes over ${RECONCILE_NOTE_PCT}%, ${errs.filter((x) => x.r.verdict === 'warn').length} warnings over ${RECONCILE_WARN_PCT}%`)
  for (const x of errs.slice(0, 5)) {
    console.log(`      ${String(x.r.errorPct).padStart(5)}%  ${String(x.r.stated).padStart(4)} stated vs ${String(Math.round(x.r.derived)).padStart(4)} from macros  "${x.l.foodName}"`)
  }

  // THE FINDING THAT JUSTIFIED THE COLUMN. Model-composed dish names
  // reconcile far worse than looked-up foods. Once provenance is recorded this
  // can be split on source instead of on the shape of the name, which is the
  // whole point of recording it.
  const dishy = (n: string) => n === n.toLowerCase() && /\bwith\b|\band\b/i.test(n)
  const mean = (a: typeof errs) => (a.length ? a.reduce((s, x) => s + x.r.errorPct!, 0) / a.length : 0)
  const dishRows = errs.filter((x) => dishy(x.l.foodName))
  const restRows = errs.filter((x) => !dishy(x.l.foodName))
  console.log(`\n  split by whether the name looks model-composed:`)
  console.log(`    dish-style   n=${String(dishRows.length).padStart(3)}  mean ${mean(dishRows).toFixed(1)}% off`)
  console.log(`    everything else n=${String(restRows.length).padStart(3)}  mean ${mean(restRows).toFixed(1)}% off`)
  if (dishRows.length >= 5 && restRows.length >= 5) {
    console.log(`    ${(mean(dishRows) / mean(restRows)).toFixed(1)}x the error, which is why the source column is worth having`)
  }

  // Rows that are entirely zero. A real zero-calorie food and an unfilled form
  // look identical, which is the defect the add-form guard now prevents.
  const zeros = logs.filter((l) => reviewFoodLog(l).some((f) => f.code === 'all_zero'))
  console.log(`\n  ${zeros.length} rows carry no nutrition at all:`)
  for (const z of zeros.slice(0, 12)) console.log(`      ${z.date} ${W(z.who, 18)} "${z.foodName}"`)

  // Day completeness.
  const byDay = new Map<string, Array<FoodLogLike & { who: string }>>()
  for (const l of logs) {
    const k = `${l.who}|${l.date}`
    if (!byDay.has(k)) byDay.set(k, [])
    byDay.get(k)!.push(l)
  }
  const days = [...byDay.entries()].map(([k, rs]) => ({ who: k.split('|')[0], review: reviewDay(rs) }))
  const partial = days.filter((d) => d.review.looksPartial)
  console.log(`\n  ${days.length} logged days, ${partial.length} of them under ${PARTIAL_DAY_CALORIES} calories and read as partial`)
  const perPerson = new Map<string, { n: number; partial: number; cal: number }>()
  for (const d of days) {
    const e = perPerson.get(d.who) ?? { n: 0, partial: 0, cal: 0 }
    e.n++
    e.cal += d.review.totalCalories
    if (d.review.looksPartial) e.partial++
    perPerson.set(d.who, e)
  }
  for (const [who, e] of [...perPerson].sort((a, b) => b[1].n - a[1].n)) {
    console.log(`      ${W(who, 20)} ${String(e.n).padStart(3)} days, avg ${String(Math.round(e.cal / e.n)).padStart(5)} cal, ${e.partial} partial`)
  }

  // The one live assertion worth making, and it is about the engine rather
  // than the data: nothing that decides a calorie target may read logged
  // intake, precisely because so many days are incomplete.
  const adjustment = readFileSync('lib/nutrition-adjustment.ts', 'utf8')
  g('the adjustment engine never reads logged intake',
    !/food_logs|fetchWeeklyCalories|loggedCalories/.test(adjustment),
    'it works from the weight trend and the adherence answers — which is why a partial day cannot move a target')
  const evaluate = readFileSync('lib/nutrition-evaluate.ts', 'utf8')
  g('  nor does the evaluation that feeds it',
    !/food_logs|fetchWeeklyCalories/.test(evaluate),
    `${partial.length} of ${days.length} logged days are partial; reading them as intake would be wrong`)
}

console.log(
  fail === 0
    ? '\nALL FOOD LOG QUALITY CHECKS PASSED\n'
    : `\n*** ${fail} FAILURES ***\n`
)
process.exit(fail === 0 ? 0 : 1)
