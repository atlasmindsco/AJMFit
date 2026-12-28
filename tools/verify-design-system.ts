/**
 * AJM Fit 2.0: the palette, and the decisions inside it.
 *
 * Phase 1 of the redesign remapped what the SEMANTIC tokens resolve to rather
 * than editing screens. The app already had `bg-surface-raised`, `text-ink`,
 * `brand-blue` and the rest in 60-odd files, so changing the values moved
 * every screen at once with no component edits -- and, more to the point, with
 * no chance of the dark-mode inherit trap, where a token that stops existing
 * does not error but silently falls through to navy on near-black.
 *
 * Contrast is COMPUTED here, every run, not asserted by hand. The 1.0 palette
 * shipped `text-brand-blue` failing AA on dark and nobody noticed for months;
 * the arithmetic belongs in CI, not in a comment.
 *
 * Two deliberate splits this file defends:
 *
 *   The public marketing pages keep the 1.0 brand colours. What a visitor sees
 *   before they buy is Anthony's decision, not a side effect of an in-app
 *   redesign, so app/(site)/** and the OG image are left alone.
 *
 *   FIVE navigation tabs as of 27 December. This said four, because the
 *   redesign concepts disagreed with each other -- three mockups, three
 *   different tab sets -- and Anthony had set four as the ceiling on
 *   23 December. He chose the fifth himself on 27 December, for Community,
 *   and it is measured to fit; see verify-nav.ts for the numbers. The first
 *   four keep their order, so nothing a client has learned moved.
 */
import { readFileSync, readdirSync } from 'fs'
import { join } from 'path'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`  ${cond ? 'ok  ' : 'FAIL'}  ${label}${extra ? '   ' + extra : ''}`)
}
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')

const lum = (h: string) => {
  const c = (h.replace('#', '').match(/../g) ?? []).map((x) => parseInt(x, 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const ratio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

const tw = read('tailwind.config.ts')
const css = read('app/globals.css')
const token = (name: string) => tw.match(new RegExp(`\\b${name}: '(#[0-9A-Fa-f]{6})'`))?.[1] ?? ''

console.log('\nThe 2.0 palette, and the decisions inside it\n')

// --- the values are what the brief asked for ------------------------------
const PAGE = token('base'), CARD = token('raised'), OVER = token('overlay')
ok(PAGE === '#0B0D10', 'page surface', PAGE)
ok(CARD === '#171B22', 'card surface', CARD)
ok(OVER === '#20252D', 'elevated surface', OVER)
ok(token('blue') === '#3478F6', 'primary blue', token('blue'))
ok(token('orange') === '#FF7825', 'signature orange', token('orange'))
ok(token('gold') === '#F5C451', 'achievement gold', token('gold'))
ok(token('success') === '#32D583', 'success green', token('success'))

// The CSS variables must move WITH the tokens or the app renders in two blacks.
ok(/--studio-bg: #0B0D10;/.test(css), 'the css variable agrees with the token')
ok(/--studio-raised: #171B22;/.test(css), '  and so does the card one')
ok(/--studio-overlay: #20252D;/.test(css), '  and the elevated one')

// --- an elevated surface must actually be ABOVE the card ------------------
/* 1.0 had overlay (#1A1A1A) DARKER than raised (#1C1C1C), so a sheet opened
   on top of a card sank into it instead of lifting off it. */
ok(lum(OVER) > lum(CARD), 'the elevated surface is lighter than the card it sits on',
  `${OVER} over ${CARD}`)
ok(lum(CARD) > lum(PAGE), '  and the card is lighter than the page')

// --- contrast, computed ---------------------------------------------------
const onCard: Array<[string, string, number]> = [
  ['gold on a card', token('gold'), 4.5],
  ['orange on a card', token('orange'), 4.5],
  ['success green on a card', token('success'), 4.5],
  ['blueink on a card', token('blueink'), 4.5],
]
for (const [label, hex, min] of onCard) {
  const r = ratio(hex, CARD)
  ok(r >= min, `${label} clears AA`, `${r.toFixed(2)}:1`)
}
/* Blue is the exception and it is deliberate. White on #3478F6 is 4.07:1 --
   large text only, as a button label is. The 1.0 blue was 3.95:1, so this is
   a small improvement, not a new problem. Blue TEXT on a card is what
   blueink exists for; the check above is the one that matters. */
const btn = ratio('#FFFFFF', token('blue'))
ok(btn >= 3, 'a white button label on blue clears AA Large', `${btn.toFixed(2)}:1`)
ok(ratio(token('blue'), CARD) < 4.5,
  'and blue-on-card is still known to fail, so blueink stays the text colour',
  `${ratio(token('blue'), CARD).toFixed(2)}:1`)

// --- no drift: the app must not hard-code a 1.0 colour --------------------
const OLD = ['#1A7BFF', '#F76B16', '#D4AF37', '#22C55E', '#111111', '#1C1C1C']
const walk = (d: string, out: string[] = []): string[] => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(tsx|ts|css)$/.test(e.name)) out.push(p)
  }
  return out
}
const appFiles = ['app/studio', 'app/luffy', 'components'].flatMap((r) => walk(r))
ok(appFiles.length > 50, 'there are app files to check', `${appFiles.length}`)
const drifted: string[] = []
for (const f of appFiles) {
  const body = readFileSync(f, 'utf8')
  for (const old of OLD) if (new RegExp(old, 'i').test(body)) drifted.push(`${f.replace(/\\/g, '/')} ${old}`)
}
ok(drifted.length === 0, 'no app file hard-codes a 1.0 colour', drifted.slice(0, 3).join('; '))

// --- the public site keeps the 1.0 brand, on purpose ----------------------
ok(/--blue: #1A7BFF;/.test(css), 'the public site keeps its blue')
ok(/--orange: #F76B16;/.test(css), '  and its orange')

// --- typography -----------------------------------------------------------
const layout = read('app/layout.tsx')
ok(/from 'next\/font\/google'/.test(layout) && /\bInter\b/.test(layout), 'body copy is Inter')
/* The import, specifically. Checking only for the name matched the
   `const barlowCondensed = ...` line, so dropping the import alone slipped
   past -- caught by mutating it. */
ok(/import \{[^}]*Barlow_Condensed[^}]*\} from 'next\/font\/google'/.test(layout),
  'the condensed athletic face is kept for headings')
ok(/barlowCondensed\.variable/.test(layout), '  and is applied to the document')
ok(/display: \['var\(--font-barlow-condensed\)'/.test(tw), '  and the display token points at it')
ok(/body: \['var\(--font-inter\)'/.test(tw), '  and the token points at it')
ok(!/var\(--font-barlow\)/.test(css), '  with no stale reference left in the stylesheet')

// --- navigation: five tabs, the first four unmoved ------------------------
const nav = read('lib/nav.ts')
const labels = Array.from(nav.matchAll(/label: '([^']+)'/g)).map((m) => m[1])
/* The first FIVE labels in nav.ts are the tab bar; anything after is
   PROFILE_LINKS. This said 4 and the Community tab walked straight past it,
   reporting four tabs while five were on screen. */
const tabs = labels.slice(0, 5)
ok(tabs.join(',') === 'Today,Food,Coach,Progress,Community', 'the five tabs, Community last', tabs.join(' · '))
ok(tabs.slice(0, 4).join(',') === 'Today,Food,Coach,Progress', '  and the original four did not move')
ok(/grid-cols-5/.test(read('app/studio/layout.tsx')), 'and the bar is laid out for five')

console.log(failed === 0 ? '\nAll checks passed.\n' : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
