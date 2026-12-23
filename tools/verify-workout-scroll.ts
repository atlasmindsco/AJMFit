/**
 * Switching exercise mid-workout must put the exercise on screen.
 *
 * REPORTED FROM THE GYM, 21 December 2026. Tapping the "Exercise 1 of 5"
 * progress bar, or Next, threw the page back to the very top, so the exercise
 * just switched to was off-screen and had to be scrolled back down to. Every
 * single tap, in the middle of a session.
 *
 * The cause was one line at the end of `goToExercise`:
 *
 *     window.scrollTo({ top: 0, behavior: 'smooth' })
 *
 * The intent was reasonable -- after switching you should be looking at the
 * new exercise -- but the top of the PAGE is the program header. The one
 * thing you wanted to see was the one thing scrolled out of view.
 *
 * These checks hold the property: AFTER SWITCHING, THE TARGET EXERCISE IS
 * WHAT YOU ARE LOOKING AT. They are deliberately narrow. They do not check
 * that scrolling feels nice; they check that the two specific ways of getting
 * it wrong cannot come back silently.
 *
 * The two ways:
 *
 *   1. Scrolling to the top of the page. That is the original bug.
 *   2. Scrolling inside a requestAnimationFrame. The first fix did this, to
 *      let the newly expanded card settle before measuring. Measured in a
 *      local harness: the click landed, the counter advanced to "Exercise 4
 *      of 5", and the page did not move at all, because rAF is throttled
 *      whenever the page is not actively compositing. A scroll that silently
 *      does nothing is a poor trade for one that goes to the wrong place. The
 *      scroll belongs in an effect, which runs after React has committed the
 *      DOM and does not depend on frame callbacks firing.
 *
 * NOTE ON COMMENT STRIPPING. The page's own comment quotes the old
 * `window.scrollTo({ top: 0 })` line to explain the history, and so does this
 * file. Without codeOnly these checks match that prose and fail on a correct
 * codebase.
 *
 * WHAT THIS CANNOT CHECK. Whether it looks right on Anthony's phone. The
 * offset is carried by a Tailwind scroll-mt class sized to the studio nav;
 * if the nav's height changes, these checks still pass and the card sits in
 * the wrong place. That one needs eyes.
 */

import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}

/** Strip comments, so a check never matches its own prose. */
const codeOnly = (s: string) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

const FILE = 'app/studio/programs/page.tsx'
const src = codeOnly(readFileSync(FILE, 'utf8'))

console.log('\nSwitching exercise mid-workout\n')

/* Anti-vacuous: everything below is about this function. If it is renamed or
   removed, the checks must fail loudly rather than pass over nothing. */
const hasFn = /const goToExercise = \(/.test(src)
ok(hasFn, 'goToExercise exists to be checked')

/* Isolate the function body, so a legitimate scroll-to-top elsewhere (the
   end-of-workout modal returns to the week view, where top IS correct) does
   not trip this. */
const start = src.indexOf('const goToExercise = (')
const body = hasFn ? src.slice(start, start + 900) : ''

ok(
  hasFn && !/scrollTo\(\s*\{\s*top:\s*0/.test(body),
  'goToExercise does not jump to the top of the page',
  'the reported bug: window.scrollTo({ top: 0 }) is back',
)

ok(
  hasFn && !/requestAnimationFrame/.test(body),
  'goToExercise does not scroll inside requestAnimationFrame',
  'rAF is throttled when not compositing, so the scroll silently never runs',
)

ok(
  hasFn && /setPendingScrollTo\(/.test(body),
  'goToExercise hands the target to an effect',
)

/* The effect that does the scrolling. */
ok(
  /useEffect\(\(\) => \{[\s\S]{0,400}?pendingScrollTo[\s\S]{0,400}?scrollIntoView/.test(src),
  'the scroll runs in an effect, after React has committed the DOM',
)

ok(
  /scrollIntoView\(\{\s*behavior:\s*'smooth',\s*block:\s*'start'\s*\}\)/.test(src),
  'it scrolls the card to the start of the view',
)

/* It must scroll to SOMETHING REAL, and that something must be marked. */
ok(
  /data-exercise-card=\{exercise\.name\}/.test(src),
  'each exercise card is marked so it can be scrolled to',
)

ok(
  /\[data-exercise-card="\$\{CSS\.escape\(/.test(src),
  'the card is looked up with CSS.escape, so a name with punctuation still matches',
)

/* The nav offset. Without it the card lands underneath the sticky nav. */
const cardClass = src.match(/data-exercise-card=\{exercise\.name\}\s*\n\s*className=\{`([^`]*)`/)
ok(
  Boolean(cardClass && /scroll-mt-\d/.test(cardClass[1])),
  'the card keeps clear of the sticky studio nav (scroll-mt)',
  cardClass ? `classes: ${cardClass[1].slice(0, 60)}` : 'card className not found',
)

/* If the card is missing we must scroll nowhere, never fall back to the top:
   that fallback would quietly restore the original bug. */
ok(
  /if \(!card\) return/.test(src),
  'a missing card scrolls nowhere, rather than falling back to the top',
)

/* The counter that Anthony tapped still exists and is still wired to it. */
ok(
  /Exercise \{focusIndex \+ 1\} of \{selected\.exercises\.length\}/.test(src),
  'the "Exercise N of M" counter is still there',
)
ok(
  /onClick=\{\(\) => goToExercise\(i\)\}/.test(src),
  'the progress bar segments still switch exercise',
)

console.log(
  failed === 0 ? `\nAll 12 checks passed.\n` : `\n${failed} CHECKS FAILED\n`,
)
process.exit(failed === 0 ? 0 : 1)
