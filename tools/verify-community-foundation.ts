/**
 * Community Phase 1: identity, privacy and moderation.
 *
 * THE AUDIT THIS CAME FROM. posts, post_comments and community_events
 * already existed with sane RLS and ZERO rows -- not because members ignored
 * them, but because /studio/community is linked from nowhere. The only
 * reference outside the page is the AI assistant's route registry.
 *
 * Three things had to be true before it could be reached, and this file
 * holds each of them:
 *
 *   1. A member cannot post as Anthony. author_name was a free-text column
 *      the browser filled in; nothing reads it now, and the founder badge
 *      comes from a column the DATABASE stamps.
 *   2. Nobody is ranked publicly without agreeing. leaderboard_opt_in
 *      defaults to false and the route reads display names, never users.name.
 *   3. There is somewhere to report something, and a block that works
 *      everywhere rather than only on the feed.
 */
import { readFileSync } from 'node:fs'
import {
  displayNameFor,
  displayNameProblem,
  bioProblem,
  badgeFor,
  canWriteToCommunity,
  visibleTo,
  DISPLAY_NAME_MAX,
  BIO_MAX,
} from '../lib/community-identity.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) passed++
  else failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}
const read = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')

console.log('\nTHE COMMUNITY NEVER SHOWS A REAL NAME\n')
{
  ok(displayNameFor({ displayName: 'Big Mike' }) === 'Big Mike', 'a chosen name is used')
  ok(displayNameFor({ displayName: null }) === 'Member', 'no name means "Member"')
  ok(displayNameFor({ displayName: '   ' }) === 'Member', 'and so does whitespace')
  ok(displayNameFor(null) === 'Member', 'and so does no profile at all')

  const store = read('lib/community.ts')
  ok(
    !/users['"]\s*\)[\s\S]{0,200}name/.test(store) && !/from\('users'\)/.test(store),
    'the store never reads the users table',
    'users.name is the real name on the coaching record',
  )
  ok(/community_profiles/.test(store), 'it reads community_profiles instead')
  ok(
    !/author_name/.test(store.replace(/\/\*[\s\S]*?\*\//g, '')),
    'and author_name is gone from the code',
    'a name nobody reads cannot impersonate anybody',
  )
}

console.log('\nNOBODY GETS TO BE THE COACH\n')
{
  for (const name of ['Anthony', 'anthony martin', 'A N T H O N Y', 'AJM Fit', 'coach', 'Coach Anthony', 'ADMIN', 'founder', 'Moderator', 'a.j.m.f.i.t']) {
    ok(displayNameProblem(name) !== null, `"${name}" is refused`, String(displayNameProblem(name)))
  }
  ok(displayNameProblem('Big Mike') === null, 'but an ordinary name is fine')
  ok(displayNameProblem('Anthea') === null, 'and a real name that merely starts the same is fine', String(displayNameProblem('Anthea')))
  ok(displayNameProblem('a') !== null, 'one character is refused')
  ok(displayNameProblem('a'.repeat(DISPLAY_NAME_MAX + 1)) !== null, 'and too long is refused')
  ok(displayNameProblem('a'.repeat(DISPLAY_NAME_MAX)) === null, 'exactly at the limit is fine')
  ok(bioProblem('a'.repeat(BIO_MAX + 1)) !== null, 'an over-long bio is refused')
  ok(bioProblem('a'.repeat(BIO_MAX)) === null, 'one at the limit is fine')
}

console.log('\nTHE FOUNDER BADGE COMES FROM THE DATABASE\n')
{
  ok(badgeFor(true) === 'founder', 'a trainer gets the badge')
  ok(badgeFor(false) === null, 'a member does not')

  const mig = read('supabase/migrations/20261227_community_foundation.sql')
  ok(/author_is_trainer boolean not null default is_trainer\(\)/.test(mig), 'the column defaults to is_trainer()')
  ok(
    (mig.match(/author_is_trainer = is_trainer\(\)/g) ?? []).length === 2,
    'and both insert policies re-check it',
    'the default alone is overridable by a client that sends the column',
  )

  /* The INSERT PAYLOADS, not the file. The first draft of this check
     searched the whole file and tripped on the `author_is_trainer: boolean`
     in the Post interface -- a type, not a send. A guard that fires on a type
     declaration teaches you to ignore it. */
  const store = read('lib/community.ts')
  const inserts = Array.from(store.matchAll(/\.insert\(\{([\s\S]*?)\}\)/g)).map((m) => m[1])
  ok(inserts.length >= 4, 'found the insert payloads to inspect', `${inserts.length} found`)
  ok(
    !inserts.some((p) => /author_is_trainer/.test(p)),
    'the client never sends the badge',
    'the database stamps it and the policy re-checks it',
  )
  ok(
    !inserts.some((p) => /author_name/.test(p)),
    'nor a name',
  )
}

console.log('\nNOBODY IS PUT ON A PUBLIC BOARD WITHOUT AGREEING\n')
{
  const mig = read('supabase/migrations/20261227_community_foundation.sql')
  for (const col of ['visible', 'leaderboard_opt_in', 'auto_share_achievements']) {
    ok(
      new RegExp(`${col} boolean not null default false`).test(mig),
      `${col} defaults to false`,
      'the quiet answer is the default',
    )
  }

  const route = read('app/api/community/leaderboard/route.ts')
  ok(/\.eq\('leaderboard_opt_in', true\)/.test(route), 'the board reads only members who opted in')
  ok(/\.eq\('visible', true\)/.test(route), 'and only visible profiles')
  ok(
    !/from\('users'\)/.test(route),
    'and never reads the users table',
    'it used to rank 18 clients by real name with no way to decline',
  )
  ok(/display_name/.test(route), 'the name shown is the display name')
  ok(/eligible\.length === 0/.test(route), 'an empty opt-in list short-circuits')
  ok(/ended_at/.test(route) && /workout_sets!inner/.test(route), 'and an empty session still does not count')
  ok(/rank: lastRank/.test(route), 'ties share a rank')
}

console.log('\nA BLOCK WORKS EVERYWHERE, NOT JUST ON THE FEED\n')
{
  const items = [
    { id: 'a', user_id: 'u1', author_is_trainer: false },
    { id: 'b', user_id: 'u2', author_is_trainer: false },
    { id: 'c', user_id: 'coach', author_is_trainer: true },
  ]
  const out = visibleTo(items, new Set(['u2']))
  ok(out.length === 2 && !out.some((i) => i.id === 'b'), 'a blocked member disappears', out.map((i) => i.id).join(','))
  ok(out.some((i) => i.id === 'c'), 'the coach does not', 'blocking him would hide the announcements a plan depends on')
  ok(visibleTo(items, new Set(['coach'])).length === 3, 'even when he is the one blocked')
  ok(visibleTo(items, new Set()).length === 3, 'and nothing is filtered when nothing is blocked')

  const store = read('lib/community.ts')
  ok(
    (store.match(/visibleTo\(/g) ?? []).length === 2,
    'the filter is applied to posts AND comments',
    'a block that works on the feed and not in the comments is not a block',
  )
}

console.log('\nA RESTRICTED MEMBER LOSES THE COMMUNITY, NOT THEIR TRAINING\n')
{
  ok(canWriteToCommunity({ restrictedAt: null }) === true, 'an ordinary member can write')
  ok(canWriteToCommunity({ restrictedAt: '2026-12-27T00:00:00Z' }) === false, 'a restricted one cannot')
  ok(canWriteToCommunity(null) === true, 'and no profile is not a restriction')

  const store = read('lib/community.ts')
  ok((store.match(/RESTRICTED/g) ?? []).length === 2, 'both write paths check it')
  ok(
    !/restricted/i.test(read('lib/workout.ts')) && !/restricted/i.test(read('lib/nutrition-goals.ts')),
    'and nothing in training or nutrition reads it',
    'a moderation decision about a comment must not reach what they pay for',
  )
}

console.log('\nTHE FEED IS PAGED AND THE REPORT QUEUE CANNOT BE FLOODED\n')
{
  const store = read('lib/community.ts')
  ok(/FEED_PAGE_SIZE/.test(store) && /\.limit\(limit\)/.test(store), 'the feed asks for a page')
  ok(/opts\.before/.test(store), 'and can ask for the next one')

  const mig = read('supabase/migrations/20261227_community_foundation.sql')
  ok(/create index if not exists posts_feed/.test(mig), 'with an index that matches the order')
  ok(
    /community_reports_one_per_post[\s\S]{0,120}unique|unique index if not exists community_reports_one_per_post/.test(mig),
    'one report per person per post',
    'a report button that can be pressed twenty times is a flood, not a signal',
  )
  ok(/unique index if not exists community_reports_one_per_comment/.test(mig), 'and per comment')
  ok(/check \(status in \('open', 'actioned', 'dismissed'\)\)/.test(mig), 'a report has a closed set of states')
  ok(/community_blocks_not_self/.test(mig), 'and nobody blocks themselves')
}

console.log('\nMODERATION IS RECORDED, AND A BLOCK LIST IS NOBODY ELSE\u2019S BUSINESS\n')
{
  const mig = read('supabase/migrations/20261227_community_foundation.sql')
  ok(/create table if not exists public\.community_moderation_log/.test(mig), 'there is a moderation log')
  ok(/community_moderation_log_write[\s\S]{0,200}is_trainer\(\) and current_user_id\(\) = moderator_id/.test(mig), 'and it records who did it')

  const blocks = mig.slice(mig.indexOf('community_blocks_own'), mig.indexOf('community_moderation_log'))
  ok(/current_user_id\(\) = blocker_id/.test(blocks), 'only the blocker reads their own list')
  ok(
    !/is_trainer\(\)/.test(blocks),
    'not even a trainer',
    'knowing you have been blocked is itself a way to harass somebody',
  )
}

console.log(`\n${failed === 0 ? `All ${passed} checks passed.` : `${failed} CHECKS FAILED`}\n`)
process.exit(failed === 0 ? 0 : 1)
