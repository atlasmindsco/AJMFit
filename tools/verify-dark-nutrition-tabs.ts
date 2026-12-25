/**
 * The nutrition tabs are dark now.
 *
 * Meal ideas, Portions, Eating out (FoodGuide) and AJM recommends
 * (Recommends) were white cards with navy text sitting inside a near-black
 * app -- internally readable, so nothing errored and no test failed. They
 * just looked like someone had left the lights on in four rooms.
 *
 * WHY THIS FILE IS CAREFUL. A light-to-dark conversion is the one change in
 * this app that fails silently. `app/globals.css` sets `body { color:
 * var(--navy) }` and Tailwind's preflight gives form controls `color:
 * inherit`, so an input that loses its text colour does not error -- it
 * renders navy on near-black and the diff looks finished. Two inputs lost
 * their colour exactly that way once before.
 *
 * So the checks below are not "did the tokens change". They are: does every
 * control still state its own colour, does every placeholder, and is the
 * native select on an OPAQUE surface -- a translucent one hands the option
 * list to the operating system, which draws it white.
 */
import { readFileSync } from 'fs'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}

const DARKENED = [
  'components/studio/nutrition/FoodGuide.tsx',
  'components/studio/nutrition/Recommends.tsx',
]
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')

console.log('\nNo light tokens survive')
for (const f of DARKENED) {
  const s = read(f)
  const light = s.match(/brand-(navy|slate|offwhite|cream)/g) ?? []
  ok(light.length === 0, `${f.split('/').pop()} has no light brand tokens`,
    light.length ? `${light.length} left: ${[...new Set(light)].join(', ')}` : '')
  const bare = s.match(/bg-white(?![/\w-])/g) ?? []
  ok(bare.length === 0, `${f.split('/').pop()} has no solid white surface`,
    bare.length ? `x${bare.length}` : '')
}

console.log('\nEvery control still states its own colour')
/* THE WHOLE POINT OF THIS FILE. Pull each control's className out and insist
   it names a text colour. Without one it inherits navy from the body rule
   and renders invisible, and nothing anywhere reports it. */
let controls = 0
for (const f of DARKENED) {
  const s = read(f)
  /* Walk to the tag's real end rather than the first ">". JSX attributes
     hold arrow functions, and `(e) => ...` inside onChange ends a lazy
     regex three attributes early -- which silently reads an EMPTY className
     and then reports every control as broken. */
  for (const m of s.matchAll(/<(input|select|textarea)\b/g)) {
    const tag = m[1]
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
       this check exists to catch. It got through once here before this
       became a token test. */
    const own = cls.split(/\s+/).filter((t) => !t.includes(':'))
    ok(own.some((t) => /^text-(ink(-[234])?|white)$/.test(t)),
      `${f.split('/').pop()} <${tag}> names its own text colour`, cls.slice(0, 70))
    if (/placeholder=/.test(attrs)) {
      ok(/placeholder:text-/.test(cls),
        `${f.split('/').pop()} <${tag}> names a placeholder colour`, cls.slice(0, 70))
    }
    /* A native popup takes its colours from the control. Translucent means
       "whatever is behind", which the operating system renders as white. */
    if (tag === 'select') {
      ok(/bg-surface-(base|raised|overlay)\b/.test(cls) && !/bg-white\/\[/.test(cls),
        'the select sits on an opaque surface, so its option list is dark too',
        cls.slice(0, 70))
    }
  }
}
ok(controls >= 4, 'there are controls to check at all', `${controls} found`)

console.log('\nSurfaces stack in the right order')
const guide = read(DARKENED[0])
const rec = read(DARKENED[1])
ok(guide.includes("const card = 'bg-surface-raised rounded-card border border-white/[0.06]'"),
  'the guide cards use the raised surface')
ok(/max-h-\[88vh\][^"]*bg-surface-overlay/.test(rec),
  'the supplement sheet uses the overlay surface, above the cards it covers')
ok(!/bg-surface-raised rounded-t-card/.test(rec),
  'the sheet is not the same colour as the page behind it')
ok(/bg-black\/60 backdrop-blur-sm/.test(rec),
  'the scrim behind the sheet is black, not a navy wash meant for a white page')

console.log('\nThe filled buttons are visible on dark')
/* A solid navy button on a near-black card is a button-shaped hole. */
ok(!/bg-brand-navy\b/.test(guide + rec), 'no button is still navy')
/* Per class string, not by counting. Six things carry the blue fill: four
   buttons, which need a hover state, and two selected filter chips, which
   are a toggle state and do not. The chips are the ones that also set the
   matching border. */
let fills = 0
let chips = 0
/* Line by line, like verify-a11y. Pairing quotes with a regex across a
   source file does not work: an apostrophe in a prose comment opens a match
   that runs past the class string entirely. Each of these class strings sits
   on its own line. */
for (const [f, src] of [['FoodGuide', guide], ['Recommends', rec]] as const) {
  for (const line of src.split('\n')) {
    if (!/bg-brand-bluefill\b/.test(line)) continue
    fills++
    if (/border-brand-blue(fill)?\b/.test(line)) { chips++; continue }
    ok(/hover:bg-/.test(line), `${f}: a filled button has a hover state`, line.trim().slice(0, 60))
  }
}
ok(fills === 6, 'six elements carry the blue fill', `x${fills}`)
ok(chips === 2, 'two of them are selected filter chips, which need no hover', `x${chips}`)

console.log('\nFocus rings survived the conversion')
/* verify-a11y checks this app-wide and is line-based; this is the same rule
   applied to the two files that just had every class rewritten. */
for (const f of DARKENED) {
  const lines = read(f).split('\n')
  const bad = lines.filter((l) => l.includes('focus:outline-none') && !/focus:(border|ring|outline-\[|shadow)/.test(l.replace('focus:outline-none', '')))
  ok(bad.length === 0, `${f.split('/').pop()} keeps a focus style wherever it removes the outline`,
    bad.length ? `${bad.length} line(s)` : '')
}

console.log('\nWhat is still light, on purpose, is written down')
/* These are sheets rather than tabs and were out of scope. Listing them here
   means the next conversion starts from a fact rather than another sweep --
   and if one of them gets darkened, this check says so instead of quietly
   passing. */
const STILL_LIGHT = [
  'components/studio/FoodSearchSheet.tsx',
  'components/studio/UnitPickerSheet.tsx',
  'components/studio/ResumeSession.tsx',
]
for (const f of STILL_LIGHT) {
  const s = read(f)
  ok(/brand-navy/.test(s), `${f.split('/').pop()} is still light and still on the list`)
}
ok(STILL_LIGHT.length === 3, 'three components are still to do')

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
