/**
 * What the community features let one client see of another.
 *
 * The community leaderboard is deliberate cross-customer exposure: it shows
 * members each other's real names and how many workouts they logged. That is
 * what a leaderboard is, and it is Anthony's product decision to have one.
 *
 * What is NOT a product decision is how much of the client roster the code
 * touches to produce it. The route read EVERY row of `users` -- all eighteen
 * names -- through the admin client, which bypasses row-level security, then
 * discarded all but eight. The response was correct and the exposure was not:
 * anything that saw the function mid-flight, a log line, an error reporter, or
 * a later edit returning more of that map, saw the whole roster.
 *
 * So these checks hold one property: THE NAMES READ ARE THE NAMES SENT. They
 * do not try to decide whether a leaderboard should exist.
 *
 * Measured against production on 20 December 2026: 18 users, of whom 4 had
 * logged a workout in the current month. So the route needed four names and
 * was reading eighteen.
 *
 * WHAT THIS CANNOT CHECK. Whether clients were ever told their name appears
 * on a board other clients can see. Nothing in TIER_EXPERIENCE mentions a
 * community or a leaderboard, there is no opt-out, and consent is not a thing
 * a verifier can read. That one is flagged to Anthony, not automated.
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

const ROUTE = 'app/api/community/leaderboard/route.ts'
const src = readFileSync(ROUTE, 'utf8')
const code = codeOnly(src)

console.log('\nTHE LEADERBOARD READS ONLY THE NAMES IT SENDS\n')

/* Anti-vacuous: the route has to still be here and still be the leaderboard,
   or everything below passes by reading an empty string. */
ok(code.includes('leaders'), 'the leaderboard route still exists and returns leaders',
  'if this moved, these checks are pointing at the wrong file')
ok(/from\('users'\)/.test(code), 'and still reads the users table at all',
  'otherwise the narrowing check below proves nothing')

/* The property. A `users` read with no `.in(` filter is the whole roster. */
const usersReads = code.match(/from\('users'\)[^\n]*/g) ?? []
ok(usersReads.length > 0, 'there is a users read to check')
for (const read of usersReads) {
  ok(/\.in\(/.test(read),
    'the users read is filtered to specific ids',
    `"${read.trim().slice(0, 72)}" — an unfiltered read pulls every client's name through an RLS-bypassing client`)
}

/* Ranking must happen before the name lookup, or the filter above can only
   have been written by listing every id anyway. */
const rankedAt = code.indexOf('ranked')
const usersAt = code.indexOf("from('users')")
ok(rankedAt !== -1 && rankedAt < usersAt,
  'the ranking is computed before any name is fetched',
  'fetch names for the winners, not winners from the names')

/* The cap has to be a real bound, not decoration. */
ok(/TOP_N\s*=\s*\d+/.test(code), 'the number of leaders returned is a named constant')
const topN = Number(code.match(/TOP_N\s*=\s*(\d+)/)?.[1] ?? '0')
ok(topN > 0 && topN <= 25, `the leaderboard is capped at a sane size (${topN})`,
  'an uncapped board would return the entire active roster')
ok(new RegExp(`slice\\(0,\\s*TOP_N\\)`).test(code), 'and the cap is actually applied to the ranking')

console.log('\nTHE LEADERBOARD IS NOT PUBLIC\n')

/* It exposes names, so it must require a session. Checked by shape rather
   than by trusting the comment above it. */
ok(/auth\.getUser\(\)/.test(code), 'the route asks who is calling')
ok(/401|Unauthorized/.test(code), 'and refuses an anonymous caller',
  'this endpoint returns other clients\u2019 names; it can never be open')
const guardAt = code.search(/if\s*\(!user\)/)
ok(guardAt !== -1 && guardAt < usersAt,
  'and refuses BEFORE reading anybody\u2019s name',
  'a check that runs after the query has already read the data')

console.log(
  failed === 0
    ? '\nAll community privacy checks passed.\n'
    : `\n${failed} CHECKS FAILED\n`,
)
process.exit(failed === 0 ? 0 : 1)
