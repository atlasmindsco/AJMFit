/* DIRECTION B: ONE SURFACE FAMILY ACROSS THE APP
 *
 * The client app and the trainer portal are dark. They were already mostly
 * dark before 12 December 2026 -- the near-blacks had been consolidated into
 * surface.base / raised / overlay, and --ink through --ink-4 carry the text.
 * What had never been done was the piece the direction document itself named
 * as the real work:
 *
 *     "The trade: the Food screen has to go dark. That is real work, and it
 *      is the work that closes the worst structural fault in the product."
 *
 * app/studio/nutrition and app/studio/setup-nutrition were still entirely
 * light -- white cards, navy text, navy buttons, and light tinted macro
 * panels built from stock Tailwind hues. A client went from a near-black
 * training screen to a white food screen inside one app.
 *
 * WHAT THIS CHECKS, AND WHAT IT CANNOT
 *
 * It cannot look at a screen. It checks two things that do not need eyes:
 *
 *   1. PALETTE. No app screen may use an opaque light surface, a stock
 *      Tailwind hue, or a raw light hex. Those are how the light world gets
 *      back in, and all three were found in the conversion -- the raw hex
 *      especially, because no class-based search finds bg-[#FAFBFD].
 *
 *   2. CONTRAST, COMPUTED. The ink variables are white at four alphas over
 *      the surfaces. This composites each one and measures it, rather than
 *      trusting that four values chosen once are still right.
 *
 * ALLOWED ON PURPOSE:
 *   - bg-white/[0.06] and friends. A translucent white over near-black is
 *     the dark-surface idiom for a faint panel, not a light surface.
 *   - An opaque bg-white on a rounded-full element: that is a toggle knob,
 *     and a white knob is correct. Three of those exist and converting them
 *     would have been the wrong fix.
 *   - app/luffy/brief, a confidential pricing report dated April 2026. It is
 *     a document rather than a product surface, and restyling a dated record
 *     was not something to do unasked. It is listed, not silently skipped.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-dark-app.ts
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

/* Left light on purpose, with the reason. Anything added here needs one. */
const EXEMPT: Record<string, string> = {
  /* Nothing. app/luffy/brief was exempt while it was still a light
     document; it was converted on 12 December 2026 and is checked like
     every other screen. Its CONTENT is untouched -- the April 2026 prices
     it records are a dated fact, and recolouring a page does not rewrite
     what it says. */
}

const walk = (dir: string, out: string[] = []): string[] => {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (p.endsWith('.tsx')) out.push(p.replace(/\\/g, '/'))
  }
  return out
}

const files = [...walk('app/studio'), ...walk('app/luffy')].filter((f) => !(f in EXEMPT))

ok(files.length >= 20, 'the whole app is being checked', `${files.length} files, ${Object.keys(EXEMPT).length} exempt`)

// ---- 1. palette ----------------------------------------------------------

const STOCK = /\b(?:bg|text|border|from|to|via|ring|divide|placeholder)-(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|gray|slate|zinc|neutral|stone)-\d{2,3}\b/g
/* Light hex: anything whose first digit is D-F is a near-white or a light
 * grey. Catches bg-[#FAFBFD] and bg-[#E5E7EB], which no class search finds. */
const LIGHT_HEX = /(?:bg|border|divide)-\[#[DdEeFf][0-9A-Fa-f]{5}\]/g

const stockHits: string[] = []
const hexHits: string[] = []
const lightSurfaces: string[] = []

for (const f of files) {
  const src = readFileSync(f, 'utf8')

  for (const m of src.match(STOCK) || []) stockHits.push(`${f}: ${m}`)
  for (const m of src.match(LIGHT_HEX) || []) hexHits.push(`${f}: ${m}`)

  /* An opaque light surface, class by class. Translucent ones are fine, and
   * so is a knob: a rounded-full element whose fill is white. */
  src.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/\bbg-(?:brand-)?(white|offwhite)\b(?!\/)/g)) {
      const cls = line.match(/className=\{?[`"'][^`"']*/)?.[0] ?? line
      if (m[1] === 'white' && /rounded-full/.test(cls)) continue // toggle knob
      lightSurfaces.push(`${f}:${i + 1} ${m[0]}`)
    }
  })
}

ok(lightSurfaces.length === 0, 'no opaque light surface on any app screen', lightSurfaces.slice(0, 3).join('; '))
ok(stockHits.length === 0, 'colour comes from tokens, not stock Tailwind hues', stockHits.slice(0, 3).join('; '))
ok(hexHits.length === 0, 'no light colour smuggled in as a raw hex', hexHits.slice(0, 3).join('; '))

/* A class naming a token that does not exist produces NOTHING -- Tailwind
 * emits no rule, TypeScript never sees it, and the element renders with no
 * colour at all. It is the quietest way to break a screen.
 *
 * This was not hypothetical. Converting the amber status badge to
 * `from-state-warning to-state-warningdeep`, the token add silently failed
 * on an indentation mismatch while the class change succeeded. Every other
 * check still passed: the hue was no longer stock, the typecheck was clean,
 * and the gradient had simply lost a stop. Hence this. */
const config = readFileSync('tailwind.config.ts', 'utf8')
const keysOf = (group: string): Set<string> => {
  const at = config.indexOf(`${group}: {`)
  if (at === -1) return new Set()
  let depth = 0
  let end = at
  for (let i = config.indexOf('{', at); i < config.length; i++) {
    if (config[i] === '{') depth++
    else if (config[i] === '}' && --depth === 0) { end = i; break }
  }
  const block = config.slice(at, end)
  return new Set([...block.matchAll(/^\s*(?:'([^']+)'|([A-Za-z0-9_]+))\s*:/gm)].map((m) => (m[1] ?? m[2]).toLowerCase()))
}

const GROUPS = ['brand', 'state', 'surface', 'ink', 'hairline']
const known = Object.fromEntries(GROUPS.map((g) => [g, keysOf(g)])) as Record<string, Set<string>>

const ghosts: string[] = []
for (const f of files) {
  const src = readFileSync(f, 'utf8')
  for (const m of src.matchAll(/\b(?:bg|text|border|from|to|via|ring|divide|placeholder|fill|stroke|shadow)(?:-[a-z]+)?-(brand|state|surface|ink|hairline)-([a-z0-9]+)/g)) {
    const [, group, key] = m
    if (!known[group].size) continue
    if (!known[group].has(key.toLowerCase())) ghosts.push(`${f}: ${m[0]} — no "${key}" in ${group}`)
  }
}
ok(
  ghosts.length === 0,
  'every token a class names actually exists',
  ghosts.length ? `${[...new Set(ghosts)].length} ghost tokens, e.g. ${[...new Set(ghosts)][0]}` : '',
)

// ---- 2. contrast, computed ----------------------------------------------

const css = readFileSync('app/globals.css', 'utf8')
const varOf = (name: string): string | null => css.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1].trim() ?? null

const srgb = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const lum = ([r, g, b]: number[]) => 0.2126 * srgb(r / 255) + 0.7152 * srgb(g / 255) + 0.0722 * srgb(b / 255)
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}
const hex = (h: string): number[] => {
  const s = h.replace('#', '')
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16))
}
/* White at alpha over an opaque ground. */
const over = (alpha: number, ground: number[]) => ground.map((c) => Math.round(255 * alpha + c * (1 - alpha)))

const SURFACES: Array<[string, string]> = [
  ['surface base', varOf('studio-bg') ?? '#111111'],
  ['surface raised', varOf('studio-raised') ?? '#1C1C1C'],
  ['surface overlay', varOf('studio-overlay') ?? '#1A1A1A'],
]

const INKS: Array<[string, number, number]> = [
  // name, alpha, the floor it owes
  ['ink', 0.95, 4.5],
  ['ink-2', 0.78, 4.5],
  ['ink-3', 0.62, 4.5],
  ['ink-4', 0.5, 3.0], // ink-4 is for disabled and decorative, which owes 3:1
]

/* The alphas must come from the stylesheet, not from this file, or the check
 * passes forever after somebody dims them. */
const alphaOf = (name: string): number | null => {
  const v = varOf(name)
  const m = v?.match(/rgba\(\s*255,\s*255,\s*255,\s*([\d.]+)\s*\)/)
  return m ? Number(m[1]) : null
}
const drift = INKS.filter(([n, a]) => alphaOf(n) !== null && Math.abs(alphaOf(n)! - a) > 0.001)
ok(drift.length === 0, 'this check knows the ink values the stylesheet actually sets', drift.map(([n, a]) => `${n}: css has ${alphaOf(n)}, check assumes ${a}`).join('; '))

const rows: string[] = []
let belowFloor = 0
for (const [sName, sHex] of SURFACES) {
  const ground = hex(sHex)
  for (const [iName, alpha, floor] of INKS) {
    const r = ratio(over(alphaOf(iName) ?? alpha, ground), ground)
    if (r < floor) belowFloor++
    rows.push(`      ${iName.padEnd(6)} on ${sName.padEnd(16)} ${r.toFixed(2)}:1  (owes ${floor})${r < floor ? '  <-- FAILS' : ''}`)
  }
}
ok(belowFloor === 0, 'every ink level is readable on every surface', belowFloor ? `${belowFloor} pairs below their floor` : '')
console.log(rows.join('\n'))

/* The three accent colours that carry text on dark. */
const ACCENTS: Array<[string, string, number]> = [
  ['brand orange', '#F76B16', 4.5],
  ['state success', '#22C55E', 4.5],
  ['state warning', '#F59E0B', 4.5],
  ['brand blueink', '#4D9AFF', 4.5],
  ['brand gold (records)', '#D4AF37', 4.5],
]
const dim = ACCENTS.filter(([, h, floor]) => ratio(hex(h), hex(SURFACES[0][1])) < floor)
ok(
  dim.length === 0,
  'the accent colours carry text on the darkest surface',
  dim.map(([n, h]) => `${n} ${h} at ${ratio(hex(h), hex(SURFACES[0][1])).toFixed(2)}:1`).join('; '),
)

for (const [f, why] of Object.entries(EXEMPT)) console.log(`\n(left light on purpose: ${f} — ${why})`)
console.log('(a static check cannot see a screen; it checks the palette and computes the contrast)')
console.log(failed === 0 ? '\nAll dark app checks passed.' : `\n${failed} CHECK${failed > 1 ? 'S' : ''} FAILED`)
process.exit(failed === 0 ? 0 : 1)
