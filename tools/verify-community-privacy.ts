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
/*
 * THE READ IS GONE, WHICH IS STRONGER THAN NARROWING IT.
 *
 * These checks used to require a `users` read to exist so that the
 * narrowing could be proven -- correct while the route still fetched real
 * names for the top eight. It no longer reads that table at all: the board
 * is opt-in and shows the DISPLAY name from community_profiles, so there is
 * no real name in the response to narrow.
 *
 * The anti-vacuous pair is kept, pointed at the thing that IS read now, so
 * this cannot pass by reading an empty file.
 */
ok(!/from\('users'\)/.test(code), 'the route does not read the users table at all',
  'that table holds the real name on the coaching record')

const profileReads = code.match(/from\('community_profiles'\)[\s\S]{0,240}/g) ?? []
ok(profileReads.length > 0, 'there is a display-name read to check',
  'if this moved, everything below proves nothing')
for (const read of profileReads) {
  ok(/leaderboard_opt_in', true/.test(read),
    'the display-name read is filtered to members who opted in',
    `"${read.trim().slice(0, 72)}" — an unfiltered read puts people on a public board who never agreed`)
}

/* The opt-in list must be read BEFORE the workouts, so the counting is
   scoped to people who chose to be ranked rather than filtered afterwards. */
const optAt = code.indexOf("from('community_profiles')")
const workoutsAt = code.indexOf("from('workouts')")
ok(optAt !== -1 && workoutsAt !== -1 && optAt < workoutsAt,
  'the opt-in list is read before anybody is counted',
  'count the people who agreed, not everybody and then drop some')
/* The id list is built once from the opt-in names and reused, so this
   matches the variable rather than the expression it came from. Both the
   assignment read and the workout read must be scoped by it: an unscoped
   read would pull rows for members who are not on the board. */
ok(/const ids = Array\.from\(names\.keys\(\)\)/.test(code),
  'the id list comes from the opt-in names')
ok((code.match(/\.in\('user_id', ids\)/g) ?? []).length === 2,
  'and every read of member data is scoped to them',
  String((code.match(/\.in\('user_id', ids\)/g) ?? []).length))

const usersAt = code.indexOf("from('community_profiles')")

/* The cap has to be a real bound, not decoration. */
ok(/TOP_N\s*=\s*\d+/.test(code), 'the number of leaders returned is a named constant')
const topN = Number(code.match(/TOP_N\s*=\s*(\d+)/)?.[1] ?? '0')
ok(topN > 0 && topN <= 25, `the leaderboard is capped at a sane size (${topN})`,
  'an uncapped board would return the entire active roster')
/* The slice moved into rankContenders with the rest of the ordering, so
   the cap is applied by passing TOP_N to it. verify-leaderboard-fair.ts
   checks that the function honours it. */
ok(/rankContenders\(contenders, TOP_N\)/.test(code), 'and the cap is actually applied to the ranking')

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
