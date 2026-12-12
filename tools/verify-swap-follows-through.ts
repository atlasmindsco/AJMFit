/* WHEN A CLIENT SWAPS AN EXERCISE, EVERYTHING ABOUT IT MUST FOLLOW
 *
 * Reported by Anthony, 12 December 2026: swapping an exercise left the old
 * exercise's demonstration on screen.
 *
 * He had found one symptom of four. In the workout row, these all read from
 * the library using the ORIGINAL exercise name while the row displayed the
 * SWAPPED one:
 *
 *   - the demonstration sheet        (what he saw)
 *   - equipment, level and type
 *   - the target muscles and MuscleMap
 *   - isHold -- which decides whether the logging controls ask for SECONDS
 *     or REPS. That one is not cosmetic: swap a plank for a crunch and the
 *     app asks you to log the wrong unit.
 *
 * THE RULE IS NOT "ALWAYS USE THE SWAPPED NAME"
 *
 * Two things legitimately need the original, and breaking them would be a
 * worse bug than the one being fixed:
 *
 *   - swappedExercises is KEYED by the original name. setSwapFor must pass
 *     the original or the swap cannot be found, changed or undone.
 *   - the program stores sets and reps against the original name, so
 *     selectedExerciseData must be found by it.
 *
 * So this check defends the rule in both directions. A check that only said
 * "never pass exercise.name" would pass a codebase where swapping had
 * silently stopped working.
 *
 * It is static: it reads the source. It cannot press the button. What it
 * can do is fail the moment a new lookup in this block reaches for the
 * original name again, which is how all four of these got there.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-swap-follows-through.ts
 */
import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  /* The detail only ever explains a failure, so printing it on a passing
   * line reads as a contradiction -- this check spent a run reporting
   * "ok  the swap is keyed by the original name — no setSwapFor found". */
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${!cond && extra ? '  — ' + extra : ''}`)
}

const FILE = 'app/studio/programs/page.tsx'
const src = readFileSync(FILE, 'utf8')
const lines = src.split('\n')

/* The row block is the scope where a swapped name exists at all: it is the
 * one that computes displayName from the swap map. Find it by that, not by
 * a line number, so the check survives the file moving around. */
const starts = lines
  .map((l, i) => (/const displayName = swappedExercises\[[^\]]+\] \?\? exercise\.name/.test(l) ? i : -1))
  .filter((i) => i >= 0)

ok(starts.length > 0, 'the workout row still resolves a swapped name', `${starts.length} block(s)`)

/* The first version of this walked braces from the displayName line to find
 * the enclosing .map callback. It broke on the first self-closing `{...}`
 * in JSX -- which is about four lines in -- so it searched almost nothing
 * and passed both of the regressions it existed to catch. The brace walk is
 * gone.
 *
 * The whole file is searched instead. The three patterns below are
 * unambiguous here: there is one workout row, and a bare
 * matchedExercises.get(exercise.name) has no legitimate use in it. The
 * negative lookahead lets the FALLBACK form through --
 * `get(displayName) ?? get(exercise.name) ?? null` -- because that one is
 * correct: prefer the swap, fall back when it is not in the library. */
const all = lines.map((l, i) => `${i + 1}: ${l}`).join('\n')

// ---- direction 1: what the client SEES must follow the swap -------------

/* Each entry is the GOOD state, and the regex is the bad one. Labels say
 * what should be true, so an "ok" line reads as reassurance rather than as
 * a description of the bug -- the first version of this check printed
 * "ok  the demonstration opens on the original exercise", which is exactly
 * backwards and would have been read straight past. */
const stale: Array<[RegExp, string, string]> = [
  [
    /matchedExercises\.get\(exercise\.name\)(?!\s*\?\?)/,
    'equipment, level and muscles follow the swap',
    'the library entry is read off the original name',
  ],
  [
    /setDemoFor\(exercise\.name\)/,
    'the demonstration opens on what they are actually doing',
    'setDemoFor was given the original name',
  ],
  [
    /isHold\(matchedExercises\.get\(exercise\.name\)/,
    'seconds-or-reps follows the swap',
    'isHold is read off the original exercise, so the logging controls ask for the wrong unit',
  ],
]

for (const [re, good, bad] of stale) {
  const hit = all.split('\n').find((l) => re.test(l))
  ok(!hit, good, hit ? `${FILE}:${hit.trim().split(':')[0]} — ${bad}` : '')
}

/* dbMatch is the single lookup the row's own details hang off, so it is the
 * one that has to be swap-aware; everything else should read from it. */
const dbMatchLine = all.split('\n').find((l) => /const dbMatch\s*=/.test(l))
ok(
  dbMatchLine !== undefined && /displayName/.test(all.slice(all.indexOf(dbMatchLine ?? ''), (all.indexOf(dbMatchLine ?? '') + 240))),
  'the row looks the exercise up by the name on screen',
  dbMatchLine ? '' : 'no dbMatch found in the row block',
)

// ---- direction 2: the swap KEY must stay the original -------------------

/* These two are checked against the whole file, not the extracted block.
 * The block is walked from the `displayName` line, and `swapKey` is defined
 * the line ABOVE it -- the first version of this check looked only inside
 * the block and failed on correct code. Both names are unambiguous in this
 * file, so the wider search is the honest one. */
ok(
  /setSwapFor\(exercise\.name\)/.test(src),
  'the swap itself is still keyed by the original name',
  /setSwapFor\(displayName\)/.test(src)
    ? 'setSwapFor was given displayName — the swap map is keyed by the ORIGINAL, so a swap could no longer be found, changed or undone'
    : 'no setSwapFor(exercise.name) found at all',
)
ok(
  /const swapKey = `\$\{selectedDay\}-\$\{exercise\.name\}`/.test(src),
  'the swap key is built from the original name',
)
ok(
  /selected\?\.exercises\.find\(\(e\) => e\.name === selectedExercise\)/.test(src),
  'sets and reps are still found by the original name',
  'the program stores them against it; following the swap here would lose them',
)

console.log(`\n(static: it reads ${FILE}; it cannot press the button. The behaviour it guards was confirmed by reading the swap map and the library lookups.)`)
console.log(failed === 0 ? '\nAll swap follow-through checks passed.' : `\n${failed} CHECK${failed > 1 ? 'S' : ''} FAILED`)
process.exit(failed === 0 ? 0 : 1)
