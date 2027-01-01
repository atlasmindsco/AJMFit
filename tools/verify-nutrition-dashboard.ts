/**
 * Phase 4: the Food screen.
 *
 * Section 6 of the redesign brief asks for calories, macros and hydration at
 * the top, target admin moved into a settings menu, the meal plan generator
 * made discoverable, planned meals told apart from consumed ones, and
 * incomplete logging not treated as a confirmed low day.
 *
 * The facts this was built against, read from production on 24 Dec 2026:
 * 16 active clients, 14 of them never asked what they cannot eat, 7 still on
 * placeholder targets, ZERO meal plans ever saved, and ZERO days of water
 * ever logged by anyone. Hydration was the last block on a 1,650-line screen.
 *
 * The refusal shown on Today is the REAL one -- blockersFor, the same
 * function the My plan tab and the API use. A card that invites a client to
 * build a plan the builder then turns down is worse than no card, so this
 * checks the wiring rather than the wording.
 */
import { readFileSync } from 'fs'
import { blockersFor } from '../lib/meal-plan.ts'
import { DEFAULT_PREFERENCES } from '../lib/food-preferences.ts'
import type { MacroTargets } from '../lib/nutrition.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}

const page = readFileSync('app/studio/nutrition/page.tsx', 'utf8').replace(/\r\n/g, '\n')
const nutrition = readFileSync('lib/nutrition.ts', 'utf8').replace(/\r\n/g, '\n')
const ring = readFileSync('components/ui/MacroRing.tsx', 'utf8').replace(/\r\n/g, '\n')
const count = (hay: string, needle: string) => hay.split(needle).length - 1
const at = (needle: string) => page.indexOf(needle)

const REAL: MacroTargets = { calories: 2350, protein: 185, carbs: 230, fats: 78 }
const FACTORY: MacroTargets = { calories: 2000, protein: 150, carbs: 250, fats: 70 }
const ASKED = { ...DEFAULT_PREFERENCES, setAt: '2026-12-01T00:00:00Z' }
const NEVER = { ...DEFAULT_PREFERENCES, setAt: null }

console.log('\nThe refusal the card shows is the real one')
ok(blockersFor(REAL, NEVER, 'client')?.blocked === 'allergies_never_asked',
  'a client nobody has asked is refused', String(blockersFor(REAL, NEVER, 'client')?.blocked))
ok(blockersFor(FACTORY, ASKED, 'client')?.blocked === 'placeholder_targets',
  'a client on factory numbers is refused', String(blockersFor(FACTORY, ASKED, 'client')?.blocked))
ok(blockersFor(REAL, ASKED, 'client') === null,
  'a client with real numbers who has been asked is not refused')
/* All four TOGETHER, and one case per macro.
   "Placeholder" means the client is still on every factory default at once.
   A real target of exactly 2,000 kcal is an ordinary number for a smaller
   client, and three factory figures beside one real one is a client whose
   numbers were set. Refusing either locks them out of their own meal plan.
   One case per macro, because a rule that drops a single conjunct still
   passes any test where two or more figures differ. */
for (const [macro, real] of [['calories', 2350], ['protein', 185], ['carbs', 230], ['fats', 78]] as const) {
  const nearly = { ...FACTORY, [macro]: real }
  ok(blockersFor(nearly, ASKED, 'client') === null,
    `factory numbers with a real ${macro} figure are not a placeholder set`,
    JSON.stringify(nearly))
}
/* Spoken TO, not about. A client reading their own screen used to be told
   "this client has never been asked", in the third person. */
const clientText = blockersFor(REAL, NEVER, 'client')
ok(!!clientText && /\byou\b|\byour\b|\bwe\b/i.test(clientText.headline + clientText.whatToDo),
  'the client wording addresses the client')
ok(!!clientText && !/this client/i.test(clientText.headline + clientText.whatToDo),
  'the client never reads about themselves in the third person')

console.log('\nToday uses blockersFor rather than its own rules')
ok(/import \{ blockersFor \} from '@\/lib\/meal-plan'/.test(page),
  'the screen imports the shared refusal')
ok(count(page, 'blockersFor(targets, prefs,') === 1, 'it is called once')
ok(!/food_prefs_set_at === null|setAt === null|setAt !== null/.test(page),
  'the screen does not re-implement "never asked" itself')
ok(!/2000|150, 250, 70|FACTORY_TARGETS/.test(page.slice(at('const refusal'), at('const refusal') + 1500)),
  'the screen does not re-implement "placeholder targets" either')
ok(/\{refusal\.headline\}/.test(page) && /\{refusal\.whatToDo\}/.test(page),
  'the card prints the refusal\'s own words')

console.log('\nIt costs no extra request')
ok(/food_prefs_set_at, eating_pattern, allergens, allergen_notes, food_dislikes/.test(nutrition),
  'the preferences ride along on the setup query that already runs')
ok(count(page, "fetch('/api/meal-plan')") === 0,
  'Today does not call the meal-plan endpoint just to draw a card')

console.log('\nTarget admin is behind one control')
ok(count(page, 'setSettingsOpen') >= 2, 'there is a settings toggle')
ok(count(page, 'aria-haspopup="menu"') === 1, 'one menu button')
ok(count(page, 'role="menuitem"') === 3, 'all three actions survive the move',
  String(count(page, 'role="menuitem"')))
ok(/Recalculate my macros/.test(page) && /Edit my numbers by hand/.test(page) && /Delete and start over/.test(page),
  'recalculate, edit and delete are all still reachable')
ok(!/Recalculate Macros/.test(page), 'the old gradient button is gone')
/* The destructive one was a red button beside the heading, a thumb's width
   from the number clients open this screen to read. */
/* Containment, not source order: the panel is absolutely positioned and
   renders as a sibling before the gear, so comparing indexes against the
   trigger proves nothing. What matters is that the destructive action exists
   only while the menu is open. */
const menuOpen = at('{settingsOpen && (')
const menuEnd = at('<div className="flex flex-col lg:flex-row lg:items-center gap-6">')
ok(menuOpen > 0 && menuEnd > menuOpen, 'the menu block is found')
for (const item of ['Recalculate my macros', 'Edit my numbers by hand', 'Delete and start over']) {
  const i = at(item)
  ok(i > menuOpen && i < menuEnd, `"${item}" renders only inside the menu`)
}
ok(/Delete all nutrition goals and start over\? This cannot be undone\./.test(page),
  'deleting still asks first')
ok(count(page, 'min-h-tap px-4') === 3, 'every menu item is a full tap target',
  String(count(page, 'min-h-tap px-4')))
ok(/aria-label="Close settings"/.test(page), 'tapping elsewhere closes the menu')
/* dangerlight, not danger. Measured in the browser at 375px: #F87171 on the
   overlay surface is 5.57:1, which clears AA; the darker state-danger does
   not on a tinted row. See the danger-red note from 24 Dec. */
ok(/text-state-dangerlight text-label/.test(page),
  'the destructive item uses the readable red')

console.log('\nHydration is at the top, with calories and macros')
const waterAt = at('aria-label="Add 8 oz of water"')
const mealListAt = at('Today&rsquo;s meals</h2>')
const weekAt = at('{weekly.map((day) => {')
ok(waterAt > 0, 'the water control exists')
ok(waterAt < mealListAt, 'water comes before the meal list', `${waterAt} vs ${mealListAt}`)
ok(waterAt < weekAt, 'water comes before the weekly chart', `${waterAt} vs ${weekAt}`)
ok(waterAt < at('Why the number moved'), 'water is inside the summary card')
ok(count(page, 'adjustWater(8)') === 1 && count(page, 'adjustWater(-8)') === 1,
  'there is one water control, not two')
ok(count(page, 'w-tap h-tap rounded-control bg-white/[0.05] border') === 1 &&
   count(page, 'w-tap h-tap rounded-control bg-brand-bluefill') === 1,
  'both water buttons are a full tap target, not the 32px they were')
ok(!/w-8 h-8 rounded-full bg-brand-bluefill/.test(page), 'the 32px buttons are gone')

console.log('\nAn empty log is not a small appetite')
ok(count(page, 'const mealsLogged =') === 1, 'logged meals are counted once')
ok(count(page, 'meals.filter((m) => logsByMeal(m.id).length > 0).length') === 1,
  'and the meal list header uses that same count',
  String(count(page, 'meals.filter((m) => logsByMeal(m.id).length > 0).length')))
ok(/\{mealsLogged\} of \{meals\.length\} meals logged/.test(page),
  'the headline says how many meals are in')
ok(/This counts only what you have logged so far today\./.test(page),
  'and says the remainder is only what has been logged')
const caveatAt = at('This counts only what you have logged so far today.')
ok(caveatAt > 0 && caveatAt < mealListAt, 'the caveat sits with the number it qualifies')
ok(/\{mealsLogged < meals\.length && \(/.test(page),
  'it is withheld once every meal is in, rather than nagging a client who logged everything')

console.log('\nPlanned meals are still told apart from eaten ones')
ok(/const isLogged = mealLogs\.length > 0/.test(page), 'each meal knows whether it was eaten')
ok(/isLogged \? 'bg-state-success\/10' : 'bg-white\/\[0\.06\]'/.test(page),
  'and shows it')
ok(/\{mealsLogged\} \/ \{meals\.length\} logged/.test(page), 'the list header counts them')

console.log('\nThe weekly average still ignores days nobody logged')
/*
 * THESE TWO PINNED THE OLD IMPLEMENTATION, NOT THE PROPERTY.
 *
 * They asserted the literal line `weekly.filter((d) => d.calories > 0)` and
 * the literal "N logged days" label. On 29 Dec 2026 that filter was replaced:
 * it counted a day with one logged apple as a fully logged day, and two
 * clients were being shown averages of 513 and 390 cal/day as statements of
 * fact. The property these checks were named for -- unlogged days stay out of
 * the average, and the screen says how many days it used -- is now enforced
 * MORE strictly, by lib/log-completeness.ts, which also excludes partly
 * logged days and says how many it left out.
 *
 * So they now assert the property through the new mechanism. The rule itself,
 * with its measurements, is covered in depth by
 * tools/verify-log-completeness.ts.
 */
ok(/const week = weeklyIntake\(weekly\)/.test(page),
  'unlogged days are excluded from the average, by the completeness rule')
ok(/cal across \{week\.countedDays\} fully logged/.test(page),
  'and the screen says how many days it averaged')
ok(/\{week\.note\}/.test(page),
  'and says how many it left out, which the old filter never did')

console.log('\nThe macro rings lost their light-theme track')
ok(!/bgStroke="#E5E7EB"/.test(page), 'the near-white ring track override is gone')
/* The prop form only -- the comment above the ring explains what was
   removed and naming it there is the point. */
ok(count(page, 'bgStroke=') === 0, 'the page passes the prop nowhere',
  String(count(page, 'bgStroke=')))
ok(/bgStroke = 'rgba\(255,255,255,0\.06\)'/.test(ring),
  'the component still defaults to the dark-theme track')

console.log('\nThe six sections section 6 asks for are all still there')
for (const tab of ["['today', 'Today']", "['myplan', 'My plan']", "['meals', 'Meal ideas']", "['portions', 'Portions']"]) {
  ok(page.includes(tab), `tab ${tab} survives`)
}

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
