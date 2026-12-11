/* DOES THE FLOATING CHROME COVER THE WRITING UNDERNEATH IT
 *
 * The studio has four things that float above the page and never scroll: the
 * bottom navigation, the FEEDBACK pill, the active-workout bar, and the Kid
 * Striker launcher. Each is `position: fixed` with a bottom offset, so each
 * one hides a horizontal band of whatever is behind it.
 *
 * The page's own clearance is a single bottom padding on <main>. On
 * 10 December 2026 that padding was 96px on a phone while Kid Striker stood
 * from 88px to 188px, so the last 92px of every studio screen scrolled
 * underneath an 86-pixel-wide cartoon. On a desktop it was worse in
 * proportion: 24px of padding against a launcher reaching 124px.
 *
 * This had been written down as a finding twice and fixed neither time,
 * because "the mascot covers some text" reads like a matter of taste. It
 * isn't. It is two numbers, and one of them is smaller than the other.
 *
 * So this file does not ask whether anything LOOKS wrong. It reads the
 * padding out of the layout, reads every floating element's offset and
 * height out of the source, and fails when the tallest floater reaches
 * higher than the padding that is supposed to clear it. Raise Kid Striker,
 * make him taller, add a fifth floating thing, or trim the padding, and
 * this check goes red with the arithmetic in the message.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-floating-chrome.ts
 */
import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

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
  'components/studio/FeedbackButton.tsx',
  'components/studio/ActiveWorkoutBar.tsx',
]

console.log('THE PADDING THAT IS MEANT TO CLEAR THE FLOATING CHROME\n')

/* ── 1. What clearance does the page actually give? ───────────────────────── */
const layoutSrc = readFileSync(LAYOUT, 'utf8')
const mainLine = layoutSrc.split('\n').find((l) => l.includes('<main'))
ok(mainLine !== undefined, 'the studio layout still has one <main> to measure')

const mobilePad = px(mainLine?.match(/(?:^|\s)pb-(\[[^\]]+\]|\d+(?:\.\d+)?)/)?.[1])
const desktopPad = px(mainLine?.match(/md:pb-(\[[^\]]+\]|\d+(?:\.\d+)?)/)?.[1])
ok(mobilePad !== null, `a phone gets ${mobilePad ?? '?'}px of bottom padding`)
ok(desktopPad !== null, `a desktop gets ${desktopPad ?? '?'}px`)

/* ── 2. How high does each floating thing actually reach? ─────────────────── */
type Floater = {
  where: string
  what: string
  mobileTop: number | null
  desktopTop: number | null
  transient: boolean
}
const floaters: Floater[] = []

/* A panel the customer OPENED is meant to sit over the page — the chat
   window, the feedback form, the "are you sure" bar. Those are guarded by a
   state check a line or two above them: {chatOpen && (, {open && (,
   if (confirming) {. Persistent chrome has no such guard: the nav, the pill
   and the launcher are simply always there.

   Treating the two alike is what made the first version of this check fail
   on the open chat window reaching 620px, which is not a bug — it is a
   window. The guard is a heuristic on four known files, not a parser, so if
   it ever reads one wrongly the lines are printed below to be checked. */
const GUARD = /&&\s*\(\s*$|^\s*if\s*\(|\?\s*\($/

for (const file of CHROME) {
  const lines = readFileSync(file, 'utf8').split('\n')
  lines.forEach((line, i) => {
    if (!/\bfixed\b/.test(line)) return
    const guarded = lines.slice(Math.max(0, i - 4), i).some((l) => GUARD.test(l))
    /* bottom-0 nav included: it is the one that the 96px was sized for. */
    const mobileBottom = px(line.match(/(?:^|["'\s])bottom-(\[[^\]]+\]|\d+(?:\.\d+)?)/)?.[1])
    if (mobileBottom === null) return
    const desktopBottom = px(line.match(/md:bottom-(\[[^\]]+\]|\d+(?:\.\d+)?)/)?.[1])
    /* Height, where the element states one. Where it does not — a pill sized
       by its padding, the nav sized by its contents — we cannot know it from
       source, so it is left null and reported rather than guessed at. */
    const height = px(line.match(/(?:^|["'\s])h-(\[[^\]]+\]|\d+(?:\.\d+)?)/)?.[1])
    const label = (line.match(/className="([^"]{0,40})/)?.[1] ?? '').trim()
    floaters.push({
      where: `${file.replace(/^.*\//, '')}:${i + 1}`,
      what: label || 'fixed element',
      mobileTop: height === null ? null : mobileBottom + height,
      desktopTop: height === null || desktopBottom === null ? null : desktopBottom + height,
      transient: guarded,
    })
  })
}

ok(floaters.length >= 4, `found ${floaters.length} floating elements in the studio chrome`)

const persistent = floaters.filter((f) => !f.transient)
const measurable = persistent.filter((f) => f.mobileTop !== null)
ok(measurable.length > 0, 'and at least one that is always on screen declares its own height')
for (const f of floaters) {
  const reach =
    f.mobileTop === null
      ? 'height set by its contents'
      : `reaches ${f.mobileTop}px on a phone${f.desktopTop !== null ? `, ${f.desktopTop}px on a desktop` : ''}`
  console.log(`         ${f.where.padEnd(28)} ${f.transient ? 'opens over the page on purpose' : reach}`)
}

/* ── 3. Does the clearance clear it? ─────────────────────────────────────── */
const tallestMobile = Math.max(...measurable.map((f) => f.mobileTop as number))
const withDesktop = persistent.filter((f) => f.desktopTop !== null)
const tallestDesktop = withDesktop.length ? Math.max(...withDesktop.map((f) => f.desktopTop as number)) : 0

console.log('')
ok(
  mobilePad !== null && mobilePad >= tallestMobile,
  `the phone padding clears the tallest floater`,
  `${mobilePad}px of padding vs ${tallestMobile}px reached${mobilePad !== null && mobilePad < tallestMobile ? ` — ${tallestMobile - mobilePad}px of every studio screen scrolls underneath it` : ''}`,
)
ok(
  desktopPad !== null && desktopPad >= tallestDesktop,
  `and the desktop padding does too`,
  `${desktopPad}px vs ${tallestDesktop}px${desktopPad !== null && desktopPad < tallestDesktop ? ` — ${tallestDesktop - desktopPad}px covered` : ''}`,
)

/* ── 4. Kid Striker specifically, because he is the tallest and he is
      staying. The brief says to preserve the official character, so the
      answer is never to shrink or remove him — it is to leave him room. ── */
const striker = layoutSrc.split('\n').findIndex((l) => /kid-striker|Kid Striker/i.test(l) && /fixed/.test(l))
const strikerLine = layoutSrc.split('\n').find((l) => /fixed/.test(l) && /w-\[86px\]|h-\[100px\]/.test(l))
ok(strikerLine !== undefined, 'the Kid Striker launcher is still a fixed element in the layout', striker >= 0 ? `line ${striker + 1}` : '')
if (strikerLine) {
  const h = px(strikerLine.match(/(?:^|["'\s])h-(\[[^\]]+\]|\d+(?:\.\d+)?)/)?.[1])
  const b = px(strikerLine.match(/(?:^|["'\s])bottom-(\[[^\]]+\]|\d+(?:\.\d+)?)/)?.[1])
  ok(
    h !== null && b !== null && mobilePad !== null && mobilePad >= b + h,
    'and the page leaves room for him rather than putting words behind him',
    `he stands from ${b}px to ${(b ?? 0) + (h ?? 0)}px; the page clears ${mobilePad}px`,
  )
}

console.log(failed === 0 ? '\nAll floating-chrome checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
