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
/*
 * COMMENTS ARE BLANKED BEFORE ANYTHING IS SEARCHED.
 *
 * Found on 27 December by mutation: pointing lib/community-moderation.ts at
 * a different URL did not fail the check that it calls
 * /api/admin/community-moderate -- because that path is written in the
 * file's own header comment, and the check was reading the whole file. A
 * check satisfied by a sentence ABOUT the code is worse than no check,
 * because it keeps passing after the code stops being true.
 *
 * Handles // and block comments for TypeScript and -- for SQL. Whitespace
 * is kept so offsets, and therefore the order checks below, still line up.
 */
const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
    .replace(/^[ \t]*--.*$/gm, (m) => ' '.repeat(m.length))

const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))
/** The raw text, for the few checks that are about the prose itself. */
const readRaw = (p: string) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n')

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
  /* The tie rule moved into lib/leaderboard.ts on 27 December, where it is
     tested by being RUN rather than read -- see verify-leaderboard-fair.ts.
     What this file still holds is that the route uses that tested ranking
     instead of sorting the members itself. */
  ok(/rankContenders\(/.test(route), 'the board uses the tested ranking, where ties share a rank')
  ok(!/\.sort\(/.test(route), 'and does not order the members itself')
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

console.log('\nTHE TAB LEADS SOMEWHERE A MEMBER CAN ACTUALLY SPEAK\n')
{
  /* The whole point of the fifth tab. A profile starts with no name, and
     posting refuses without one, so a tab with no profile screen behind it
     opens a room nobody can speak in. */
  const profile = read('app/studio/community/profile/page.tsx')
  ok(profile.length > 2000, 'the profile screen exists', `${profile.length} chars`)
  ok(/saveMyProfile/.test(profile), 'and it saves a display name')
  /* CALLED, not merely imported. The first version of this check matched
     the import line, so replacing the call with "null" walked straight
     through it. The guard has to run AND gate the save. */
  const body = profile.slice(profile.indexOf('export default'))
  ok(
    /displayNameProblem\(name\)/.test(body),
    'refusing a reserved or too-short one before it is sent',
    'the import alone proves nothing',
  )
  ok(/!nameProblem/.test(body), '  and a bad name blocks the save button')
  ok(/if \(!userId \|\| nameProblem \|\| bioTrouble\) return/.test(body), '  and blocks the save itself')

  /* THREE switches since 27 December. This said two, and said that
     auto_share_achievements must NOT appear, because it was "a column with
     no engine behind it; a switch that does nothing is a lie with a nice
     animation". That was correct at the time and is the right rule to keep
     holding -- what changed is that the engine was built, so the switch is
     now the opposite of a lie. verify-achievement-sharing.ts is what holds
     it to its promises, the weight one above all. */
  /* Counted as RENDERED toggles, not as role="switch" literals -- there is
     one shared Toggle component, so counting the literal reported one. */
  const switches = (profile.match(/<Toggle\s/g) ?? []).length
  ok(switches === 3, 'it offers exactly three switches', `${switches} found`)
  ok(
    /autoShareAchievements/.test(profile),
    'and the achievement switch is wired to something real',
    'it was a dead column until the engine was built',
  )

  /* Invisible and on the leaderboard is a state the UI must not be able to
     produce, because the route would then read a profile it cannot show. */
  ok(/leaderboardOptIn: visible && onBoard/.test(profile), 'you cannot be on the board while invisible')
  /* Both public settings, not just the board: going invisible has to take
     the feed posting with it, or a hidden member keeps posting milestones
     under a name nobody can see. */
  ok(/setOnBoard\(false\)/.test(profile), 'and turning visibility off takes you off it')
  ok(/setAutoShare\(false\)/.test(profile), '  and stops it posting for you as well')

  ok(
    !/users['"]\s*\)/.test(profile) && !/from\('users'\)/.test(profile),
    'the profile screen never reads the real name',
  )

  const feed = read('app/studio/community/page.tsx')
  ok(!/from\('users'\)\.select\('id, name'\)/.test(feed), 'and neither does the feed any more')
  ok(/NEEDS_DISPLAY_NAME/.test(feed), 'the feed handles a member with no name')
  ok(/community\/profile/.test(feed), 'and sends them to the screen that fixes it')
  /* The GENERIC branch, not any branch. setPostError appears in the two
     known-refusal branches too, so testing the whole file let the fallback
     go back to a bare console.error unnoticed. */
  const catchAt = feed.indexOf('const m = e instanceof Error')
  const fallback = feed.slice(feed.indexOf('else {', catchAt), feed.indexOf('} finally', catchAt))
  ok(fallback.length > 20 && fallback.length < 400, 'the fallback branch was located', `${fallback.length} chars`)
  ok(
    /setPostError/.test(fallback),
    'a post that fails for any other reason still says so',
    'it used to console.error and look to the member like nothing happened',
  )
}

console.log('\nTHE FIFTH TAB\n')
{
  const nav = read('lib/nav.ts')
  ok(/label: 'Community'/.test(nav), 'Community is a tab')
  const labels = Array.from(nav.matchAll(/label: '([^']+)'/g)).map((m) => m[1]).slice(0, 5)
  ok(labels[4] === 'Community', 'and it is last, so the first four did not move', labels.join(' · '))
  ok(
    /'\/studio\/community', '\/studio\/community\/profile'/.test(nav),
    'it owns its profile screen too, so the tab stays lit there',
  )
  ok(/grid-cols-5/.test(read('app/studio/layout.tsx')), 'and the bar has five columns')
}

console.log('\nAN ACTION WITHOUT A RECORD IS THE FAILURE TO PREVENT\n')
{
  const route = read('app/api/admin/community-moderate/route.ts')

  /* The log is written BEFORE the content changes. A member whose post was
     hidden with no record of who hid it has no way to ask about it, and that
     is the one outcome a moderation system must not produce. Checked by
     POSITION, because both writes being present proves nothing about which
     ran first. */
  const logAt = route.indexOf("from('community_moderation_log').insert")
  const hideAt = route.indexOf("if (action === 'hide')")
  ok(logAt !== -1 && hideAt !== -1, 'both writes were located')
  ok(logAt < hideAt, 'the log is written before anything is hidden', 'order is the whole protection here')
  ok(
    /if \(logError\) \{[\s\S]{0,200}return NextResponse/.test(route),
    'and a failed log stops the action',
    'a hidden post with no record is worse than a post still up',
  )

  /* One list, shared with the database. Two lists agree until they do not. */
  ok(/MODERATION_ACTIONS\.includes\(action\)/.test(route), 'the action is checked against the shared list')
  const mig = read('supabase/migrations/20261227_community_foundation.sql')
  const inSql = (mig.match(/check \(action in \(([^)]*)\)\)/) ?? [])[1] ?? ''
  const inTs = (read('lib/community-identity.ts').match(/MODERATION_ACTIONS = \[([\s\S]*?)\] as const/) ?? [])[1] ?? ''
  const names = (s: string) => Array.from(s.matchAll(/'(\w+)'/g)).map((m) => m[1]).sort().join(',')
  ok(inSql.length > 0 && inTs.length > 0, 'both action lists were located')
  ok(names(inSql) === names(inTs), 'and the code and the database allow the same actions', `${names(inSql)} vs ${names(inTs)}`)

  /* Nothing here hard-deletes. The queue is the record of what was decided,
     and a deletion that erases the evidence is not a record. */
  ok(!/\.delete\(\)/.test(route), 'nothing is deleted outright, only marked')

  /* Restricting reaches a person, not a post. It must not touch anything
     they pay for. */
  /* The BRANCH, not the first mention. Anchoring on "action === 'restrict'"
     found the argument-validation line above it and sliced four characters
     of nothing, which failed honestly rather than passing on an empty
     string -- but an empty slice is one edit away from passing everything,
     so the size is bounded too. */
  const rStart = route.indexOf("} else if (action === 'restrict') {")
  const rEnd = route.indexOf("} else if (action === 'unrestrict') {")
  const restrictBlock = route.slice(rStart, rEnd)
  ok(rStart !== -1 && rEnd > rStart, 'the restrict branch was located')
  ok(restrictBlock.length > 120 && restrictBlock.length < 600, 'and it is the branch, not half the file', `${restrictBlock.length} chars`)
  ok(/community_profiles/.test(restrictBlock), 'restricting writes to the community profile')
  ok(
    !/workouts|daily_logs|food|messages|subscription/i.test(restrictBlock),
    'and touches nothing in training, food or their coach thread',
  )
}

console.log('\nTHE MEMBER CAN REPORT AND BLOCK, AND NOT THE COACH\n')
{
  const sheet = read('components/studio/ReportSheet.tsx')
  /* CALLED, not imported. Replacing the blockMember call with a no-op left
     the import sitting there and walked through the first version of this. */
  ok(/await reportContent\(/.test(sheet), 'the sheet reports')
  ok(/await blockMember\(viewerId, authorId\)/.test(sheet), 'and it blocks')
  ok(
    /!authorIsTrainer && \(/.test(sheet),
    'blocking is not offered on the coach',
    'it would silently remove the announcements a plan depends on',
  )
  ok(/not told/.test(sheet), 'and the member is told nobody is notified')

  const feed = read('app/studio/community/page.tsx')
  ok((feed.match(/setReporting\(\{/g) ?? []).length === 2, 'reachable from posts AND comments')
  ok(
    (feed.match(/p\.user_id !== userId|c\.user_id !== userId/g) ?? []).length === 2,
    'and not offered on your own',
  )
}

console.log('\nTHE QUEUE SHOWS WHAT WAS WRITTEN, NOT WHO WROTE IT IN REAL LIFE\n')
{
  const q = read('lib/community-moderation.ts')
  ok(!/from\('users'\)/.test(q), 'the queue never reads the users table')
  ok(/displayNameFor/.test(q), 'every name on it is a display name')
  ok(/alsoReported/.test(q), 'and it says when several people reported the same thing')
  ok(
    /\/api\/admin\/community-moderate/.test(q),
    'writes go through the guarded route',
    'reads use RLS; writes must not',
  )

  const page = read('app/luffy/community/page.tsx')
  ok(/role="dialog"/.test(page), 'restricting somebody asks first')
  ok(/not affected/.test(page), 'and spells out what it does not touch')
}

console.log('\nTHE APP KEEPS THE PROMISE IT MAKES ABOUT BLOCKING\n')
{
  /* The block sheet says "you can undo this from your profile". For a day
     that was false: unblockMember existed and nothing called it. A promise
     the interface does not keep is worse than not offering the undo at all,
     because somebody blocks a training partner after an argument expecting
     to take it back. */
  const sheet = readRaw('components/studio/ReportSheet.tsx')
  const profile = read('app/studio/community/profile/page.tsx')
  const promises = /undo this from your profile/.test(sheet)
  ok(promises, 'the block sheet still promises an undo', 'if this wording changed, change the check with it')
  ok(
    !promises || /await unblockMember\(/.test(profile),
    'and the profile screen actually unblocks',
    'the function existed and nothing called it',
  )
  ok(/fetchBlockedMembers\(/.test(profile), 'the profile lists who you blocked')
  ok(/blocked\.length > 0 &&/.test(profile), 'and shows nothing when you have blocked nobody')
}

console.log('\nTHREE WAYS TO SAY WELL DONE, AND NO WAY TO SAY ANYTHING ELSE\n')
{
  const store = read('lib/community.ts')
  const kinds = Array.from(
    ((store.match(/REACTION_KINDS = \[([\s\S]*?)\] as const/) ?? [])[1] ?? '').matchAll(/kind: '(\w+)'/g),
  ).map((m) => m[1])
  ok(kinds.length === 3, 'there are three', kinds.join(', '))
  ok(
    !kinds.some((k) => /down|dislike|boo|angry|sad|disagree/.test(k)),
    'and none of them is disapproval',
    'a beginner who gets thumbs-downed posts once',
  )

  /* One list, shared with the database, same rule as the moderation
     actions. */
  const mig = read('supabase/migrations/20261227_post_reactions.sql')
  const inSql = Array.from(
    ((mig.match(/check \(kind in \(([^)]*)\)\)/) ?? [])[1] ?? '').matchAll(/'(\w+)'/g),
  ).map((m) => m[1])
  ok(inSql.length === 3, 'the database allows three too', inSql.join(', '))
  ok(
    inSql.slice().sort().join(',') === kinds.slice().sort().join(','),
    'and they are the same three',
    `${inSql.join(',')} vs ${kinds.join(',')}`,
  )

  /* One per person per post, in the KEY. An interface rule can be bypassed
     by a double tap; a primary key cannot. */
  ok(
    /primary key \(post_id, user_id\)/.test(mig),
    'one reaction per person per post is a key, not a convention',
  )
  /* The POST_ID line specifically. "on delete cascade" appears twice in
     this table -- post_id and user_id -- so testing the file passed with
     the post's cascade removed and only the user's left. */
  ok(
    /post_id uuid not null references public\.posts\(id\) on delete cascade/.test(mig),
    'and a deleted post takes its reactions with it',
  )

  /* Counted from rows. A counter column is a second thing that can be wrong
     and it goes wrong quietly. */
  ok(!/reaction_count/.test(read('lib/community.ts')), 'counts are not denormalised')

  /* Tapping the one you already picked takes it off. */
  ok(
    /if \(current === kind\) \{[\s\S]{0,200}\.delete\(\)/.test(store),
    'tapping the same one again removes it',
  )

  const feed = read('app/studio/community/page.tsx')
  ok(/await react\(/.test(feed), 'the feed calls it')
  ok(/n > 0 \? n : r\.label/.test(feed), 'and a post nobody reacted to shows no zeroes')
  /* The viewer has to reach fetchPosts or nothing is ever shown as yours. */
  /* Counted the other way round. ">= 4 calls that pass the viewer" has
     slack in it: there are five, so dropping one still passed. What matters
     is that NO reload forgets the viewer, and exactly one call legitimately
     cannot pass it -- the first load, which runs before we know who is
     signed in. */
  const bareReloads = (feed.match(/loadPosts\(\)/g) ?? []).length
  ok(
    bareReloads === 1,
    'only the very first load runs without knowing who is looking',
    `${bareReloads} reloads pass no viewer; the rest would clear your own reaction`,
  )
  /* Five: after posting, after commenting, after pinning, after blocking,
     and after reacting. Pinned exactly, so a sixth reload has to come here
     and say why it is allowed to forget the viewer. */
  const withViewer = (feed.match(/loadPosts\(userId\)/g) ?? []).length
  ok(withViewer === 5, 'and all five later reloads say who it is', `${withViewer}`)
  ok(/viewerId: viewer/.test(feed), 'and the store is told')
}

console.log(`\n${failed === 0 ? `All ${passed} checks passed.` : `${failed} CHECKS FAILED`}\n`)
process.exit(failed === 0 ? 0 : 1)
