/**
 * The studio is dark. These are the screens that were not.
 *
 * Four nutrition tabs (FoodGuide, Recommends) and the two sheets of the food
 * logging flow (FoodSearchSheet, UnitPickerSheet) were white cards with navy
 * text inside a near-black app. Internally readable, so nothing errored and
 * no test failed. The search sheet was the worst of them: FULL SCREEN white,
 * opening every time a client looked up a food.
 *
 * WHY THIS FILE IS CAREFUL. A light-to-dark conversion is the one change in
 * this app that fails silently. `app/globals.css` sets `body { color:
 * var(--navy) }` and Tailwind's preflight gives form controls `color:
 * inherit`, so an input that loses its text colour does not error -- it
 * renders navy on near-black and the diff looks finished. Two inputs lost
 * their colour exactly that way once before.
 *
 * So the checks below are not "did the tokens change". They are: does every
 * control still state its own colour, does every placeholder, is the native
 * select on an OPAQUE surface, and did the 1.0 off-white survive anywhere as
 * a raw hex where a token sweep could not see it.
 */
import { readFileSync } from 'fs'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}

const GUIDE = 'components/studio/nutrition/FoodGuide.tsx'
const RECS = 'components/studio/nutrition/Recommends.tsx'
const SEARCH = 'components/studio/FoodSearchSheet.tsx'
const UNITS = 'components/studio/UnitPickerSheet.tsx'
const DARKENED = [GUIDE, RECS, SEARCH, UNITS]
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const name = (f: string) => f.split('/').pop()

console.log('\nNo light tokens survive')
for (const f of DARKENED) {
  const s = read(f)
  const light = s.match(/brand-(navy|slate|offwhite|cream)/g) ?? []
  ok(light.length === 0, `${name(f)} has no light brand tokens`,
    light.length ? `${light.length} left: ${[...new Set(light)].join(', ')}` : '')
  const bare = s.match(/bg-white(?![/\w-])/g) ?? []
  ok(bare.length === 0, `${name(f)} has no solid white surface`, bare.length ? `x${bare.length}` : '')
  /* The 1.0 off-white and its slate placeholder were written as RAW HEX in
     the search sheet, where no token sweep would ever have found them. */
  const hex = s.match(/#(FAFBFD|94A3B8|1B2D50|5E6B7D|64748B|E5E7EB)/gi) ?? []
  ok(hex.length === 0, `${name(f)} has no raw 1.0 hex left`, hex.join(', '))
  const grays = s.match(/\b(bg|text|border|divide)-(gray|zinc|neutral|stone)-\d+/g) ?? []
  ok(grays.length === 0, `${name(f)} uses no default grey scale`, grays.join(', '))
}

console.log('\nEvery control still states its own colour')
/* THE WHOLE POINT OF THIS FILE. Without a colour of its own a control
   inherits navy from the body rule and renders invisible, and nothing
   anywhere reports it. */
let controls = 0
/* Prose mentions tags. UnitPickerSheet's own doc comment opens by saying a
   native `<select>` would be worse on a phone, and a scan that reads that
   as JSX reports a control with no className and fails the whole file. */
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
for (const f of DARKENED) {
  const s = stripComments(read(f))
  for (const m of s.matchAll(/<(input|select|textarea)\b/g)) {
    const tag = m[1]
    /* Walk to the tag's real end rather than the first ">". JSX attributes
       hold arrow functions, and `(e) => ...` ends a lazy regex three
       attributes early -- which reads an EMPTY className and then reports
       every control as broken. */
    let i = (m.index ?? 0) + tag.length + 1
    let depth = 0
    let quote: string | null = null
    for (; i < s.length; i++) {
      const c = s[i]
      if (quote) { if (c === quote) quote = null; continue }
      if (c === '"' || c === "'" || c === '`') { quote = c; continue }
      if (c === '{') depth++
      else if (c === '}') depth--
      else if (c === '>' && depth === 0) break
    }
    const attrs = s.slice((m.index ?? 0) + tag.length + 1, i)
    const cls = attrs.match(/className="([^"]*)"/)?.[1] ?? ''
    controls++
    /* Token by token, and UNPREFIXED. A substring test passes on
       `placeholder:text-ink-4` -- so an input that loses its own colour but
       keeps a placeholder colour reads as fine, which is the exact failure
       this check exists to catch. It got through once here. */
    const own = cls.split(/\s+/).filter((t) => !t.includes(':'))
    ok(own.some((t) => /^text-(ink(-[234])?|white)$/.test(t)),
      `${name(f)} <${tag}> names its own text colour`, cls.slice(0, 70))
    if (/placeholder=/.test(attrs)) {
      ok(/placeholder:text-/.test(cls), `${name(f)} <${tag}> names a placeholder colour`, cls.slice(0, 70))
    }
    /* A native popup takes its colours from the control. Translucent means
       "whatever is behind", which the operating system renders white. */
    if (tag === 'select') {
      ok(/bg-surface-(base|raised|overlay)\b/.test(cls) && !/bg-white\/\[/.test(cls),
        'the select sits on an opaque surface, so its option list is dark too', cls.slice(0, 70))
    }
  }
}
ok(controls === 6, 'all six controls were found', `${controls} found`)
/* Four in the guide's preferences form, two in the search sheet. The unit
   picker deliberately has none: it is a sheet of buttons BECAUSE a native
   select hands the choice to the operating system, which draws it light. */
ok(!/<select\b/.test(stripComments(read(UNITS))), 'the unit picker still uses buttons, not a native select')

console.log('\nSurfaces stack in the right order')
const guide = read(GUIDE), rec = read(RECS), search = read(SEARCH), units = read(UNITS)
ok(guide.includes("const card = 'bg-surface-raised rounded-card border border-white/[0.06]'"),
  'the guide cards use the raised surface')
ok(/max-h-\[88vh\][^"]*bg-surface-overlay/.test(rec),
  'the supplement sheet uses the overlay surface, above the cards it covers')
ok(/h-full sm:h-\[85vh\][^"]*bg-surface-overlay/.test(search),
  'the food search sheet uses the overlay surface')
ok(/max-h-\[70vh\][^"]*bg-surface-overlay/.test(units),
  'the unit picker uses the overlay surface')
for (const [f, s] of [[RECS, rec], [SEARCH, search], [UNITS, units]] as const) {
  ok(/bg-black\/60/.test(s), `${name(f)}: the scrim is black, not a navy wash meant for a white page`)
}
/* An unselected chip given the sheet's own colour disappears into it. */
/* 0.35, not the 0.12 the rest of the file uses for a hairline. A chip is
   a CONTROL, and its boundary is the only thing saying so -- measured at
   1.46:1 against the sheet at 0.12, which is under the 3:1 WCAG asks for a
   control's boundary. */
ok(/'bg-white\/\[0\.05\] text-ink-2 border-white\/\[0\.35\]/.test(search),
  'the unselected serving chips have a boundary you can see')
ok(/bg-brand-bluefill text-white border-brand-blue/.test(search),
  'and the selected one is the blue fill')

console.log('\nThe filled buttons are visible on dark')
const all = guide + rec + search + units
ok(!/bg-brand-navy\b/.test(all), 'no button is still navy')
let fills = 0, chips = 0
for (const [f, src] of [[GUIDE, guide], [RECS, rec], [SEARCH, search]] as const) {
  for (const line of src.split('\n')) {
    if (!/bg-brand-bluefill\b/.test(line)) continue
    fills++
    if (/border-brand-blue(fill)?\b/.test(line)) { chips++; continue }
    ok(/hover:bg-/.test(line), `${name(f)}: a filled button has a hover state`, line.trim().slice(0, 60))
  }
}
ok(fills === 8, 'eight elements carry the blue fill', `x${fills}`)
ok(chips === 3, 'three of them are selected chips, which need no hover', `x${chips}`)

console.log('\nFocus rings survived the conversion')
for (const f of DARKENED) {
  const bad = read(f).split('\n').filter((l) =>
    l.includes('focus:outline-none') && !/focus:(border|ring|outline-\[|shadow)/.test(l.replace('focus:outline-none', '')))
  ok(bad.length === 0, `${name(f)} keeps a focus style wherever it removes the outline`,
    bad.length ? `${bad.length} line(s)` : '')
}

console.log('\nWhat is still light is written down')
/* Listing them means the next conversion starts from a fact rather than
   another sweep -- and if one gets darkened, this says so instead of
   quietly passing.

   CoachNutritionOverride was found by scanning all 64 studio controls for
   ones with no colour of their own: four inputs on `bg-white` with
   `border-gray-300`, which is the coach's macro override form. */
/* CoachNutritionOverride left this list on 29 Dec 2026. It was the coach's
   macro override form and the reason it was still light was that nothing
   rendered it -- there was no screen to look wrong on. Wiring it to
   app/luffy/nutrition meant converting it, so one name remains. */
const STILL_LIGHT = ['components/studio/ResumeSession.tsx']
for (const f of STILL_LIGHT) {
  const s = read(f)
  ok(/brand-navy|bg-white(?![/\w-])/.test(s), `${name(f)} is still light and still on the list`)
}
ok(STILL_LIGHT.length === 1, 'one component is still to do')
/* And the converted one must not creep back. */
const converted = read('components/studio/CoachNutritionOverride.tsx')
ok(
  !/bg-white(?![/\w-])|border-gray-\d{3}|text-gray-\d{3}/.test(converted),
  'the coach override form is dark and stays dark'
)
ok(
  /bg-surface-overlay/.test(converted),
  'and sits on a 2.0 surface token'
)

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
