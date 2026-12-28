/**
 * The board ranks nobody by how much they train.
 *
 * WHAT THE BRIEF FORBIDS, verbatim: never rank members by lowest calorie
 * consumption, fastest weight loss, lowest body weight, longest workout
 * duration, excessive training volume, or ignoring scheduled rest days;
 * and do not reward unnecessary additional workouts.
 *
 * A raw count of workouts -- which is what this board was until 27
 * December -- breaks three of those at once. It ranks by volume, it pays
 * for every extra session, and it puts the member who trains through
 * their rest days on top. It also cannot be won by somebody on three days
 * a week however perfectly they follow it, which quietly makes the board
 * a ranking of who has the most free time.
 *
 * THE CAP IS THE WHOLE RULE. Share of your own plan, never above 100. Take
 * the cap away and six sessions against a four-day plan scores 150, the
 * order becomes a volume ranking again wearing a percentage, and nothing
 * in the shape of the code looks wrong. So the cap is checked by running
 * it, not by reading for it.
 *
 * NOBODY AT ZERO IS LISTED. Ten of the thirteen members with a plan had
 * done nothing in the seven days before this was written, so ranking
 * everyone would have filled five of eight places with 0%. The research
 * behind the opt-in says the people who dislike these boards cite
 * embarrassment and are likeliest to disengage; a wall of zeros aims the
 * board at exactly them.
 */
import { readFileSync } from 'node:fs'
import { scoreOf, rankContenders, windowStart, WINDOW_DAYS, MAX_SCORE } from '../lib/leaderboard.ts'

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
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))
const C = (name: string, completed: number, scheduled: number) => ({ userId: name, name, completed, scheduled })

console.log('\nExtra sessions earn nothing\n')
{
  ok(scoreOf(4, 4) === MAX_SCORE, 'finishing the plan is full marks')
  ok(scoreOf(6, 4) === MAX_SCORE, 'and so is overshooting it by two')
  ok(scoreOf(40, 4) === MAX_SCORE, 'and by thirty-six')
  /* The ordering consequence, which is the thing that actually matters:
     a member on three days who does three must not sit below a member on
     six days who does nine. */
  const board = rankContenders([C('Volume', 9, 6), C('Steady', 3, 3)], 8)
  ok(board.length === 2 && board[0].rank === 1 && board[1].rank === 1,
    'three of three ties with nine of six', board.map((l) => `${l.name} r${l.rank}`).join(' '))
  const small = rankContenders([C('Three', 3, 3), C('Most', 5, 6)], 8)
  ok(small[0].name === 'Three' && small[0].rank === 1,
    'a three-day member can win the board outright', small.map((l) => l.name).join(' > '))
}

console.log('\nThe order is share of plan, never volume\n')
{
  /* Fewer sessions, higher share: the whole point. */
  const b = rankContenders([C('Busy', 5, 10), C('Light', 2, 2)], 8)
  ok(b[0].name === 'Light' && b[0].pct === 100, 'two of two beats five of ten',
    b.map((l) => `${l.name} ${l.pct}%`).join(' '))
  ok(b[1].name === 'Busy' && b[1].pct === 50, 'and the bigger number comes second')
  /* Anti-vacuous: the board is not simply reversed. */
  const c = rankContenders([C('More', 4, 4), C('Less', 1, 4)], 8)
  ok(c[0].name === 'More', 'doing more of the SAME plan still wins (anti-vacuous)')
}

console.log('\nZero is absent, not last\n')
{
  const b = rankContenders([C('Did', 1, 3), C('None', 0, 5), C('AlsoNone', 0, 2)], 8)
  ok(b.length === 1 && b[0].name === 'Did', 'members at zero are left off the board',
    b.map((l) => l.name).join(' '))
  ok(rankContenders([C('a', 0, 3), C('b', 0, 4)], 8).length === 0, 'an all-zero week is an empty board')
  ok(scoreOf(0, 5) === 0, 'and zero scores zero rather than erroring')
  ok(scoreOf(3, 0) === 0, 'a target of zero cannot divide')
  ok(scoreOf(NaN, 4) === 0 && scoreOf(4, NaN) === 0, 'and nothing non-numeric gets a score')
}

console.log('\nTies share a rank, and break on nothing meaningful\n')
{
  const b = rankContenders([C('Zed', 4, 4), C('Ann', 6, 6), C('Mid', 2, 4)], 8)
  ok(b[0].rank === 1 && b[1].rank === 1, 'two members at full marks are both first')
  ok(b[0].name === 'Ann' && b[1].name === 'Zed', 'and the tie is alphabetical, not by volume',
    b.map((l) => l.name).join(' '))
  ok(b[2].rank === 3, 'the next member is third, not second', String(b[2].rank))
  /* If the tiebreak were "most sessions", Zed (4) would sit below Ann (6)
     and the forbidden ranking would be back as a sub-order. */
  const t = rankContenders([C('Zz', 10, 10), C('Aa', 1, 1)], 8)
  ok(t[0].name === 'Aa', 'ten of ten does not outrank one of one')
}

console.log('\nThe window is seven rolling days, computed locally\n')
{
  ok(WINDOW_DAYS === 7, 'the window is a week')
  ok(windowStart('2026-12-27') === '2026-12-21', 'seven days inclusive of today')
  ok(windowStart('2027-01-02') === '2026-12-27', 'and it crosses a year end')
  ok(windowStart('2027-03-01') === '2027-02-23', 'and a short month')

  const route = read('app/api/community/leaderboard/route.ts')
  /* Vercel runs in UTC. new Date() here would roll the window over at 7pm
     Eastern and move somebody's session into last week. */
  ok(/localDateFor\(DEFAULT_TIMEZONE\)/.test(route), 'today comes from the coach timezone')
  ok(!/new Date\(\)/.test(route), 'and never from the server clock')
  ok(/\.gte\('date', from\)/.test(route) && /\.lte\('date', today\)/.test(route),
    'and both ends of the window are applied')
}

console.log('\nThe route still protects who is on it, and what counts\n')
{
  const route = read('app/api/community/leaderboard/route.ts')
  ok(/leaderboard_opt_in', true/.test(route), 'only members who opted in')
  ok(/\.eq\('visible', true\)/.test(route), 'and who are visible')
  ok(!/from\('users'\)/.test(route), 'real names are never read')
  ok(/workout_sets!inner\(id\)/.test(route), 'a session with no sets is not a workout')
  ok(/\.eq\('workout_sets\.is_warmup', false\)/.test(route), 'and a warm-up-only session is not either')
  ok(/\.not\('ended_at', 'is', null\)/.test(route), 'and it has to have finished')
  /* No denominator means no ranking, and it is reported rather than
     quietly dropped. */
  ok(/unranked\+\+/.test(route), 'a member with no program is counted as unranked')
  ok(/if \(scheduled === undefined\)/.test(route), 'and skipped rather than given a made-up target')
  ok(!/\?\?\s*3\b|\?\?\s*4\b|scheduled: 1\b/.test(route), 'and no default plan is invented')
  ok(/foldAssignments\(/.test(route), 'the target comes from the same rule the weekly report uses')
  ok(/rankContenders\(contenders, TOP_N\)/.test(route), 'and the ranking is the tested one')
}

console.log('\nThe screen says what it measures\n')
{
  const page = read('app/studio/community/page.tsx')
  /* l.rank, not i + 1. The route has shared ranks between equal members
     since it was written, and the screen numbered the rows 1,2,3 anyway --
     so two people who did the same thing were shown as first and second.
     Found on 27 December while changing the metric. */
  ok(/\{l\.rank\}/.test(page), 'the shared rank is the number shown')
  ok(!/\{i \+ 1\}/.test(page), 'and the row index is not')
  ok(/l\.rank === 1 \? 'text-brand-orange'/.test(page), 'and every member in first is highlighted, not just the top row')
  ok(/\{l\.completed\} of \{l\.scheduled\}/.test(page), 'each member reads as "4 of 5"')
  ok(!/Workouts this month/.test(page), 'the old "workouts this month" label is gone')
  ok(/Your own plan, last \{board\.windowDays\} days/.test(page), 'and the caption says what is measured')
  ok(/board\.unranked > 0/.test(page), 'members without a program are told they are not ranked')
}

console.log(`\n${failed === 0 ? `All ${passed} checks passed.` : `${failed} CHECKS FAILED`}\n`)
process.exit(failed === 0 ? 0 : 1)
