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
]
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
const FLOOR = /\b(h-tap|h-taplg|min-h-tap|min-h-taplg|h-full)\b/

/**
 * The one button here whose height comes from its CONTENT, not its own
 * classes: a meal row wrapping a photo, which renders far taller than 44.
 * Named rather than pattern-matched, so a second one cannot slip in behind
 * the same excuse.
 */
const CONTENT_TALL: Record<string, number[]> = {
  'MyPlan.tsx': [813],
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

console.log('\nEvery button in the food flow names a height floor')
let checked = 0
let exempt = 0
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
    checked++
    if (!FLOOR.test(cls)) bare.push(`:${line}`)
  }
  ok(bare.length === 0, `${file}: every button states a minimum height`, bare.join(' '))
}
ok(checked >= 30, 'there are buttons to check at all', `${checked} checked`)
ok(exempt === 1, 'exactly one button is excused, and it is named', `${exempt} excused`)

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
