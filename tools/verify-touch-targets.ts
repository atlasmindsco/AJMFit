/**
 * Nothing in the studio is smaller than a thumb.
 *
 * Anthony uses this app mid-set, one-handed, with wet hands. The design
 * system has said 44px since phase 1 -- `tap: '44px'` in the spacing scale
 * -- and the screens quietly ignored it. Measured in a browser at 375px,
 * 96 of 166 buttons came back under 44.
 *
 * WHY A STATIC CHECK, WHEN HEIGHT IS A RENDERED THING. It is: a button's
 * height comes from its padding and its font, which no regex can add up. So
 * this file does not try to measure. It checks the thing that IS static and
 * that regressed here -- whether each button names a FLOOR at all. A button
 * carrying `min-h-tap` cannot come out under 44 whatever its font does; a
 * button carrying nothing is one font change from 28 again, and nothing
 * will say so.
 *
 * It walks the whole studio rather than a list of files, so a screen added
 * next month is covered without anyone remembering to add it here.
 *
 * The measurements behind each decision are in docs/REDESIGN_2.0.md.
 */
import { readFileSync, readdirSync } from 'fs'
import { basename, join } from 'path'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}

const walk = (dir: string, out: string[] = []): string[] => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.name.endsWith('.tsx')) out.push(p.replace(/\\/g, '/'))
  }
  return out
}
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const FILES = [...walk('app/studio'), ...walk('components/studio')]

/**
 * A floor is a stated minimum, OR an exact height already at or above 44:
 * h-11 is 44px, h-12 is 48, h-14 is 56. Those need no extra class.
 */
const floored = (cls: string) => {
  if (/\b(h-tap|h-taplg|min-h-tap|min-h-taplg|h-full)\b/.test(cls)) return true
  const h = cls.match(/\bh-(\d+(?:\.\d+)?)\b/)
  return h != null && Number(h[1]) >= 11
}

/**
 * Height comes from a CHILD, not from the button's own classes: a row
 * wrapping two lines of text, a card wrapping a photo, the header chip
 * wrapping a 44px avatar. Each renders far taller than 44 in place and
 * collapses only in a measuring harness.
 */
const CONTENT_TALL: Record<string, number[]> = {
  'app/studio/programs/page.tsx': [3417, 3586],
  'app/studio/layout.tsx': [212],
  'components/studio/nutrition/MyPlan.tsx': [813],
  'components/studio/builder/ProgramBuilder.tsx': [262, 385],
}

/**
 * Controls whose LOOK is the point, so the reach grows instead of the box:
 * a before: pseudo-element draws an invisible 44px target over a 6px bar.
 *
 * This list stays short on purpose. A reach that overlaps a NEIGHBOUR is
 * worse than a small target, because the later element wins the overlap and
 * a tap on one control fires another -- the builder's Move up and Move down
 * sit 2px apart, and two centred 44px boxes there would have made the
 * visible up arrow move an exercise DOWN. A control gets a reach only where
 * the geometry proves nothing interactive is within 22px of it.
 */
const REACH: Record<string, number[]> = {
  // the 6px exercise progress strip: padding above, label text below
  'app/studio/programs/page.tsx': [3126],
  // a 24px switch in settings rows that sit ~60px apart
  'app/studio/settings/page.tsx': [262],
}
const REACH_CLS = /before:absolute before:inset-x-0 before:top-1\/2 before:-translate-y-1\/2 before:h-tap before:content-\[''\]/

/**
 * STILL UNDER 44, AND NOT FIXABLE BY A CLASS. Each is packed tightly enough
 * that neither growing the box nor growing the reach works: the box would
 * reflow the row, and the reach would overlap the control beside it and
 * steal its taps. They need a layout decision.
 *
 * Pinned by count so the list can only shrink on purpose.
 */
const KNOWN_SMALL: Record<string, number[]> = {
  'app/studio/programs/page.tsx': [4767, 4875],          // intensity switch 24, done box 24
  'components/studio/builder/ProgramBuilder.tsx': [275, 283, 292, 399], // move 24, delete 28
}

/** Walk to a tag's real end: `(e) => ...` in an attribute ends a lazy regex early. */
function tagEnd(s: string, from: number): number {
  let i = from, depth = 0, quote: string | null = null
  for (; i < s.length; i++) {
    const c = s[i]
    if (quote) { if (c === quote) quote = null; continue }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue }
    if (c === '{') depth++
    else if (c === '}') depth--
    else if (c === '>' && depth === 0) break
  }
  return i
}
type Btn = { file: string; line: number; cls: string }
function buttonsIn(f: string): Btn[] {
  const s = read(f)
  const out: Btn[] = []
  for (const m of s.matchAll(/<(button|a)\b/g)) {
    const tag = m[1]
    const start = (m.index ?? 0) + tag.length + 1
    const attrs = s.slice(start, tagEnd(s, start))
    if (tag === 'a' && !/href=/.test(attrs)) continue
    const cls = attrs.match(/className="([^"]*)"/)?.[1]
      ?? attrs.match(/className=\{`([\s\S]*?)`\}/)?.[1]
      ?? null
    if (cls === null) continue
    out.push({ file: f, line: s.slice(0, m.index).split('\n').length, cls })
  }
  return out
}

console.log('\nThe floor rule itself says 44, not nearly-44')
/* Nothing in the studio happens to use h-10, so loosening the threshold to
   40px changed no result and a mutation went unnoticed. The rule is tested
   directly here so the number cannot drift. */
ok(!floored('px-3 py-2 h-10'), 'a 40px fixed height is not a floor')
ok(floored('px-3 py-2 h-11'), 'a 44px one is')
ok(floored('px-3 py-2 h-12'), 'and so is 48px')
ok(floored('min-h-tap px-3 py-2'), 'a stated minimum is')
ok(!floored('px-3 py-2'), 'and padding on its own is not')

console.log('\nEvery button in the studio names a height floor')
let checked = 0, tall = 0, reach = 0, small = 0
const bare: string[] = []
for (const f of FILES) {
  for (const b of buttonsIn(f)) {
    if ((CONTENT_TALL[f] ?? []).includes(b.line)) { tall++; continue }
    if ((KNOWN_SMALL[f] ?? []).includes(b.line)) { small++; continue }
    if ((REACH[f] ?? []).includes(b.line)) {
      reach++
      ok(REACH_CLS.test(b.cls), `${basename(f)}:${b.line} keeps its 44px reach`)
      continue
    }
    checked++
    if (!floored(b.cls)) bare.push(`${basename(f)}:${b.line}`)
  }
}
ok(bare.length === 0, 'no button is left without one', bare.slice(0, 12).join(' '))
ok(checked >= 200, 'there are buttons to check at all', `${checked} checked`)
ok(FILES.length >= 40, 'and files to find them in', `${FILES.length} files`)

console.log('\nThe exceptions are named, not inferred')
ok(tall === 6, 'six buttons take their height from their content', `${tall}`)
ok(reach === 2, 'two grow their reach instead of their box', `${reach}`)
ok(small === 6, 'six are still under 44 and all six are named', `${small}`)
/* Nothing may carry a reach that is not on the list, because two reaches
   near each other steal one another's taps. */
let strays: string[] = []
for (const f of FILES) {
  for (const b of buttonsIn(f)) {
    if ((REACH[f] ?? []).includes(b.line)) continue
    if (/before:h-tap|before:w-tap/.test(b.cls)) strays.push(`${basename(f)}:${b.line}`)
  }
}
ok(strays.length === 0, 'and no unlisted button has grown a reach', strays.join(' '))

console.log('\nNo fixed-size button is under the minimum')
/* On the BUTTON's own class, not anywhere in the file: a 16px <svg> or a
   32px spinner inside a 44px button is right, and flagging those was the
   first version of this check being wrong rather than the code. */
const under: string[] = []
for (const f of FILES) {
  for (const b of buttonsIn(f)) {
    if ((KNOWN_SMALL[f] ?? []).includes(b.line)) continue
    const box = b.cls.match(/\bw-(\d+(?:\.\d+)?) h-(\d+(?:\.\d+)?)\b/)
    if (box && Number(box[2]) < 11) under.push(`${basename(f)}:${b.line} ${box[0]}`)
  }
}
ok(under.length === 0, 'no button is fixed below 44px', under.join(', '))

console.log('\nThe bigger buttons still fit where they sit')
const search = read('components/studio/FoodSearchSheet.tsx')
/* The clear-X sits INSIDE the search box. Growing it to 44 without growing
   the box's right padding puts it on top of what the client typed. */
ok(/w-full pl-9 pr-tap py-2\.5/.test(search),
  'the search box reserves a full 44px for the clear button')
ok(/absolute right-0 top-1\/2 -translate-y-1\/2 w-tap h-tap/.test(search),
  'and the clear button is flush in it, not overhanging the text')
const plan = read('components/studio/nutrition/MyPlan.tsx')
ok(!/justify-center[^"]*text-left|text-left[^"]*justify-center/.test(plan),
  'no left-aligned button was centred by the resize')

console.log('\nThe design system still says 44')
const tw = readFileSync('tailwind.config.ts', 'utf8')
ok(/tap: '44px'/.test(tw), 'the spacing scale still defines tap as 44px')
ok(/taplg: '48px'/.test(tw), 'and taplg as 48px')

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
