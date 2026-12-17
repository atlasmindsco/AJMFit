/**
 * "Your numbers changed" -- and getting back to a plan you liked.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-plan-history.ts
 *
 * THE BRIEF IS BLUNT ABOUT THIS ONE: do not silently overwrite an existing
 * saved meal plan, and do not automatically destroy the user's previous plan.
 * Both are satisfied by the same fact -- saving INSERTS, so an older plan is
 * never touched -- and that fact is worth nothing if the client cannot tell.
 * So half these checks are about the storage never deleting anything, and the
 * other half are about the screen saying so and offering the way back.
 *
 * The detection already existed: stalenessOf has reported targetsMoved since
 * phase 2. What it could not do was anything about it. A warning a client
 * cannot act on is a warning that teaches them to ignore warnings.
 */
import {
  planAgeDays,
  whatMoved,
  type SavedPlan,
} from '@/lib/meal-plan-store'
import type { MacroTargets } from '@/lib/nutrition'
import { readFileSync, readdirSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}
const codeOnly = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

const route = readFileSync('app/api/meal-plan/route.ts', 'utf8')
const screen = readFileSync('components/studio/nutrition/MyPlan.tsx', 'utf8')
const store = readFileSync('lib/meal-plan-store.ts', 'utf8')

const plan = (t: Partial<MacroTargets>, createdAt = '2026-12-10T12:00:00.000Z'): SavedPlan => ({
  id: 'p1',
  userId: 'u1',
  targets: { calories: 2200, protein: 190, carbs: 220, fats: 62, ...t },
  meals: [],
  totals: { calories: 2200, protein: 190, carbs: 220, fats: 62 },
  builtForPattern: 'none',
  builtForAllergens: [],
  builtBy: null,
  createdAt,
})

// ---- what actually moved -------------------------------------------------
console.log('\nWHAT ACTUALLY MOVED\n')

const same: MacroTargets = { calories: 2200, protein: 190, carbs: 220, fats: 62 }
ok(whatMoved(plan({}), same).length === 0, 'nothing moved means nothing is listed')

const up = whatMoved(plan({}), { ...same, calories: 2500 })
ok(up.length === 1, 'one target moving lists one thing', String(up.length))
ok(up[0].macro === 'calories' && up[0].by === 300, 'with the right size and direction', JSON.stringify(up[0]))
ok(up[0].was === 2200 && up[0].now === 2500, 'and both numbers, so the client can see the change')
ok(up[0].unit === 'cal', 'calories carry their unit')

const down = whatMoved(plan({}), { ...same, protein: 160 })
ok(down[0].by === -30 && down[0].unit === 'g', 'a target going down reads as negative grams', JSON.stringify(down[0]))

/* The reason this exists. The old banner named calories and protein only, so a
   client whose CARB target moved read a message that did not mention the thing
   that had moved. */
const carbsOnly = whatMoved(plan({}), { ...same, carbs: 300 })
ok(carbsOnly.length === 1 && carbsOnly[0].macro === 'carbs', 'a carbs-only change is reported', JSON.stringify(carbsOnly))
const fatsOnly = whatMoved(plan({}), { ...same, fats: 80 })
ok(fatsOnly.length === 1 && fatsOnly[0].macro === 'fats', 'and a fat-only change', JSON.stringify(fatsOnly))

const many = whatMoved(plan({}), { calories: 2300, protein: 195, carbs: 180, fats: 70 })
ok(many.length === 4, 'four moving lists four')
ok(
  Math.abs(many[0].by) >= Math.abs(many[1].by) &&
    Math.abs(many[1].by) >= Math.abs(many[2].by) &&
    Math.abs(many[2].by) >= Math.abs(many[3].by),
  'biggest change first',
  many.map((m) => `${m.macro} ${m.by}`).join(', '),
)
/* Two macros moving by the same amount fall back to alphabetical order, so
   the list does not reshuffle between two renders of identical data. The rule
   matters more than which rule it is; this check pins it so it cannot drift
   into whatever order the macro array happens to be written in. */
const tied = whatMoved(plan({}), { ...same, protein: 200, carbs: 230 })
ok(
  tied.map((m) => m.macro).join() === 'carbs,protein',
  'and a tie is broken the same way every time',
  tied.map((m) => `${m.macro} ${m.by}`).join(', '),
)

// ---- how long ago --------------------------------------------------------
console.log('\nHOW LONG AGO\n')

const now = new Date('2026-12-17T09:00:00Z')
ok(planAgeDays(plan({}, '2026-12-17T08:00:00Z'), now) === 0, 'an hour ago is today')
ok(planAgeDays(plan({}, '2026-12-16T22:00:00Z'), now) === 0, 'and eleven hours ago is still today')
ok(planAgeDays(plan({}, '2026-12-16T08:00:00Z'), now) === 1, 'just over a day ago is one day')
ok(planAgeDays(plan({}, '2026-12-10T09:00:00Z'), now) === 7, 'a week ago is seven')
/* A clock skew should not produce "saved -1 days ago". */
ok(planAgeDays(plan({}, '2026-12-18T09:00:00Z'), now) === 0, 'a plan dated in the future reads as today')
ok(planAgeDays(plan({}, 'not a date'), now) === 0, 'and an unreadable date does not produce NaN days')

// ---- nothing is ever destroyed -------------------------------------------
console.log('\nNOTHING IS EVER DESTROYED\n')

ok(!/\.delete\(\)/.test(store), 'the plan store contains no delete')
ok(!/\.delete\(\)/.test(route), 'and neither does the route')

/* Swept across the whole codebase rather than the two files I happen to have
   changed, because the promise is that a saved plan survives -- and a pruning
   job added in six months somewhere else would break that promise just as
   thoroughly as a delete added here. */
const walk = (dir: string, out: string[] = []): string[] => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.next' || e.name === '.git') continue
    const p = `${dir}/${e.name}`
    if (e.isDirectory()) walk(p, out)
    else if (/\.(ts|tsx|mjs|sql)$/.test(e.name)) out.push(p)
  }
  return out
}
const everywhere = walk('app').concat(walk('lib'), walk('tools'), walk('components'), walk('supabase'))
/* The verifiers themselves are left out, and only them. They match because
   checks about deleting have to contain the word -- this file did, and so did
   the phase 2 store checks. tools/ops stays IN the sweep: an ops script that
   prunes old plans is exactly the thing this is looking for, and it would live
   there. */
const isAChecker = (p: string) => /\/verify-[^/]+\.ts$/.test(p)
const touchesPlans = everywhere.filter((p) => {
  if (isAChecker(p)) return false
  const src = readFileSync(p, 'utf8')
  return /meal_plans/.test(src) && /\.delete\(\)|delete from|DELETE FROM|truncate/i.test(src)
})
ok(
  everywhere.some((p) => p.includes('tools/ops/')),
  'the sweep reaches tools/ops, where a pruning script would live',
  'excluding it would make this check decorative',
)
ok(
  touchesPlans.length === 0,
  `no file in the codebase deletes from meal_plans (${everywhere.length} files swept)`,
  touchesPlans.join(', '),
)
const migration = readFileSync('supabase/migrations/20261216_meal_plans.sql', 'utf8')
ok(
  /on delete cascade/.test(migration),
  'the only cascade is the one that follows a deleted client',
  'their plans going with their account is correct; nothing else removes a plan',
)

/* SAID PLAINLY, because the sweep above is easy to over-read: the policy on
   meal_plans is "for all", and ALL INCLUDES DELETE. Checked live on 17
   December -- one policy, meal_plans_owner_all, cmd ALL, no triggers. So the
   database does not forbid deleting a plan; it permits a client to delete
   their own and nothing in the app ever asks it to. The promise that a saved
   plan survives is kept by the code, which is what the sweep checks, and not
   by the schema. Narrowing the policy to select/insert would move the promise
   into the database, and is worth doing the day anything else writes here. */
ok(
  /for all\s+using/.test(migration),
  'the policy is "for all", which includes delete -- the promise lives in the code, not the schema',
  'stated so nobody reads the sweep above as a database guarantee',
)
ok(
  /meal_plans_owner_all/.test(migration),
  'and that policy is the one checked live',
)

// ---- the plan a save replaces --------------------------------------------
console.log('\nTHE PLAN A SAVE REPLACES\n')

const beforeAt = route.indexOf('const beingReplaced = await currentPlan')
const saveAt = route.indexOf('const stored = await savePlan(')
ok(beforeAt >= 0, 'the route reads what is current before saving')
ok(saveAt >= 0, 'and then saves')
ok(
  beforeAt >= 0 && saveAt >= 0 && beforeAt < saveAt,
  'in that order, so there is something to name',
  'read afterwards it would return the plan just written',
)
ok(
  /replaced:\s*\n\s*beingReplaced && beingReplaced\.id !== stored\.id/.test(route),
  'and the response names it, unless it IS the plan just written',
)
ok(
  /Your previous plan is still in your earlier plans below/.test(screen),
  'the screen tells the client it is still there',
)

/* Deliberately absent. Nothing is being destroyed, and a confirmation dialog
   in front of a reversible act is how people learn to click through dialogs
   that matter. */
const sc = codeOnly(screen)
ok(
  !/are you sure|confirm\(|window\.confirm/i.test(sc),
  'with no "are you sure" in front of a reversible act',
)

// ---- the way back --------------------------------------------------------
console.log('\nTHE WAY BACK\n')

ok(/history: \(await planHistory\(who\.db, who\.userId, 10\)\)/.test(route), 'the screen is given the history')
ok(/isCurrent: saved \? p\.id === saved\.id : false/.test(route), 'with the current plan marked')
ok(/\.filter\(\(h\) => !h\.isCurrent\)/.test(sc), 'so "earlier plans" leaves out the current one')
ok(/history\.length > 1/.test(sc), 'and the list is hidden when there is nothing earlier to show')
ok(/Use this one/.test(screen), 'each earlier plan can be chosen')
ok(/action: 'reuse', planId/.test(sc), 'which goes through the reuse action')

/* reusePlan writes a COPY. Going back therefore does not consume the plan it
   moves away from, so going back is itself undoable -- and it keeps the old
   plan's TARGETS, which is why "your numbers changed" reappears afterwards.
   That is accurate: an older plan really was built for older numbers. */
ok(
  /return savePlan\(db, userId, \{\s*\n\s*targets: old\.targets,/.test(store),
  'reuse saves a copy carrying the targets the plan was BUILT for',
  'restamping today’s targets would make an old plan claim to fit numbers it never saw',
)
ok(
  /\.eq\('id', planId\)\s*\n\s*\.eq\('user_id', userId\)/.test(store),
  'and a plan id from another account finds nothing',
)

// ---- the banner does something -------------------------------------------
console.log('\nTHE BANNER DOES SOMETHING\n')

const banner = sc.slice(sc.indexOf('staleness?.targetsMoved'), sc.indexOf('staleness?.drift.missingMeals'))
ok(banner.length > 200, 'the banner was found', String(banner.length))
/* The BEHAVIOUR, not the markup. Checking for "<button" passed against a
   banner whose closing tag had been changed to </span> -- an opening tag is
   not a button, and a half-broken one is worse than none. What matters is that
   pressing it builds and saves. */
ok(
  /onClick=\{\(\) => void run\('save', 0, shape, \[\], \[\]\)\}/.test(banner),
  'it carries a control that builds and saves',
  'a warning nobody can act on teaches people to ignore warnings',
)
ok(
  (banner.match(/<button/g) ?? []).length === (banner.match(/<\/button>/g) ?? []).length,
  'and the button is actually closed',
  `${(banner.match(/<button/g) ?? []).length} opened, ${(banner.match(/<\/button>/g) ?? []).length} closed`,
)
ok(/Build me a plan for the new numbers/.test(screen), 'that says what it will do')
ok(
  /moved\.map/.test(banner),
  'and it lists every macro that moved, from the server’s arithmetic',
)
ok(
  !/targets\.calories - |saved\?\.targets\.calories -/.test(banner),
  'rather than doing the arithmetic again on the screen',
)
ok(
  /Your current plan stays saved either way/.test(screen),
  'and it says the current plan survives pressing it',
)
ok(
  /disabled=\{working \|\| !canBuild\}/.test(banner),
  'the button is off for a client who cannot build',
  'reading and keeping a plan is not gated; building a new one is',
)
ok(/setMoved\(\[\]\)/.test(sc), 'and once a new plan is built the list of changes clears')

console.log(
  failed === 0
    ? '\nAll plan history checks passed.\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
