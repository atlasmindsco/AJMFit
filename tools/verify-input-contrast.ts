/**
 * Typing into a box in the studio must produce text you can read.
 *
 * REPORTED FROM USE, 23 December 2026: "when you actually type in into your
 * food the lettering ends up being dark blue and when it's dark blue behind
 * the black it's very hard to see the numbers."
 *
 * Exactly right, and the cause is a two-line interaction nobody would spot
 * reading either line on its own:
 *
 *   globals.css      body { color: var(--navy) }        #1B2D50
 *   Tailwind preflight  input, textarea, select, button { color: inherit }
 *
 * So any form control that does not name its own colour inherits the
 * MARKETING SITE's navy. On the light pages that is correct and deliberate.
 * On a studio panel (--studio-raised, #1C1C1C) it is navy on near-black:
 *
 *   measured contrast  1.25 : 1      AA body text requires 4.5 : 1
 *
 * Not "a bit dim". Eleven controls were affected, including the food search
 * box and the serving-amount box -- the two you type into most.
 *
 * THE FIX IS PER-CONTROL AND THAT IS DELIBERATE. The tempting fix is one
 * light colour on the studio root, inherited everywhere. It would be wrong:
 * the studio contains genuinely light surfaces -- the food search sheet is
 * bg-white, and CoachNutritionOverride's inputs are white with navy text,
 * which is correct there. A blanket rule would make those unreadable in the
 * other direction while looking like a tidy fix.
 *
 * So this check holds: A FORM CONTROL ON A DARK STUDIO SURFACE NAMES ITS OWN
 * TEXT COLOUR. It only inspects literal className strings, because that is
 * where the bug lives and where a new one would appear; controls built from a
 * shared constant (onboarding's inputCls) already carry text-white and are
 * checked separately below.
 */

import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}

const files: string[] = []
const walk = (d: string) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith('.tsx')) files.push(p.replace(/\\/g, '/'))
  }
}
walk('app/studio')
walk('components/studio')

const DARK = /bg-surface-raised|bg-surface-base|bg-surface-overlay|bg-\[#1[0-9A-Fa-f]{2}\]|bg-\[#222\]/
const COLOUR = /text-white|text-ink\b|text-ink-[0-9]|text-brand-/
/** The tag a className belongs to: the nearest element opened before it. */
const tagBefore = (src: string, at: number): string => {
  const m = src.slice(0, at).match(/<([a-zA-Z][a-zA-Z0-9]*)\b(?![\s\S]*<[a-zA-Z])/)
  return m ? m[1] : ''
}

console.log('\nText you type in the studio must be readable\n')

let controls = 0
const offenders: string[] = []
for (const f of files) {
  const src = readFileSync(f, 'utf8')
  for (const m of src.matchAll(/className="([^"]*)"/g)) {
    const cls = m[1]
    if (!DARK.test(cls)) continue
    const tag = tagBefore(src, m.index ?? 0)
    if (!/^(input|textarea|select)$/.test(tag)) continue
    controls++
    if (!COLOUR.test(cls)) {
      offenders.push(`${f}:${src.slice(0, m.index).split('\n').length}`)
    }
  }
}

/* Anti-vacuous: if the scan stops finding controls, every check below passes
   over nothing. Eleven were found when this was written. */
ok(controls >= 8, 'dark studio form controls were found to check', `found ${controls}`)
ok(
  offenders.length === 0,
  'every dark studio form control names its own text colour',
  offenders.join(', '),
)

/* The two Anthony named, pinned by name so a rewrite cannot quietly drop them.
   The pin is on the box's own identifying classes plus a text colour, NOT on
   text-ink coming first: prefixing min-h-tap in phase 7 broke both of these
   while the colour was still perfectly well set. */
const nutrition = readFileSync('app/studio/nutrition/page.tsx', 'utf8')
ok(
  /className="[^"]*\btext-ink\b[^"]*w-20 shrink-0[^"]*bg-surface-raised/.test(nutrition),
  'the serving-amount box has a text colour',
)
ok(
  /className="[^"]*\btext-ink\b[^"]*w-full px-3 py-2 pr-9[^"]*bg-surface-raised/.test(nutrition),
  'the food search box has a text colour',
)

/* The light surfaces that must NOT be swept up by a blanket fix. */

/* THIS ASSERTION USED TO READ THE OTHER WAY. It pinned
   `bg-white border border-gray-300` on the coach override inputs and called
   navy text correct there, which was true while nothing rendered the
   component. Wiring it to app/luffy/nutrition made it a dark screen, and the
   four inputs carried a background, a border and NO text colour -- navy on
   black, the same bug Anthony reported on the food screen. The check now
   enforces the fix rather than the old state. */
const coach = readFileSync('components/studio/CoachNutritionOverride.tsx', 'utf8')
ok(
  !/bg-white border border-gray-300/.test(coach),
  'the coach override inputs are no longer white',
)
ok(
  /bg-surface-overlay border border-white\/\[0\.10\] rounded font-body text-body text-ink/.test(
    coach
  ),
  'and every one of them carries an explicit text colour',
)
ok(
  (coach.match(/text-body text-ink focus:outline-none/g) ?? []).length === 4,
  'all four of them, not just the first',
  String((coach.match(/text-body text-ink focus:outline-none/g) ?? []).length)
)
ok(
  /bg-white/.test(readFileSync('components/studio/FoodSearchSheet.tsx', 'utf8')),
  'the food search sheet is still a light surface',
)

/* The root cause, so it is visible if either half ever changes. */
const globals = readFileSync('app/globals.css', 'utf8')
ok(
  /body\s*\{[^}]*color:\s*var\(--navy\)/.test(globals),
  'body still sets navy, which is why controls must name their own colour',
)

console.log(failed === 0 ? `\nAll 7 checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
