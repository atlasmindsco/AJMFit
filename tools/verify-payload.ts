/* WHAT A CLIENT ACTUALLY DOWNLOADS
 *
 * Three things were being sent at many times the size they are used at, and
 * none of them showed up in any audit because none of them is visible.
 *
 * THE FAVICON. favicon.png is the 1024x1024 master, 498,474 bytes, and
 * app/layout.tsx served it raw as both the tab icon and the home-screen icon.
 * Every page load, every visitor, for something drawn at 16 to 32 pixels.
 *
 * THE EMAIL LOGO. Six emails -- the weekly digest among them -- embedded
 * https://ajmfit.com/AJMfit.png at width="44" height="44". That file is the
 * same 498,474 bytes. Measured against the live site, the same logo through
 * Next's own optimiser at w=96 is 4,644 bytes as PNG and 5,128 as WebP.
 *
 * THE EXERCISE LIBRARY. exercises.json is 1,157 KB and the workout screen
 * fetched all of it on mount. Half of that, 590 KB, is step-by-step text for
 * 869 movements that is shown one at a time and only when asked for. A client
 * doing five exercises downloaded the instructions for the other 864 before
 * their first set.
 *
 * None of the artwork changed. The 1024 master is untouched and
 * exercises.json is untouched; what changed is what gets sent.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-payload.ts
 */
import { readFileSync, statSync, existsSync } from 'node:fs'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}
const bytes = (p: string) => (existsSync(p) ? statSync(p).size : -1)
const kb = (n: number) => `${Math.round(n / 1024)} KB`

console.log('\nTHE EXERCISE LIBRARY IS SPLIT, AND THE SPLIT HAS NOT DRIFTED\n')

const FULL = 'public/exercises/exercises.json'
const SLIM = 'public/exercises/library-slim.json'
const STEPS = 'public/exercises/instructions.json'

type Entry = { id: string; instructions?: string[] } & Record<string, unknown>
const full = JSON.parse(readFileSync(FULL, 'utf8')) as Entry[]
ok(full.length > 800, 'the full library is still the source of truth', `${full.length} entries`)
ok(full.some((e) => (e.instructions?.length ?? 0) > 0), 'and it still carries the step-by-step text')

/* Both generated files are re-derived here on every run. A copy of a fact is
   a fact that can go stale; this is the same guard record-measures uses. */
const wantSlim = JSON.stringify(full.map(({ instructions, ...rest }) => rest))
const wantSteps: Record<string, string[]> = {}
for (const e of full) if (Array.isArray(e.instructions) && e.instructions.length) wantSteps[e.id] = e.instructions

ok(existsSync(SLIM), 'the slim library exists')
ok(existsSync(STEPS), 'and so does the instructions file')
ok(readFileSync(SLIM, 'utf8') === wantSlim, 'the slim library still matches the full one, minus the steps')
ok(readFileSync(STEPS, 'utf8') === JSON.stringify(wantSteps), 'and the steps file holds every step in the library')
ok(
  Object.keys(JSON.parse(readFileSync(STEPS, 'utf8'))).length > 800,
  'there are steps in it to check',
  `${Object.keys(wantSteps).length} movements`,
)

console.log('\nAND THE SCREENS FETCH THE SLIM ONE\n')
for (const page of ['app/studio/programs/page.tsx', 'app/luffy/programs/page.tsx']) {
  const src = readFileSync(page, 'utf8')
  ok(src.includes("fetch('/exercises/library-slim.json')"), `${page.split('/')[1]} loads the slim library`)
  ok(!src.includes("fetch('/exercises/exercises.json')"), `and not the full one`)
  ok(src.includes("fetch('/exercises/instructions.json')"), 'and fetches the steps separately')
}
/* The point of the split is that the steps are NOT on the critical path. If
   they move into the mount effect the saving disappears while every check
   above still passes. */
const studio = readFileSync('app/studio/programs/page.tsx', 'utf8').replace(/\r\n/g, '\n')
const stepsEffect = studio.slice(studio.indexOf("fetch('/exercises/instructions.json')"))
ok(
  /\}, \[selectedExercise, demoFor\]\)/.test(stepsEffect.slice(0, 1200)),
  'the steps load when a sheet opens, not on mount',
)

console.log('\nNOTHING IS SENT AT MANY TIMES THE SIZE IT IS DRAWN AT\n')
const layout = readFileSync('app/layout.tsx', 'utf8')
ok(!/icon:\s*'\/favicon\.png'/.test(layout), 'the tab icon is not the 1024px master')
ok(!/apple:\s*'\/favicon\.png'/.test(layout), 'nor is the home-screen icon')
ok(/icon:\s*'\/icon-32\.png'/.test(layout) && /apple:\s*'\/icon-180\.png'/.test(layout), 'both point at sized copies')
ok(bytes('public/icon-32.png') > 0 && bytes('public/icon-32.png') < 10_000, `the tab icon is small`, kb(bytes('public/icon-32.png')))
ok(bytes('public/icon-180.png') > 0 && bytes('public/icon-180.png') < 60_000, `and so is the home-screen icon`, kb(bytes('public/icon-180.png')))
/* The master is kept. Deleting it would be changing the logo. */
ok(bytes('public/favicon.png') > 400_000, 'the 1024px master is still there, untouched', kb(bytes('public/favicon.png')))

console.log('')
const emailFiles = [
  'lib/email.ts',
  'app/api/cron/digest/route.ts',
  'app/api/onboarding/notify/route.ts',
  'app/api/admin/decline/route.ts',
]
let logos = 0
for (const f of emailFiles) {
  const src = readFileSync(f, 'utf8')
  ok(!/src="https:\/\/ajmfit\.com\/AJMfit\.png"/.test(src), `${f.split('/').pop()} does not embed the full-size logo`)
  logos += (src.match(/_next\/image\?url=%2FAJMfit\.png/g) ?? []).length
}
ok(logos >= 6, 'every email logo goes through the optimiser instead', `${logos} of them`)

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
