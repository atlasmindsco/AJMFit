/* THE ONE JOB OF A SCREEN IS NOT BELOW THE FOLD
 *
 * Looked at on 1 January 2027 at 390x844 with an invented client:
 *
 *   Start Workout on Today opened a screen showing three cards about the
 *   program. The exercises began at 818px and the button that starts the clock
 *   sat at 1,424px. It now sits at 226px.
 *   "2 of 4 sessions" and "2 / 7" stood side by side for one week of training.
 *   "Check in with yourself" linked to the screen it was already on.
 *   Kid Striker's Ask button opened Anthony's inbox.
 *   A broken studio screen was a white page leading to the marketing site.
 *
 * Order and wiring, read from the source with comments removed. What it looks
 * like still has to be looked at.
 *
 * Run: node --experimental-strip-types tools/verify-calm-screens.ts
 */
import { existsSync, readFileSync } from 'node:fs'

let passed = 0
let failed = 0
const ok = (cond: boolean, label: string) => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { failed++; console.log(`  FAIL ${label}`) }
}
const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const at = (s: string, needle: string) => {
  const i = s.indexOf(needle)
  if (i < 0) { failed++; console.log(`  FAIL could not find ${needle}`) }
  return i
}

const train = code('app/studio/programs/page.tsx')
const today = code('app/studio/page.tsx')
const food = code('app/studio/nutrition/page.tsx')

console.log('\nThe workout screen shows the workout\n')
const main = train.slice(at(train, '<div className="lg:col-span-8">'), at(train, '<AnimatePresence mode="wait">'))
ok(main.length > 500, 'the cards above the session were found (anti-vacuous)')
ok((main.match(/view !== 'workout' &&/g) ?? []).length === 3, 'all three program cards stand aside for a workout')
const overview = train.slice(at(train, "{view === 'workout' && selected && ("), at(train, "{view === 'startFrom' && ("))
const start = overview.search(/>\s*Start Workout\s*</)
ok(start > 0 && start < at(overview, 'sessionGroups.map('), 'Start Workout comes before the exercises')
ok(/view === 'workout' \? 'hidden lg:block'/.test(train), 'old workouts are not stacked under the one being done')

console.log('\nToday asks once and answers once\n')
ok(!/<span[^>]*> \/ 7<\/span>/.test(today) && !/trainedThisWeek/.test(today), 'the week has one count, not two')
ok(/checkInAskedAbove = attention\.some/.test(today) && /!checkInAskedAbove \? checkInDone : null/.test(today), 'the weekly check-in is not asked for twice')
ok(/onReadiness=\{/.test(today) && /openSignal=\{checkOpens\}/.test(today), 'the daily check row opens the daily check')
ok(/onClick=\{openChat\}[\s\S]{0,300}?Ask\s*<\/button>/.test(today), 'Ask opens Kid Striker, not the coach inbox')

console.log('\nKid Striker is a screen with a way back\n')
const shell = code('app/studio/layout.tsx')
const striker = code('components/studio/StrikerScreen.tsx')
const chrome = shell.slice(at(shell, 'function FloatingChrome'))
ok(!/Striker|Chat/.test(chrome) && /<StrikerScreen open=\{chatOpen\}/.test(shell), 'a workout being open does not stop him opening')
ok(/inset-x-0 top-0/.test(striker), 'he fills a phone from the top, rather than floating over the page')
ok(/onClick=\{onClose\}[\s\S]{0,600}?Back\s*<\/button>/.test(code('components/chat/CheaChat.tsx')), 'Back is a word on a button, not only an icon')
ok(/pushState\(/.test(striker) && /addEventListener\('popstate', onPop, true\)/.test(striker), "the phone's own back gesture closes him")
ok(/stopImmediatePropagation\(\)/.test(striker), 'and is not also taken as a step back through the program')
ok(/replace=\{chatOpen\}\s*onClick=\{leaveChat\}/.test(shell), 'every tab leaves him too')

console.log('\nFood is logged before it is advertised\n')
ok(at(food, 'meals.map((meal) =>') < at(food, 'Build me a day of food'), 'the meals come before the plan builder')
ok(at(food, 'meals.map((meal) =>') < at(food, 'Not sure what to eat?'), 'and before the meal ideas')
ok(at(food, '{refusal.headline}') < at(food, 'meals.map((meal) =>'), 'a plan that needs an answer first still says so above them')

console.log('\nA broken studio screen stays in the studio\n')
ok(existsSync('app/studio/error.tsx'), 'the studio has its own error screen')
const broke = code('app/studio/error.tsx')
ok(/href="\/studio"/.test(broke) && !/href="\/"/.test(broke), 'and its way out is Today, not the marketing site')
ok(/reportClientError\(\{/.test(broke), 'and it still tells somebody')

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
