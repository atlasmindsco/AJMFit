/**
 * Nothing in the food flow is smaller than a thumb.
 *
 * Anthony uses this app mid-set, one-handed, with wet hands. The design
 * system has said 44px since phase 1 -- `tap: '44px'` in the spacing scale --
 * and the food flow quietly ignored it: 32 of its buttons measured between
 * 20 and 42 in the browser. The close buttons were 32 and 36, the serving
 * steppers 40, the clear-search X 24.
 *
 * WHY A STATIC CHECK, WHEN HEIGHT IS A RENDERED THING. It is: a button's
 * height comes from its padding and its font, which no regex can add up. So
 * this file does not try to measure. It checks the thing that IS static and
 * that regressed here -- whether each button names a FLOOR at all. A button
 * carrying `min-h-tap` cannot come out under 44 whatever its font does; a
 * button carrying nothing is one font change away from 28 again, and nothing
 * will say so.
 *
 * The measurements that justify each fix were taken in the browser at 375px
 * and are written up in docs/REDESIGN_2.0.md.
 */
import { readFileSync } from 'fs'
import { basename } from 'path'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}

const FILES = [
  'components/studio/FoodSearchSheet.tsx',
  'components/studio/UnitPickerSheet.tsx',
  'components/studio/BarcodeScanner.tsx',
  'components/studio/nutrition/FoodGuide.tsx',
  'components/studio/nutrition/MyPlan.tsx',
  'components/studio/nutrition/Recommends.tsx',
  'app/studio/programs/page.tsx',
  'components/studio/builder/ProgramBuilder.tsx',
  'components/studio/builder/ExercisePickerSheet.tsx',
  'components/studio/builder/ExerciseConfigSheet.tsx',
  'components/studio/builder/StartFrom.tsx',
]
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
/* A floor is a stated minimum, OR an exact height already at or above 44:
   h-11 is 44px, h-12 is 48, h-14 is 56. Those need no extra class. */
const floored = (cls: string) => {
  if (/\b(h-tap|h-taplg|min-h-tap|min-h-taplg|h-full)\b/.test(cls)) return true
  const h = cls.match(/\bh-(\d+(?:\.\d+)?)\b/)
  return h != null && Number(h[1]) >= 11
}

/**
 * The one button here whose height comes from its CONTENT, not its own
 * classes: a meal row wrapping a photo, which renders far taller than 44.
 * Named rather than pattern-matched, so a second one cannot slip in behind
 * the same excuse.
 */
const CONTENT_TALL: Record<string, number[]> = {
  'MyPlan.tsx': [813],
  /* Rows wrapping two stacked lines of text: each renders far taller than
     44 in place and collapses only in a measuring harness. */
  'page.tsx': [3417, 3586],
  'ProgramBuilder.tsx': [262, 385],
}

/**
 * Controls whose LOOK is the point, so the reach grows instead of the box:
 * a before: pseudo-element draws an invisible 44px target over a 6px bar.
 *
 * This list is deliberately short. A reach that overlaps a NEIGHBOUR is
 * worse than a small target, because the later element wins the overlap and
 * a tap on one control fires another -- the builder's Move up and Move down
 * sit 2px apart, and two centred 44px boxes there would have made the
 * visible up arrow move an exercise DOWN. So a control gets a reach only
 * where the geometry proves nothing interactive is within 22px of it.
 */
const REACH_NOT_BOX: Record<string, number[]> = {
  /* The exercise progress strip. inset-x-0 keeps it inside its own width,
     so sibling pips cannot steal each other; above it is padding and below
     it a line of label text, neither of them a control. */
  'page.tsx': [3126],
}

/**
 * STILL UNDER 44, AND NOT FIXABLE BY A CLASS. Each of these is packed
 * tightly enough that neither growing the box nor growing the reach works:
 * the box would reflow the row, and the reach would overlap the control
 * next to it and steal its taps. They need a layout decision, which is a
 * bigger change than a size pass and is written up in the docs.
 *
 * Pinned by count so the list can only shrink on purpose.
 */
const KNOWN_SMALL: Record<string, number[]> = {
  'page.tsx': [4767, 4875],          // intensity switch 24, done box 24
  'ProgramBuilder.tsx': [275, 283, 292, 399], // move up/down 24, delete 28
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

console.log('\nThe floor rule itself says 44, not nearly-44')
/* Nothing in these files happens to use h-10, so loosening the threshold
   to 40px changed no result and the mutation went unnoticed. The rule is
   tested directly here so the number cannot drift. */
ok(!floored('px-3 py-2 h-10'), 'a 40px fixed height is not a floor')
ok(floored('px-3 py-2 h-11'), 'a 44px one is')
ok(floored('px-3 py-2 h-12'), 'and so is 48px')
ok(floored('min-h-tap px-3 py-2'), 'a stated minimum is')
ok(!floored('px-3 py-2'), 'and padding on its own is not')

console.log('\nEvery button in the food flow and the workout screens names a height floor')
let checked = 0
let exempt = 0
let small = 0
for (const f of FILES) {
  const s = read(f)
  const file = basename(f)
  const bare: string[] = []
  for (const m of s.matchAll(/<(button|a)\b/g)) {
    const tag = m[1]
    const start = (m.index ?? 0) + tag.length + 1
    const attrs = s.slice(start, tagEnd(s, start))
    if (tag === 'a' && !/href=/.test(attrs)) continue
    const cls = attrs.match(/className="([^"]*)"/)?.[1]
      ?? attrs.match(/className=\{`([\s\S]*?)`\}/)?.[1]
      ?? null
    if (cls === null) continue
    const line = s.slice(0, m.index).split('\n').length
    if ((CONTENT_TALL[file] ?? []).includes(line)) { exempt++; continue }
    if ((KNOWN_SMALL[file] ?? []).includes(line)) { small++; continue }
    checked++
    if (!floored(cls)) bare.push(`:${line}`)
  }
  ok(bare.length === 0, `${file}: every button states a minimum height`, bare.join(' '))
}
ok(checked >= 120, 'there are buttons to check at all', `${checked} checked`)
ok(exempt === 5, 'five buttons are excused, and each is named', `${exempt} excused`)
ok(small === 6, 'six are still under 44 and all six are named', `${small} named`)

console.log('\nThe one control that grows its reach instead of its box')
const prog = read('app/studio/programs/page.tsx')
/* An explicit 44px box, not inset arithmetic. The arithmetic form measured
   43 and 30 in two places where it was meant to be 44 and 48. */
ok(/before:absolute before:inset-x-0 before:top-1\/2 before:-translate-y-1\/2 before:h-tap before:content-\[''\][^"]*flex-1 h-1\.5/.test(prog),
  'the 6px exercise strip carries a 44px reach')
const reaches = (prog.match(/before:h-tap|before:w-tap/g) ?? []).length
ok(reaches === 1, 'and it is the only one, so no two reaches can overlap', `${reaches} found`)
for (const f of FILES.filter((x) => !x.endsWith('programs/page.tsx'))) {
  ok(!/before:h-tap|before:w-tap/.test(read(f)), `${basename(f)} uses no reach trick`)
}

console.log('\nNo fixed-size box is under the minimum')
/* `w-8 h-8` and friends set an exact size, so a floor elsewhere in the class
   cannot save them. These are the close buttons and the steppers. */
for (const f of FILES) {
  const under: string[] = []
  const s = read(f)
  /* On the BUTTON's own class, not anywhere in the file: a 16px <svg> or a
     32px spinner inside a 44px button is right, and flagging those was the
     first version of this check being wrong rather than the code. */
  for (const m of s.matchAll(/<(button|a)\b/g)) {
    const tag = m[1]
    const start = (m.index ?? 0) + tag.length + 1
    const attrs = s.slice(start, tagEnd(s, start))
    if (tag === 'a' && !/href=/.test(attrs)) continue
    const cls = attrs.match(/className="([^"]*)"/)?.[1]
      ?? attrs.match(/className=\{`([\s\S]*?)`\}/)?.[1]
      ?? ''
    const box = cls.match(/\bw-(\d+(?:\.\d+)?) h-(\d+(?:\.\d+)?)\b/)
    if (box && Number(box[2]) < 11) {
      const line = s.slice(0, m.index).split('\n').length
      if ((KNOWN_SMALL[basename(f)] ?? []).includes(line)) continue
      under.push(`:${line} ${box[0]} (${Number(box[2]) * 4}px)`)
    }
  }
  ok(under.length === 0, `${basename(f)}: no button is fixed below 44px`, under.join(', '))
}

console.log('\nThe bigger buttons still fit where they sit')
const search = read('components/studio/FoodSearchSheet.tsx')
/* The clear-X sits INSIDE the search box. Growing it to 44 without growing
   the box's right padding puts it on top of what the client typed. */
ok(/w-full pl-9 pr-tap py-2\.5/.test(search),
  'the search box reserves a full 44px for the clear button')
ok(/absolute right-0 top-1\/2 -translate-y-1\/2 w-tap h-tap/.test(search),
  'and the clear button is flush in it, not overhanging the text')
/* A label centred in a taller box, except where the button says text-left. */
const plan = read('components/studio/nutrition/MyPlan.tsx')
ok(!/justify-center[^"]*text-left|text-left[^"]*justify-center/.test(plan),
  'no left-aligned button was centred by the resize')

console.log('\nThe design system still says 44')
const tw = readFileSync('tailwind.config.ts', 'utf8')
ok(/tap: '44px'/.test(tw), "the spacing scale still defines tap as 44px")
ok(/taplg: '48px'/.test(tw), 'and taplg as 48px')

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
