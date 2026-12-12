/* THE FOCUS RING HAS TO BE VISIBLE ON EVERY SURFACE IT LANDS ON
 *
 * The rule used to be `outline: 2px solid var(--blue)`. One colour, and a
 * reasonable-looking one. Measured against the surfaces it actually lands on,
 * on the live homepage:
 *
 *   on white  (#FFFFFF)   4.21:1   fine
 *   on navy   (#1B2D50)   3.46:1   fine
 *   on orange (#C2410C)   1.31:1   INVISIBLE
 *
 * Four buttons sat on that orange: FIND MY FITNESS PLAN, GET STARTED, APPLY
 * FOR COACHING and SUBSCRIBE -- the primary call to action on four surfaces.
 * Anybody navigating by keyboard could tab onto the main button of the
 * homepage and not be able to tell.
 *
 * No single colour clears 3:1 against white AND navy AND orange. That is not
 * a tuning problem, it is arithmetic: the surfaces are too far apart. So the
 * ring is two rings, one light and one dark, and whichever surface is behind
 * it, one of them stands out.
 *
 * THIS CHECK DOES THE ARITHMETIC rather than matching the text of the rule.
 * It reads the ring colours and the surface colours out of the stylesheet and
 * the Tailwind config, and fails if any surface is left without a visible
 * ring. A rule rewritten in different words still passes; a rule that quietly
 * stops being visible does not. Matching on syntax would have passed the old
 * rule happily, because there was nothing wrong with its syntax.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-focus-ring.ts
 */
import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

const css = readFileSync('app/globals.css', 'utf8')
const tw = readFileSync('tailwind.config.ts', 'utf8')

const hex = (h: string): [number, number, number] => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
]
const lum = ([r, g, b]: [number, number, number]) => {
  const a = [r, g, b].map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]
}
const contrast = (x: [number, number, number], y: [number, number, number]) => {
  const [a, b] = [lum(x), lum(y)].sort((p, q) => q - p)
  return (a + 0.05) / (b + 0.05)
}

/* Resolve a CSS custom property to its hex. */
const cssVar = (name: string): string | null => {
  const m = css.match(new RegExp(`--${name}\\s*:\\s*(#[0-9A-Fa-f]{6})`))
  return m ? m[1] : null
}
/* Resolve a Tailwind brand colour to its hex. */
const twColour = (name: string): string | null => {
  const m = tw.match(new RegExp(`\\b${name}\\s*:\\s*'(#[0-9A-Fa-f]{6})'`))
  return m ? m[1] : null
}

/* ---- the rule itself ---- */
const block = css.match(/\*:focus-visible\s*\{([^}]*)\}/)
ok(!!block, 'there is a focus-visible rule at all')

const body = block ? block[1] : ''

ok(
  /outline:[^;]*transparent/.test(body),
  'a transparent outline survives for Windows High Contrast',
  /outline:[^;]*transparent/.test(body)
    ? ''
    : 'High Contrast discards box-shadow and repaints outlines; without this the ring vanishes there',
)

/* ---- the ring colours ---- */
const shadow = body.match(/box-shadow:([^;]*);/)
const ringVars = shadow ? [...shadow[1].matchAll(/var\(--([a-z]+)\)/g)].map((m) => m[1]) : []
const ringHexes = ringVars.map(cssVar).filter((h): h is string => !!h)

ok(
  ringHexes.length >= 2,
  'the ring is built from two colours, not one',
  ringHexes.length >= 2 ? ringVars.join(' + ') : `only ${ringHexes.length} found — one colour cannot clear every surface`,
)

/* ---- the arithmetic ---- */
const SURFACES: ReadonlyArray<readonly [string, string | null]> = [
  ['white', cssVar('white')],
  ['offwhite', cssVar('offwhite')],
  ['navy', cssVar('navy')],
  ['navydeep', twColour('navydeep')],
  ['orange button fill', twColour('orangefill')],
  ['orange', cssVar('orange')],
]

const BAR = 3
const results = SURFACES.filter((s): s is readonly [string, string] => !!s[1]).map(([name, h]) => {
  /* Math.max of nothing is -Infinity, which reads as nonsense in a failure
   * message. With no ring colours the honest answer is 0: nothing is drawn. */
  const best = ringHexes.length ? Math.max(...ringHexes.map((r) => contrast(hex(r), hex(h)))) : 0
  return { name, hex: h, best: +best.toFixed(2) }
})

ok(
  results.length === SURFACES.length,
  'every surface colour resolved',
  results.length === SURFACES.length ? `${results.length} surfaces` : 'a colour token could not be read',
)

const blind = results.filter((r) => r.best < BAR)
ok(
  blind.length === 0,
  `the ring clears ${BAR}:1 on every surface it lands on`,
  blind.length ? blind.map((b) => `${b.name} ${b.hex} ${b.best}:1`).join(', ') : '',
)

/* The old single colour, kept as a worked example of why one is not enough. */
const blue = cssVar('blue')
const orangefill = twColour('orangefill')
if (blue && orangefill) {
  const old = contrast(hex(blue), hex(orangefill))
  ok(
    old < BAR,
    'the colour this replaced is still demonstrably too weak on the orange',
    `${blue} on ${orangefill} = ${old.toFixed(2)}:1, which is why it is not the ring`,
  )
}

console.log('\n  surface            best ring contrast')
for (const r of results) {
  console.log(`  ${r.name.padEnd(19)}${r.best}:1${r.best < BAR ? '   <-- INVISIBLE' : ''}`)
}

console.log(failed === 0 ? '\nAll focus ring checks passed.' : `\n${failed} CHECK${failed > 1 ? 'S' : ''} FAILED`)
process.exit(failed === 0 ? 0 : 1)
