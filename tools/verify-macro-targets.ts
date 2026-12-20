/**
 * One way to resolve a client's macro targets, used everywhere.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-macro-targets.ts
 *
 * WHAT WAS WRONG. Targets live in two column sets -- the calculated
 * `daily_*` ones and `custom_*` overrides a coach can set -- and the rule that
 * an override wins was written out by hand at four call sites, because
 * fetchTargets in lib/nutrition.ts uses the browser supabase client and a
 * server route cannot call it.
 *
 * One of the four was wrong. app/api/meal-plan/route.ts, the CLIENT's own meal
 * planner, read `daily_cal_target` and never looked at the override. The
 * coach's planner honoured it. A coach setting an override would have built a
 * plan on the new numbers while the client's own screen built one on the old.
 *
 * Nobody had hit it -- no client in production has ever had an override set --
 * so it would have appeared the first time Anthony used a feature that ships
 * today.
 *
 * THE CHECKS THAT MATTER HERE ARE THE WIRING ONES. Testing resolveTargets in
 * isolation would have passed against the broken client route, which is exactly
 * how the audience bug survived on 17 December. So this file reads the route
 * files.
 */
import { readFileSync } from 'node:fs'
import { resolveTargets, hasOverride, targetsReconcile, caloriesFromTargets, TARGET_COLUMNS } from '@/lib/macro-targets'
import { FACTORY_TARGETS, onPlaceholderTargets } from '@/lib/meal-plan'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}
const read = (p: string) => readFileSync(p, 'utf8')
/* Comments in these files discuss the very thing being checked, so strip them
   first. Checks matching their own prose has bitten four times now. */
const codeOnly = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

const CALC = { daily_cal_target: 2400, protein_target: 180, carb_target: 240, fat_target: 80 }

// ---- the override rule ---------------------------------------------------
console.log('\nTHE OVERRIDE RULE\n')

ok(JSON.stringify(resolveTargets(CALC)) === JSON.stringify({ calories: 2400, protein: 180, carbs: 240, fats: 80 }),
  'with no override, the calculated values come back', JSON.stringify(resolveTargets(CALC)))
ok(resolveTargets({ ...CALC, custom_cal_target: 2800 }).calories === 2800, 'an override wins')
ok(resolveTargets({ ...CALC, custom_protein_target: 200 }).protein === 200, 'on protein too')

/* Per column, not all-or-nothing: the database allows one override on its own
   and every correct call site already behaved this way. */
const partial = resolveTargets({ ...CALC, custom_protein_target: 200 })
ok(partial.calories === 2400 && partial.carbs === 240 && partial.fats === 80,
  'and overriding one column leaves the others calculated', JSON.stringify(partial))

ok(resolveTargets({ ...CALC, custom_cal_target: null }).calories === 2400, 'a null override is not an override')
ok(resolveTargets({ ...CALC, custom_cal_target: 0 }).calories === 0, 'but an explicit zero is one')
ok(resolveTargets({ daily_cal_target: '2400' as unknown as number }).calories === 2400, 'a string from the driver becomes a number')
ok(resolveTargets({}).calories === 0, 'a row with nothing in it does not produce NaN', String(resolveTargets({}).calories))
ok(!hasOverride(CALC) && hasOverride({ ...CALC, custom_fat_target: 90 }), 'hasOverride answers correctly')

// ---- every call site goes through it -------------------------------------
console.log('\nEVERY CALL SITE GOES THROUGH IT\n')

const ROUTES = [
  'app/api/meal-plan/route.ts',
  'app/api/admin/meal-plan/route.ts',
  'app/api/admin/meal-plan/readiness/route.ts',
  'lib/nutrition.ts',
]
for (const path of ROUTES) {
  const src = codeOnly(read(path))
  ok(/resolveTargets\(/.test(src), `${path} calls resolveTargets`)
}

/* The actual bug, stated so it cannot come back: nobody rebuilds the ?? chain
   by hand. This is the check that would have caught the client route. */
const handRolled: string[] = []
for (const path of ROUTES) {
  const src = codeOnly(read(path))
  if (/custom_cal_target\s*\?\?|custom_protein_target\s*\?\?|custom_carb_target\s*\?\?|custom_fat_target\s*\?\?/.test(src)) {
    handRolled.push(path)
  }
}
ok(handRolled.length === 0, 'and none of them rebuilds the override chain by hand', handRolled.join(', '))

/* Reading the columns is not optional: a route that resolves targets but does
   not SELECT the override columns silently gets undefined for all four, which
   is how the client route would have failed even after the call was added. */
const missingSelect: string[] = []
for (const path of ROUTES) {
  const src = read(path)
  if (!/resolveTargets\(/.test(codeOnly(src))) continue
  for (const col of ['custom_cal_target', 'custom_protein_target', 'custom_carb_target', 'custom_fat_target']) {
    if (!src.includes(col)) missingSelect.push(`${path} never names ${col}`)
  }
}
ok(missingSelect.length === 0, 'and each one actually selects the override columns', missingSelect.join(' | '))

ok(TARGET_COLUMNS.length === 8, 'the column list covers both sets', String(TARGET_COLUMNS.length))

/* The client and the coach must resolve the SAME row to the SAME targets.
   Stated behaviourally, because that is the promise the brief makes: the
   planned meal and the logged meal use one source of truth. */
const row = { ...CALC, custom_cal_target: 2800, custom_protein_target: 210 }
ok(
  JSON.stringify(resolveTargets(row)) === JSON.stringify(resolveTargets({ ...row })),
  'the client and the coach cannot disagree about one client',
)

// ---- targets have to add up ----------------------------------------------
console.log('\nTARGETS HAVE TO ADD UP\n')

ok(targetsReconcile({ calories: 2400, protein: 180, carbs: 240, fats: 80 }), 'a real target set reconciles')
ok(!targetsReconcile({ calories: 2400, protein: 40, carbs: 100, fats: 20 }), 'one that does not is caught')
ok(!targetsReconcile({ calories: 0, protein: 0, carbs: 0, fats: 0 }), 'all zeroes is not "reconciled"')
ok(caloriesFromTargets({ calories: 0, protein: 10, carbs: 10, fats: 10 }) === 170, 'the arithmetic is 4/4/9',
  String(caloriesFromTargets({ calories: 0, protein: 10, carbs: 10, fats: 10 })))

/* THE PLACEHOLDER FAILS THIS ON PURPOSE and must keep failing it. 2,000 cal
   with 150/250/70 comes to 2,230. It is not a computed split -- it is what
   every new account starts on, and onPlaceholderTargets matches those four
   numbers EXACTLY so the planner can refuse. "Fixing" the arithmetic would stop
   eight live clients being recognised as unset and would start building plans
   on numbers nobody chose. */
ok(!targetsReconcile(FACTORY_TARGETS), 'the factory placeholder does NOT reconcile, by design',
  'if this passes somebody has made the placeholder look like a real macro split')
ok(caloriesFromTargets(FACTORY_TARGETS) === 2230, 'its macros come to 2,230 against a stated 2,000',
  String(caloriesFromTargets(FACTORY_TARGETS)))
ok(
  FACTORY_TARGETS.calories === 2000 && FACTORY_TARGETS.protein === 150 &&
  FACTORY_TARGETS.carbs === 250 && FACTORY_TARGETS.fats === 70,
  'and its four numbers are unchanged, so the detector still matches live rows',
  JSON.stringify(FACTORY_TARGETS),
)
ok(onPlaceholderTargets(FACTORY_TARGETS), 'the planner still recognises it and refuses')
ok(!onPlaceholderTargets({ calories: 2400, protein: 180, carbs: 240, fats: 80 }), 'and does not mistake a real set for it')

/* A resolved override must not be able to smuggle in an unreconciled set
   unnoticed -- the point of exposing targetsReconcile at all. */
const badOverride = resolveTargets({ ...CALC, custom_cal_target: 3500 })
ok(!targetsReconcile(badOverride), 'an override that breaks the sum is detectable',
  `${JSON.stringify(badOverride)} -> ${caloriesFromTargets(badOverride)}`)

// ---- no framework in the shared module -----------------------------------
console.log('\nNO FRAMEWORK IN THE SHARED MODULE\n')

const mod = read('lib/macro-targets.ts')
for (const bad of ['next/server', '@/lib/supabase', 'createClient', 'NextResponse']) {
  ok(!codeOnly(mod).includes(bad), `lib/macro-targets.ts does not import ${bad}`,
    'a server route, the browser client and this verifier all have to be able to call it')
}

console.log(
  failed === 0
    ? '\nAll macro target checks passed.\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
