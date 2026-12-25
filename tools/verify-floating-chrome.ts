/* DOES THE FLOATING CHROME COVER THE WRITING UNDERNEATH IT
 *
 * The studio had four things that floated above the page and never scrolled:
 * the bottom navigation, the FEEDBACK pill, the active-workout bar, and the
 * Kid Striker launcher. Each is `position: fixed` with a bottom offset, so
 * each one hides a horizontal band of whatever is behind it.
 *
 * The page's own clearance is a single bottom padding on the main element. On
 * 10 December 2026 that padding was 96px on a phone while Kid Striker stood
 * from 88px to 188px, so the last 92px of every studio screen scrolled
 * underneath an 86-pixel-wide cartoon.
 *
 * This had been written down as a finding twice and fixed neither time,
 * because "the mascot covers some text" reads like a matter of taste. It
 * isn't. It is two numbers, and one of them is smaller than the other.
 *
 * PHASE 1 FIXED IT THE WRONG WAY ROUND, and this file is why that was
 * possible: it raised the padding to 196px so the arithmetic came out right.
 * Nothing was covered any more, and every screen in the app now ended in a
 * sixth of a phone of empty space, kept there to make room for a character
 * nobody had ever tapped. Phase 6 moved him into the header instead.
 *
 * So this file does not ask whether anything LOOKS wrong. It reads the
 * padding out of the layout, works out how high every floating element
 * reaches, and fails when the tallest one reaches higher than the padding
 * that is supposed to clear it.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-floating-chrome.ts
 */
import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

/* Comments blanked before anything is read out of the source. The line
   `which is why <main> carried 196px of bottom padding` is a COMMENT in the
   layout explaining this very fix, and the first version of this check read
   it as the main element and came away with no padding at all. Third time
   this trap has been sprung in this codebase; blanked, not removed, so line
   numbers still point where they should. */
const stripComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/.*$/gm, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, (c) => c.replace(/[^\n]/g, ' '))

/* Tailwind's spacing scale is quarter-rem: bottom-6 is 24px, h-11 is 44px.
   An arbitrary value in brackets is already in pixels. */
const SCALE = 4
const px = (raw: string | undefined): number | null => {
  if (!raw) return null
  const bracket = raw.match(/^\[calc\((\d+(?:\.\d+)?)px/) ?? raw.match(/^\[(\d+(?:\.\d+)?)px\]$/)
  if (bracket) return parseFloat(bracket[1])
  const step = raw.match(/^(\d+(?:\.\d+)?)$/)
  if (step) return parseFloat(step[1]) * SCALE
  return null
}

const LAYOUT = 'app/studio/layout.tsx'
const CHROME: string[] = [
  LAYOUT,
  'components/studio/FeedbackSheet.tsx',
  'components/studio/ActiveWorkoutBar.tsx',
]

/* HEIGHTS THE SOURCE CANNOT STATE.
 *
 * The nav and the resume bar are sized by their contents, so no class says
 * how tall they are. Guessing would make the arithmetic below decorative, and
 * leaving them out is worse: with Kid Striker gone, NOTHING declares a height
 * any more, so the first run of this file after phase 6 compared the padding
 * against minus infinity and passed itself.
 *
 * These two numbers were measured in a browser at 375px on 25 December 2026,
 * from the real markup. Any persistent floater that neither declares a height
 * nor appears here fails the check below, so a new one cannot slip in
 * unmeasured.
 */
const MEASURED: Array<{ sig: RegExp; height: number; what: string }> = [
  { sig: /fixed bottom-0 left-0 right-0 z-50/, height: 62.8, what: 'the tab bar' },
  { sig: /fixed bottom-\[calc\(76px\+env\(safe-area-inset-bottom\)\)\] md:bottom-4/, height: 61.6, what: 'the active-workout bar' },
]

console.log('THE PADDING THAT IS MEANT TO CLEAR THE FLOATING CHROME\n')

/* ── 1. What clearance does the page actually give? ───────────────────────── */
const layoutSrc = readFileSync(LAYOUT, 'utf8')
const layoutCode = stripComments(layoutSrc)
const mainLine = layoutCode.split('\n').find((l) => /<main\b/.test(l))
ok(mainLine !== undefined, 'the studio layout still has one main element to measure')

const mobilePad = px(mainLine?.match(/(?:^|\s)pb-(\[[^\]]+\]|\d+(?:\.\d+)?)/)?.[1])
const desktopPad = px(mainLine?.match(/md:pb-(\[[^\]]+\]|\d+(?:\.\d+)?)/)?.[1])
ok(mobilePad !== null, `a phone gets ${mobilePad ?? '?'}px of bottom padding`)
ok(desktopPad !== null, `a desktop gets ${desktopPad ?? '?'}px`)

/* ── 2. How high does each floating thing actually reach? ─────────────────── */
type Floater = {
  where: string
  mobileTop: number | null
  desktopTop: number | null
  declaredHeight: number | null
  knownHeight: number | null
  transient: boolean
}
const floaters: Floater[] = []

/* A panel the customer OPENED is meant to sit over the page — the chat
   window, the feedback sheet, the "are you sure" bar. Those are guarded by a
   condition a line or two above them: {chatOpen && (, return open ? (,
   if (confirming) {. Persistent chrome has no such guard: the nav and the bar
   are simply there.

   Treating the two alike is what made the first version of this check fail on
   the open chat window reaching 620px, which is not a bug — it is a window. */
const GUARD = /&&\s*\(\s*$|^\s*if\s*\(|\?\s*\($/

for (const file of CHROME) {
  const lines = stripComments(readFileSync(file, 'utf8')).split('\n')
  lines.forEach((line, i) => {
    if (!/\bfixed\b/.test(line)) return
    const guarded = lines.slice(Math.max(0, i - 4), i).some((l) => GUARD.test(l))
    const mobileBottom = px(line.match(/(?:^|["'\s])bottom-(\[[^\]]+\]|\d+(?:\.\d+)?)/)?.[1])
    if (mobileBottom === null) return
    const desktopBottom = px(line.match(/md:bottom-(\[[^\]]+\]|\d+(?:\.\d+)?)/)?.[1])
    const declaredHeight = px(line.match(/(?:^|["'\s])h-(\[[^\]]+\]|\d+(?:\.\d+)?)/)?.[1])
    const measured = MEASURED.filter((m) => m.sig.test(line))
    const knownHeight = declaredHeight ?? (measured.length === 1 ? measured[0].height : null)
    floaters.push({
      where: `${file.replace(/^.*\//, '')}:${i + 1}`,
      mobileTop: knownHeight === null ? null : mobileBottom + knownHeight,
      desktopTop: knownHeight === null || desktopBottom === null ? null : desktopBottom + knownHeight,
      declaredHeight,
      knownHeight,
      transient: guarded,
    })
  })
}

ok(floaters.length >= 3, `found ${floaters.length} floating elements in the studio chrome`)

const persistent = floaters.filter((f) => !f.transient)
ok(persistent.length >= 2, `${persistent.length} of them are always on screen`)

/* Anti-vacuous: every persistent floater has a height from somewhere. Add one
   that declares no height and is not in MEASURED, and this fails rather than
   quietly dropping out of the arithmetic. */
const unmeasured = persistent.filter((f) => f.knownHeight === null)
ok(
  unmeasured.length === 0,
  'every always-on-screen floater has a height, declared or measured',
  unmeasured.map((f) => `${f.where} has neither`).join('; '),
)
for (const f of floaters) {
  const reach =
    f.mobileTop === null
      ? 'height unknown'
      : `reaches ${f.mobileTop}px on a phone${f.desktopTop !== null ? `, ${f.desktopTop}px on a desktop` : ''}`
  console.log(`         ${f.where.padEnd(28)} ${f.transient ? 'opens over the page on purpose' : reach}`)
}

/* ── 3. Does the clearance clear it? ─────────────────────────────────────── */
const measurable = persistent.filter((f) => f.mobileTop !== null)
const tallestMobile = measurable.length ? Math.max(...measurable.map((f) => f.mobileTop as number)) : Number.POSITIVE_INFINITY
const withDesktop = persistent.filter((f) => f.desktopTop !== null)
const tallestDesktop = withDesktop.length ? Math.max(...withDesktop.map((f) => f.desktopTop as number)) : Number.POSITIVE_INFINITY

console.log('')
ok(
  mobilePad !== null && mobilePad >= tallestMobile,
  'the phone padding clears the tallest floater',
  `${mobilePad}px of padding vs ${tallestMobile}px reached${mobilePad !== null && mobilePad < tallestMobile ? ` — ${(tallestMobile - mobilePad).toFixed(1)}px of every studio screen scrolls underneath it` : ''}`,
)
ok(
  desktopPad !== null && desktopPad >= tallestDesktop,
  'and the desktop padding does too',
  `${desktopPad}px vs ${tallestDesktop}px${desktopPad !== null && desktopPad < tallestDesktop ? ` — ${(tallestDesktop - desktopPad).toFixed(1)}px covered` : ''}`,
)

/* The padding is clearance, not decoration. Leaving far more than the tallest
   floater needs is the phase 1 mistake in the other direction: dead screen on
   every page. 48px of slack is generous and still honest. */
ok(
  mobilePad !== null && mobilePad - tallestMobile <= 48,
  'and it is not padding the screen out far past what floats there',
  `${mobilePad}px for a ${tallestMobile}px reach`,
)

/* ── 4. The oversized persistent character is gone; the character is not. ── */
console.log('\nTHE CHARACTER STAYS, THE OVERSIZED FLOATER DOES NOT\n')

const tallPersistent = persistent.filter((f) => f.declaredHeight !== null && (f.declaredHeight as number) > 44)
ok(
  tallPersistent.length === 0,
  'nothing always on screen declares a height taller than a tap target',
  tallPersistent.map((f) => `${f.where} is ${f.declaredHeight}px`).join('; '),
)

const strikerFixed = CHROME.some((file) =>
  stripComments(readFileSync(file, 'utf8'))
    .split('\n')
    .some((l) => /\bfixed\b/.test(l) && /kid-striker/i.test(l)),
)
ok(!strikerFixed, 'Kid Striker is not parked on top of the page any more')

/* ... and he is still here. Deleting the character would pass every check
   above and break the brief, which says to preserve him. */
ok(/kid-striker-head\.webp/.test(layoutCode), 'the official artwork is still what the launcher shows')
ok(/Ask Kid Striker, AI Assistant/.test(layoutCode), 'and he is still named in the label a screen reader reads')
ok(/w-tap h-tap rounded-full/.test(layoutCode), 'his button is a 44px target in the header')
ok(!/w-\[86px\]|h-\[100px\]/.test(layoutCode), 'the 86x100 standing figure is gone from the layout')

/* ── 5. Feedback is a menu item, not a fixed control. ──────────────────── */
console.log('\nFEEDBACK IS SOMETHING YOU GO TO, NOT SOMETHING IN THE WAY\n')
const sheet = stripComments(readFileSync('components/studio/FeedbackSheet.tsx', 'utf8'))
ok(!/fixed bottom-/.test(sheet), 'the feedback control does not float at the bottom of every screen')
ok(/return open \? \(/.test(sheet), 'and it is on screen only when it was asked for')
ok(/Send feedback/.test(layoutCode), 'it is reachable from the profile menu')
const menuItems = (layoutCode.match(/role="menuitem"/g) ?? []).length
ok(menuItems >= 3, 'which holds Settings, feedback and sign out', `${menuItems} items`)
ok(!/FeedbackButton/.test(layoutCode), 'the old floating pill is not imported any longer')

console.log(failed === 0 ? '\nAll floating-chrome checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
