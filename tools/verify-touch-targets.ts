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
 * next month is covered without anyone remembering to add it here, and it
 * carries no exemption but the two controls whose hit area was measured by
 * hand.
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
/*
 * Keyed on the control, not on its line number.
 *
 * This was a list of line numbers, and a one-line import added 150 lines
 * further up renamed both entries: the allowlisted strip became a stray and
 * the check failed on a change that touched nothing it guards. A guard that
 * cries wolf on unrelated edits gets its numbers bumped without thought,
 * which is the same as not having it.
 *
 * Each string must appear in the control's OWN attributes -- buttonsIn reads
 * only as far as the tag's end -- so these identify one control each rather
 * than a region of the file.
 */
const REACH: Record<string, string[]> = {
  // the 6px exercise progress strip: padding above, label text below
  'app/studio/programs/page.tsx': ['goToExercise(i)'],
  // a 24px switch in settings rows that sit ~60px apart
  'app/studio/settings/page.tsx': ['role="switch"'],
  /* The community profile's two privacy switches. Same control as the
     settings ones: a 24px-tall switch with a 44px invisible reach around it,
     because a thumb aiming at a toggle should not have to hit the toggle. */
  'app/studio/community/profile/page.tsx': ['role="switch"'],
}
const REACH_CLS = /before:absolute before:inset-x-0 before:top-1\/2 before:-translate-y-1\/2 before:h-tap before:content-\[''\]/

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
type Btn = { file: string; line: number; cls: string; attrs: string }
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
    out.push({ file: f, line: s.slice(0, m.index).split('\n').length, cls, attrs })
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
let checked = 0, reach = 0
const bare: string[] = []
for (const f of FILES) {
  for (const b of buttonsIn(f)) {
    if ((REACH[f] ?? []).some((marker) => b.attrs.includes(marker))) {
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

console.log('\nThe only exception is a measured reach')
/* There were two other exemption lists here: buttons whose height came from
   a child, and six that were genuinely small and "needed a layout change".
   Both are gone. The six were rebuilt -- the whole intensity row is the
   switch now, the reorder arrows sit side by side instead of stacked two
   pixels apart, and removing an exercise moved into its own sheet. The
   content-tall list went because nobody had measured it: the collapsed-row
   status is a line of text and a 16px chevron when nothing has been logged,
   about 36px, and the builder's day row measured 42. An exemption nobody
   measured is a guess, and a floor costs a tall button nothing. */
/* Three since 27 December: the two settings switches and the community
   profile's privacy switches are the same control, a 24px toggle with a
   44px invisible reach around it. The number is pinned so a fourth has to
   be justified here rather than appearing quietly. */
ok(reach === 3, 'three controls grow their reach instead of their box', `${reach}`)
/* Nothing may carry a reach that is not on the list, because two reaches
   near each other steal one another's taps. */
let strays: string[] = []
for (const f of FILES) {
  for (const b of buttonsIn(f)) {
    if ((REACH[f] ?? []).some((marker) => b.attrs.includes(marker))) continue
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

console.log('\nThe six rebuilt rows kept what they do')
/* Removing an exercise used to be a 28px x in the list row. It is now ONLY
   in the config sheet, so if that button or its wiring goes, a client can
   build a day and never be able to take anything out of it again. That is a
   worse bug than the one this replaced, so both ends are pinned. */
const sheet = read('components/studio/builder/ExerciseConfigSheet.tsx')
const builder = read('components/studio/builder/ProgramBuilder.tsx')
ok(/onRemove: \(\) => void/.test(sheet), 'the sheet still takes an onRemove')
ok(/onClick=\{onRemove\}/.test(sheet), 'and still wires a button to it')
ok(/Remove from this day/.test(sheet), 'and the button still says what it does')
ok(/onRemove=\{\(\) => \{/.test(builder), 'and the builder still passes one in')
/* The arrows are the only way to reorder -- there is no drag-and-drop --
   so they stay in the row, side by side rather than stacked. */
ok(/aria-label="Move up"/.test(builder) && /aria-label="Move down"/.test(builder),
  'both reorder arrows are still in the list row')
ok(!/flex flex-col gap-0\.5 shrink-0/.test(builder),
  'and are not stacked in a 24px-tall column any more')
/* The whole intensity row is the switch, not a 24px toggle beside a dead
   label. If it narrows back to the toggle, w-full goes with it. */
const prog = read('app/studio/programs/page.tsx')
ok(/role="switch"[\s\S]{0,200}?className="min-h-tap w-full flex items-center justify-between/.test(prog),
  'the intensity switch is still the full row')

console.log('\nThe design system still says 44')
const tw = readFileSync('tailwind.config.ts', 'utf8')
ok(/tap: '44px'/.test(tw), 'the spacing scale still defines tap as 44px')
ok(/taplg: '48px'/.test(tw), 'and taplg as 48px')

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
