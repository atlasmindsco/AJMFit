/**
 * The worklist: who can have a plan built, and what is in the way.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-meal-plan-readiness.ts
 *
 * The thing most worth protecting here is that this list cannot disagree with
 * what actually happens when a coach presses Build. Two definitions of "ready"
 * that agree today and drift apart in March would be worse than no list: he
 * would clear the list and still be refused. So the central check is not that
 * the logic is right in isolation, it is that it matches blockersFor across
 * every combination, by construction and by behaviour.
 */
import {
  countReadiness,
  readinessOf,
  mayReadAllClients,
  whatToAsk,
  type ReadinessRow,
} from '@/lib/meal-plan-readiness'
import { FACTORY_TARGETS, blockersFor } from '@/lib/meal-plan'
import type { FoodPreferences } from '@/lib/food-preferences'
import type { MacroTargets } from '@/lib/nutrition'
import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}
const codeOnly = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

const lib = readFileSync('lib/meal-plan-readiness.ts', 'utf8')
const route = readFileSync('app/api/admin/meal-plan/readiness/route.ts', 'utf8')
const page = readFileSync('app/luffy/meal-plan/page.tsx', 'utf8')
const adminLib = readFileSync('lib/admin.ts', 'utf8')

const REAL: MacroTargets = { calories: 2200, protein: 190, carbs: 220, fats: 62 }
const ASKED: FoodPreferences = {
  eatingPattern: 'none', allergens: [], allergenNotes: '', dislikes: '',
  setAt: '2026-12-01T00:00:00.000Z',
}
const NEVER: FoodPreferences = { ...ASKED, setAt: null }

// ---- it cannot disagree with the build ----------------------------------
console.log('\nIT CANNOT DISAGREE WITH THE BUILD\n')

/* Every combination of the two inputs, checked against the refusal itself.
   This is the check that matters: the list is only useful if clearing it
   really does let a plan be built. */
let mismatches = 0
for (const t of [REAL, FACTORY_TARGETS]) {
  for (const p of [ASKED, NEVER]) {
    const refused = blockersFor(t, p) !== null
    const notReady = !readinessOf(t, p).ready
    if (refused !== notReady) mismatches++
  }
}
ok(mismatches === 0, 'across all four combinations, "not ready" matches "would refuse"', `${mismatches} disagreed`)

ok(
  readinessOf(REAL, ASKED).ready,
  'a client with real numbers who has been asked is ready',
)
ok(
  !readinessOf(FACTORY_TARGETS, ASKED).ready && !readinessOf(REAL, NEVER).ready,
  'and either problem alone blocks them',
)

/* By construction, not just by agreement today. It calls the predicates the
   refusal uses rather than re-deriving either question. */
const libCode = codeOnly(lib)
ok(
  /onPlaceholderTargets\(targets\)/.test(libCode),
  'the targets question is answered by the refusal\u2019s own predicate',
)
ok(
  /allergiesNeverAsked\(prefs\)/.test(libCode),
  'and so is the allergy question',
)
ok(
  !/2000|=== 150|FACTORY_TARGETS\./.test(libCode),
  'it compares against no numbers of its own',
  'a second copy of what "placeholder" means is a second thing to get wrong',
)
ok(
  !/setAt === null|setAt !== null/.test(libCode),
  'and makes no second judgement about what "never asked" means',
)

// ---- it reports both problems, not the first -----------------------------
console.log('\nIT REPORTS BOTH PROBLEMS, NOT THE FIRST\n')

const bothWrong = readinessOf(FACTORY_TARGETS, NEVER)
ok(
  bothWrong.needsTargets && bothWrong.needsAllergies,
  'a client with both problems is reported as having both',
  'blockersFor names only the first, which is right for one client and wrong for a worklist',
)
ok(
  whatToAsk(bothWrong).length === 2,
  'and is given both things to do',
  JSON.stringify(whatToAsk(bothWrong)),
)
ok(
  whatToAsk(readinessOf(REAL, NEVER)).length === 1,
  'a client with one problem is given one',
)
ok(
  whatToAsk(readinessOf(REAL, ASKED)).length === 0,
  'and a ready client is given none',
)
ok(
  blockersFor(FACTORY_TARGETS, NEVER)!.blocked === 'placeholder_targets',
  'the single refusal still names the targets first',
  'this check exists so the difference between the two is deliberate and stays visible',
)

// ---- the counts -----------------------------------------------------------
console.log('\nTHE COUNTS\n')

const rows: ReadinessRow[] = [
  { id: 'a', ...readinessOf(REAL, ASKED) },
  { id: 'b', ...readinessOf(REAL, NEVER) },
  { id: 'c', ...readinessOf(REAL, NEVER) },
  { id: 'd', ...readinessOf(FACTORY_TARGETS, NEVER) },
  { id: 'e', ...readinessOf(FACTORY_TARGETS, ASKED) },
]
const c = countReadiness(rows)
ok(c.total === 5, 'total counts everybody', String(c.total))
ok(
  c.ready + c.onlyAllergies + c.onlyTargets + c.both === c.total,
  'and every client lands in exactly one group',
  JSON.stringify(c),
)
ok(c.ready === 1 && c.onlyAllergies === 2 && c.both === 1 && c.onlyTargets === 1, 'the groups are right', JSON.stringify(c))
ok(countReadiness([]).total === 0, 'an empty list counts to zero rather than throwing')

// ---- what the endpoint carries --------------------------------------------
console.log('\nWHAT THE ENDPOINT CARRIES\n')

/* The repository was public with nine client names and six real email
   addresses readable in it until last week. A new endpoint carrying the least
   it can is the habit worth keeping, and it costs nothing here because the
   page already has the names. */
const returned = route.slice(route.indexOf('const rows: ReadinessRow[]'))
ok(
  !/\bname\b|\bemail\b/.test(returned),
  'no name and no email address is put in the response',
  'the page already has both from the client list it loads anyway',
)
ok(
  !/allergens:\s*\w+\.allergens[\s\S]{0,400}return \{ id/.test(returned) || !/return \{ id: String\(d\.id\), \.\.\.readinessOf/.test(route)
    ? /return \{ id: String\(d\.id\), \.\.\.readinessOf\(targets, prefs\) \}/.test(route)
    : false,
  'each row is an id and the two answers, nothing else',
)
ok(
  !/'id, name|select\([\s\S]{0,300}\bemail\b/.test(route),
  'and the query does not even read a name or an email',
)
ok(
  /nameOf\(r\.id\)/.test(page) && /clients\.find\(\(c\) => c\.id === id\)\?\.name/.test(page),
  'the page joins the names locally instead',
)

// ---- who may ask ----------------------------------------------------------
console.log('\nWHO MAY ASK\n')

/* CALLED, not matched. This read /role !== 'trainer'/ against the file and
   passed while the guard was broken: a regression changing || to && left that
   exact text in place and opened the endpoint to any signed-in client. The
   guard is a function now so all four cases can actually be tried. */
ok(!mayReadAllClients(null, 'trainer'), 'nobody signed in is refused, whatever the role says')
ok(!mayReadAllClients(undefined, 'trainer'), 'and so is a missing user')
ok(!mayReadAllClients({ id: 'u1' }, 'client'), 'A SIGNED-IN CLIENT IS REFUSED')
ok(!mayReadAllClients({ id: 'u1' }, undefined), 'and so is a signed-in user with no role at all')
ok(!mayReadAllClients({ id: 'u1' }, 'Trainer'), 'the role is matched exactly, not loosely')
ok(mayReadAllClients({ id: 'u1' }, 'trainer'), 'a signed-in trainer may read it')
ok(
  /if \(!mayReadAllClients\(user, role\)\)/.test(route) && /status: 403/.test(route),
  'and the route refuses on exactly that answer',
)
ok(
  !/role !== 'trainer'/.test(route),
  'with no second copy of the test left inline to drift',
)
/* Inside the handler, not the whole file. Written against the whole file
   this failed immediately, because indexOf found the IMPORT of
   createAdminClient at the top rather than the call in the body -- the same
   wrong-region mistake that has bitten four times in this work, caught here by
   the check rather than by a regression, which is the first time that has
   happened. */
const handler = route.slice(route.indexOf('export async function GET'))
ok(
  handler.indexOf('role !== ') < handler.indexOf('createAdminClient()'),
  'and the check runs before the service key is touched',
  'the service key reads past row security, so the order is the whole protection',
)
ok(
  handler.indexOf('role !== ') < handler.indexOf(".from('users')"),
  'and before anything is read',
)
ok(
  /createAdminClient/.test(route),
  'the read itself uses the service key',
  'targets and allergens must not be readable per-client from a page, which is why this is a route at all',
)
ok(
  !/userId|searchParams/.test(route),
  'it takes no arguments, so there is nothing to point at another client',
)

// ---- when the read fails --------------------------------------------------
console.log('\nWHEN THE READ FAILS\n')

ok(
  /status: 500/.test(route),
  'a failed read is an error',
)
ok(
  !/rows: \[\][\s\S]{0,200}error/.test(route) && !/catch[\s\S]{0,120}rows: \[\]/.test(route),
  'and never an empty list',
  '"nobody is blocked" and "the query broke" look identical and mean opposite things',
)
ok(
  /\.eq\('status', 'active'\)/.test(route),
  'only active clients are listed',
  'a worklist padded with people who left is one he stops reading',
)
ok(
  /setReadiness\(null\)/.test(page) && /try \{\s*setReadiness/.test(page.replace(/\n\s*\/\*[\s\S]*?\*\/\s*/g, '\n      ')),
  'and a failure here does not cost him the screen that already worked',
)

// ---- what he sees ---------------------------------------------------------
console.log('\nWHAT HE SEES\n')

const pageCode = codeOnly(page)
ok(/Waiting on an answer/.test(page), 'the panel has a heading')
ok(
  /counts\.ready\} of \{readiness\.counts\.total\}/.test(page),
  'and leads with how many can be built right now',
)
ok(
  /one question away/.test(page),
  'calling out the ones a single conversation fixes',
)
ok(
  /whatToAsk\(r\)/.test(pageCode),
  'each client is shown what to ask, from the shared helper',
)
ok(
  /onClick=\{\(\) => pickClient\(r\.id\)\}/.test(pageCode),
  'and a name opens that client',
)
ok(
  /nobody asked, not that there is nothing to avoid/.test(page),
  'the panel repeats that an empty allergy list means nobody asked',
)
ok(
  /blockedRows\.length === 0/.test(pageCode) && /have their numbers and have been asked/.test(page),
  'and says so plainly when there is nothing left to chase',
)
ok(
  /readiness\?\.rows\.find/.test(pageCode) && /needs asking/.test(page),
  'the dropdown is marked from the same data, so the two cannot disagree',
)
ok(
  /fetchMealPlanReadiness/.test(adminLib) && /'\/api\/admin\/meal-plan\/readiness'/.test(adminLib),
  'and the page reaches it through the portal\u2019s own fetch helper',
)

console.log(
  failed === 0
    ? '\nAll meal plan readiness checks passed.\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
