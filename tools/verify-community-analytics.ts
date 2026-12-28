/**
 * A zero that explains itself, and a rate that refuses to lie.
 *
 * WHY THIS EXISTS. On 28 December every one of the eleven community tables
 * was empty, and community_profiles had ZERO ROWS -- not zero visible,
 * zero rows. Nobody had a display name, createPost refuses without one, so
 * no post was ever possible and the leaderboard could not have shown
 * anybody however hard they trained. A dashboard reporting "0 posts"
 * against that invites the conclusion that members were asked and said no.
 * They were never asked. The brief says to "distinguish verified evidence
 * from product assumptions", and this is that distinction in code.
 *
 * THE TWO RULES THAT LOOK FINE IN A DIFF WHEN WRONG:
 *
 *   1. 0 OUT OF 0 IS NOT 0%. An empty denominator is not a measurement.
 *      rateOf returns null and the screen prints a dash, because "nobody
 *      commented on any of the zero posts" and "nobody commented on a
 *      hundred posts" are opposite findings.
 *
 *   2. THE BLOCKERS ARE ORDERED, AND THE ORDER IS THE ADVICE. Clearing the
 *      first is what makes the second possible. A list sorted any other
 *      way sends Anthony to fix something that cannot yet matter.
 *
 * NOT MEASURED, DELIBERATELY. "Do not optimize exclusively for time spent
 * in the app or notification engagement." No session length, no screen
 * time, no scroll depth, no notification open rate anywhere in here.
 *
 * COUNTS, NEVER CONTENT. "Do not create unnecessary administrative access
 * to private member conversations." The route reads counts and ids only.
 */
import { readFileSync } from 'node:fs'
import {
  rateOf,
  blockersOf,
  blockedBy,
  outcomesOf,
  headlineOf,
  type Snapshot,
} from '../lib/community-analytics.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) passed++
  else failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}
const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
    .replace(/^[ \t]*--.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

const EMPTY: Snapshot = {
  members: 18, profiles: 0, named: 0, visible: 0, leaderboardOptIn: 0, sharingAchievements: 0,
  restricted: 0, posts: 0, postsByCoach: 0, comments: 0, reactions: 0, challenges: 0,
  challengesPublished: 0, challengeJoins: 0, achievementsAnnounced: 0, openReports: 0,
  trained7: 3, trained28: 4, trainedEver: 8, sessions7: 8, sessions28: 42,
}
const s = (over: Partial<Snapshot>): Snapshot => ({ ...EMPTY, ...over })

console.log('\n0 out of 0 is not 0%\n')
{
  ok(rateOf(0, 0) === null, 'an empty denominator is null, not zero')
  ok(rateOf(5, 0) === null, '  even with something on top')
  ok(rateOf(0, 18) === 0, 'but 0 of 18 really is 0%')
  ok(rateOf(3, 8) === 38, '3 of 8 rounds to 38%', String(rateOf(3, 8)))
  ok(rateOf(18, 18) === 100, 'and everybody is 100%')
  ok(rateOf(20, 18) === 100, 'more than everybody is capped at 100%')
  ok(rateOf(-1, 18) === null, 'a negative count is null, not a negative percentage')
  ok(rateOf(NaN, 18) === null, 'and so is a broken one')
  ok(rateOf(1, NaN) === null, '  either side')

  /* The screen has to PRINT the two differently or the rule buys nothing. */
  const ui = read('components/admin/CommunityHealth.tsx')
  ok(/v == null \? '—'/.test(ui), 'the screen prints a dash for null, never 0%')
  ok(/commentsPerPost/.test(read('app/api/admin/community-analytics/route.ts')),
    'and a rate that can have an empty denominator is actually sent')
}

console.log('\nEvery zero names its cause\n')
{
  const b = blockersOf(EMPTY)
  ok(b.length > 0, 'an empty community produces blockers (anti-vacuous)', String(b.length))
  ok(b[0].id === 'no-profiles', 'and the ROOT cause is first', b[0].id)
  ok(/18/.test(b[0].title), '  naming how many members it affects')
  ok(b[0].fix.length > 10, '  and what would clear it')

  /* Downstream blockers must not be raised while the root is unmet: they
     would send Anthony to fix something that cannot yet matter. */
  ok(!b.some((x) => x.id === 'empty-feed'), 'an empty feed is not raised while nobody has a name')
  ok(!b.some((x) => x.id === 'board-empty'), '  nor an empty board')
  ok(!b.some((x) => x.id === 'nobody-visible'), '  nor nobody being visible')

  for (const m of ['posts', 'comments', 'reactions', 'joins', 'board'] as const) {
    ok(blockedBy(m, EMPTY) === 'no-profiles', `  ${m} is blocked by the missing profiles`)
  }

  /* Once names exist, the next wall is reported instead. */
  const named = s({ profiles: 18, named: 18 })
  ok(blockersOf(named)[0].id === 'nobody-visible', 'with names but nobody visible, that is the wall',
    blockersOf(named)[0].id)
  ok(blockedBy('posts', named) === 'nobody-visible', '  and posts are blocked by it')

  const vis = s({ profiles: 18, named: 18, visible: 12 })
  ok(blockersOf(vis).some((x) => x.id === 'empty-feed'), 'with visible members, the empty feed is the wall')
  ok(blockedBy('comments', vis) === 'empty-feed', '  and comments are blocked by having nothing to comment on')
  ok(blockedBy('posts', vis) === null,
    'but posts are NOT blocked -- that zero is a choice, which is a different finding')

  const live = s({ profiles: 18, named: 18, visible: 12, posts: 4, leaderboardOptIn: 3, challenges: 1, challengesPublished: 1 })
  ok(blockedBy('posts', live) === null, 'a working community blocks nothing')
  ok(blockedBy('board', live) === null, '  not the board')
  ok(blockersOf(live).some((x) => x.id === 'nobody-joined'), 'and a live challenge nobody joined is raised')

  const allGood = s({ profiles: 18, named: 18, visible: 12, posts: 4, leaderboardOptIn: 3, challenges: 1, challengesPublished: 1, challengeJoins: 5 })
  ok(blockersOf(allGood).length === 0, 'a community with no walls has no blockers',
    blockersOf(allGood).map((x) => x.id).join(','))
  ok(/trained this week/.test(headlineOf(allGood)),
    'and then the headline is the training, not a complaint', headlineOf(allGood))
}

console.log('\nThe headline leads with the cause\n')
{
  ok(headlineOf(EMPTY) === blockersOf(EMPTY)[0].title, 'the headline IS the first blocker')
  ok(!/^0 posts/.test(headlineOf(EMPTY)), 'and never opens with a bare count')
  ok(headlineOf(s({ members: 0, trained7: 0, trainedEver: 0, profiles: 0, named: 0 })) !== '',
    'an empty roster still says something')
}

console.log('\nThe outcomes are things that happen in a gym\n')
{
  const o = outcomesOf(EMPTY)
  ok(o.trainedThisWeek === 3 && o.sessionsThisWeek === 8, 'training is carried through unchanged')
  /* Against everybody who ever started, not against every member: somebody
     who never opened the app is a different problem with a different fix,
     and folding the two hides both. */
  ok(o.stillGoing === rateOf(EMPTY.trained7, EMPTY.trainedEver),
    'still-going is measured against those who ever trained')
  ok(o.neverTrained === 10, 'and never-trained is reported separately', String(o.neverTrained))
  ok(outcomesOf(s({ trainedEver: 0, trained7: 0 })).stillGoing === null,
    'nobody having ever trained gives null, not 0%')
  ok(outcomesOf(s({ members: 2, trainedEver: 9 })).neverTrained === 0,
    'and never-trained never goes negative')

  /* The brief rules out optimising for time in the app. */
  const files = [
    'lib/community-analytics.ts',
    'app/api/admin/community-analytics/route.ts',
    'components/admin/CommunityHealth.tsx',
  ]
  for (const f of files) {
    const src = read(f)
    ok(!/sessionLength|screenTime|timeInApp|scrollDepth|dwell|openRate|impressions/i.test(src),
      `  ${f.split('/').pop()} measures no engagement time`)
  }
}

console.log('\nCounts, never content\n')
{
  const route = read('app/api/admin/community-analytics/route.ts')
  ok(/isTrainer\(auth\?\.user, roleOf\(auth\?\.user\)\)/.test(route), 'trainer only')
  ok(/count: 'exact', head: true/.test(route), 'and the counts ask for NO ROWS')
  /* Nothing a member wrote, and no name, may be selected here. */
  for (const col of ['body', 'display_name,', 'detail', 'bio', 'reason']) {
    ok(!new RegExp(`select\\('[^']*${col}`).test(route), `  no ${col.replace(',', '')} is ever selected`)
  }
  ok(!/from\('messages'\)/.test(route), 'and coach-client messages are not read at all')
  /* The only two row reads are workouts, for a distinct-person count. */
  const selects = route.match(/\.select\(/g) ?? []
  ok(selects.length === 3, 'there are exactly three selects: counts, and two workout reads',
    String(selects.length))

  /*
   * EACH WORKOUT READ ON ITS OWN. There are two -- trainedSince and
   * trainedEverRead -- and each carries its own copy of the three filters.
   * A whole-file check passed while a filter was stripped from one of
   * them, because the other's copy satisfied it. That is the fourth time
   * this exact trap has bitten in this codebase; the fix is always the
   * same, which is to slice the function and ask the question of the
   * slice.
   */
  const fnBody = (name: string) => {
    const at = route.indexOf(`const ${name} = async`)
    if (at < 0) return ''
    /* Bounded at the next top-level const, and the slice is measured, so a
       bound that silently swallows the whole file cannot pass. */
    const end = route.indexOf('\n  const ', at + 10)
    return route.slice(at, end < 0 ? route.length : end)
  }
  for (const fn of ['trainedSince', 'trainedEverRead']) {
    const body = fnBody(fn)
    ok(body.length > 200 && body.length < 1200, `found ${fn} to inspect on its own`, `${body.length} chars`)
    ok(/\.eq\('workout_sets\.is_warmup', false\)/.test(body), `  ${fn} excludes warm-ups`)
    ok(/\.not\('ended_at', 'is', null\)/.test(body), `  ${fn} excludes unfinished sessions`)
    ok(/workout_sets!inner\(id\)/.test(body), `  ${fn} excludes sessions with no sets`)
    ok(/if \(error \|\| !data\) return null/.test(body), `  ${fn} returns null on a failed read`)
  }
  ok((route.match(/is_warmup/g) ?? []).length === 2, 'and there are exactly two such reads',
    String((route.match(/is_warmup/g) ?? []).length))
  ok(/localDateFor\(DEFAULT_TIMEZONE\)/.test(route), 'the window is a local date')
  ok(!/new Date\(\)/.test(route), 'never the server clock')

  /* A failed count is unknown. Reporting it as zero would manufacture the
     exact finding this screen exists to report. */
  ok(/r\.error \|\| r\.count == null/.test(route), 'a failed count is not zero')
  ok((route.match(/status: 503/g) ?? []).length === 2, '  and both failure paths are 503',
    String((route.match(/status: 503/g) ?? []).length))
  /* status = 'open'; community_reports has no resolved_at, and the query
     first written here would have 503'd on every load. */
  ok(/\.eq\('status', 'open'\)/.test(route), 'open reports read the column that exists')
  ok(!/resolved_at/.test(route), '  and not the one that does not')

  const ui = read('components/admin/CommunityHealth.tsx')
  ok(/Could not read the community numbers/.test(ui),
    'and a failed read says so rather than drawing an empty community')
}

console.log(`\n${failed === 0 ? `All ${passed} checks passed.` : `${failed} CHECKS FAILED`}\n`)
process.exit(failed === 0 ? 0 : 1)
