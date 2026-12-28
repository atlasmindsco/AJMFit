/**
 * The LAYOUT of the weight box and the rep box: they must not be mistakable
 * for each other on screen.
 *
 * Companion to verify-set-entry.ts, which holds the set-entry LOGIC (what
 * shows, what logs, what blocks). This file holds only what the columns look
 * like. They are separate files because they fail for entirely different
 * reasons.
 *
 * Two typos reached production by a number going into the wrong box: a bench
 * press logged at 1006 lb (the rep count appended to the weight) and another
 * at 125 reps (the weight typed into the rep box). Both are now refused as
 * records by verify-pr-plausibility's rule -- but refusing a mistake is not
 * the same as not inviting it, and these checks are about the inviting.
 *
 * The column labels already existed when both typos happened, so "there is a
 * label" was never the property worth holding. What was wrong was that the
 * labels were left-aligned over centred numbers in the dimmest ink, so a label
 * did not visibly sit on the box it named.
 *
 * So two properties are held here:
 *
 *   1. THE HEADER LINES UP WITH THE ROW. The header grid and the set-row grid
 *      are separate template strings in separate places. If one is edited and
 *      the other is not, every label silently shifts off its column and the
 *      screen goes back to being ambiguous while still looking labelled. This
 *      is the check that matters most, because the breakage is invisible in a
 *      diff and obvious only on a phone.
 *
 *   2. THE TWO BOXES HAVE DIFFERENT SHAPES. The weight column is wider than
 *      the rep column, which matches the data -- three or four digits against
 *      one or two -- and gives a cue that survives scrolling the header away
 *      and the placeholder vanishing as soon as you type. Words do not survive
 *      either of those.
 *
 * WHAT THIS CANNOT CHECK. Whether it reads clearly to somebody holding a phone
 * with chalk on their hands. The variants were compared on a 375px screen
 * before shipping; that judgement is not automatable.
 */

import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}

/** Strip comments: the page's own comment describes this bug in prose. */
const codeOnly = (s: string) =>
  s
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

const src = codeOnly(readFileSync('app/studio/programs/page.tsx', 'utf8'))

console.log('\nThe weight box and the rep box\n')

/* Every grid template used by the set-entry table. */
const grids = Array.from(src.matchAll(/grid-cols-\[32px_([^\]]+)\]/g)).map((m) => m[1])
/* EXACTLY six, not "at least four". A floor lets a grid be deleted and the
   check still pass -- and two of these six are the explosive rows, which
   have no weight box and no warm-up column, so the count is the only thing
   holding the set apart. */
ok(grids.length === 6, 'the set-entry grids are present to check', `found ${grids.length}`)

/* Since the warm-up column arrived these are FOUR parts, not three:
   weight, reps, warm-up (44px), done (44px). The old filter matched three
   parts ending 44px, which after the change silently matched the BODYWEIGHT
   template instead and read "weight 1fr, reps 44px" off it -- a check that
   went on running against the wrong row. */
const withWeight = grids.filter((g) => g.split('_').length === 4 && g.endsWith('_44px_44px'))
ok(
  withWeight.length === 2,
  'the weight+reps grid appears exactly twice (one header, one row)',
  `found ${withWeight.length}: ${withWeight.join(' | ')}`,
)
ok(
  withWeight.length === 2 && withWeight[0] === withWeight[1],
  'the header grid and the row grid are the same template',
  withWeight.join(' vs '),
)

/* THE WARM-UP COLUMN IS A TAP TARGET. 36px was the first draft and it is
   the touch-target bug this app already fixed once: a control you hit with
   a wet thumb between sets cannot be narrower than 44px. Measured at 320px
   in a browser before shipping -- 32 / 62.9 / 57.2 / 44 / 44, no overflow. */
const bodyOnly = grids.filter((g) => g.split('_').length === 3 && g.endsWith('_44px_44px'))
ok(bodyOnly.length === 2, 'the bodyweight grid appears exactly twice', `found ${bodyOnly.length}`)
for (const g of withWeight.concat(bodyOnly)) {
  const parts = g.split('_')
  ok(parts[parts.length - 2] === '44px', 'the warm-up column is a full tap target wide', g)
}

/* The two boxes must not be the same width. */
const cols = withWeight[0] ? withWeight[0].split('_') : []
const weightFr = parseFloat(cols[0] ?? '0')
const repsFr = parseFloat(cols[1] ?? '0')
ok(
  Number.isFinite(weightFr) && Number.isFinite(repsFr) && weightFr > repsFr,
  'the weight column is wider than the rep column',
  `weight ${cols[0]}, reps ${cols[1]}`,
)
ok(
  weightFr / (repsFr || 1) <= 2,
  'the weight column is not absurdly wider',
  `ratio ${(weightFr / (repsFr || 1)).toFixed(2)}`,
)

/* The labels sit over their boxes. */
/* The weight header is conditional now -- "Added (lbs)" on a movement the
   body loads, where the box takes a belt and not a bar. Matching the literal
   string pinned a label that had a reason to change; what this check is
   actually for is that BOTH headers exist and sit over their columns. */
const headerBlock = src.match(
  /\{needsWeight && \(\s*<span[^>]*>\{bodyLoaded \? 'Added \(lbs\)' : 'Weight \(lbs\)'\}<\/span>\s*\)\}\s*<span[^>]*>\{hold \?/,
)
ok(Boolean(headerBlock), 'the weight and reps headers are present to check')
const headerText = headerBlock ? headerBlock[0] : ''
ok(
  (headerText.match(/text-center/g) ?? []).length === 2,
  'both the weight and reps headers are centred over their columns',
)
ok(
  !/text-ink-4[^>]*>\{bodyLoaded \?/.test(headerText),
  'the headers are not in the dimmest ink',
)

/* The inputs stay centred, so a centred label sits over a centred number. */
ok(
  (src.match(/aria-label=\{bodyLoaded \? `Set \$\{si \+ 1\} added weight in pounds, optional` : `Set \$\{si \+ 1\} weight in pounds`\}/g) ?? []).length === 1,
  'the weight input is still labelled for screen readers',
)
/*
 * The previous weight is still offered -- EXCEPT on a movement the body
 * loads, where it is exactly the thing that must not be offered.
 *
 * 321 sets across 4 clients carry a bodyweight in the load field because the
 * box demanded a number and then proposed last session's. Suppressing the
 * engine's suggestion without suppressing this one would have left the loop
 * running through the placeholder.
 */
ok(
  /placeholder=\{boxPlaceholder\(weightEntry, bodyLoaded \? null : prevWeight, bodyLoaded \? 'body' : 'lbs'\)\}/.test(src),
  'the weight box offers the previous weight, but never on a bodyweight movement',
)

console.log(failed === 0 ? `\nAll 10 checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
