/**
 * Where the training blocks stand, and the two things this must never confuse.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-block-status.ts
 *
 * THE DISTINCTION THIS PROTECTS. An overrun block means two opposite things:
 * a client who is training and out of programme needs the next block written,
 * and a client who has logged nothing needs asking before anything is written
 * at all. A single "8 overrun" count would produce the wrong action for most
 * of the real cases, so the verdicts never merge and a quiet client is never
 * told to write a programme.
 *
 * AND WHAT IT MUST NOT CLAIM. "Logged nothing" is a fact about the records.
 * It is not a claim that somebody stopped training -- a client who trains hard
 * and logs none of it is indistinguishable from one who quit, and the brief is
 * explicit that missing data is not evidence of poor adherence. Every verdict
 * is phrased as what the records show, and the reason stays the coach's to find.
 */
import {
  DEFAULT_BLOCK_WEEKS,
  QUIET_WEEKS,
  blockRank,
  blockStatusOf,
  countBlocks,
  needsAttention,
  statusesFrom,
  whatToDo,
  type BlockStatus,
  type BlockVerdict,
} from '@/lib/block-status'
import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}
const codeOnly = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')

const NOW = new Date('2026-12-18T12:00:00.000Z')
const weeksAgo = (n: number) => new Date(NOW.getTime() - n * 7 * 86400000).toISOString()
const at = (weeksIn: number, weeks: number | null, lastWorkoutWeeksAgo: number | null) =>
  blockStatusOf(
    { assignedAt: weeksAgo(weeksIn), blockWeeks: weeks, lastWorkoutAt: lastWorkoutWeeksAgo === null ? null : weeksAgo(lastWorkoutWeeksAgo) },
    NOW,
  )!

const lib = readFileSync('lib/block-status.ts', 'utf8')
const page = readFileSync('app/luffy/page.tsx', 'utf8')
const admin = readFileSync('lib/admin.ts', 'utf8')

// ---- the two kinds of overrun --------------------------------------------
console.log('\nTHE TWO KINDS OF OVERRUN\n')

const outTraining = at(10, 8, 0)
const outQuiet = at(10, 8, 9)
ok(outTraining.verdict === 'overrun_training', 'past the end and still logging is one thing', outTraining.verdict)
ok(outQuiet.verdict === 'overrun_quiet', 'past the end with nothing logged is another', outQuiet.verdict)
ok(outTraining.verdict !== outQuiet.verdict, 'and they never share a verdict')

ok(
  /write the next block/i.test(whatToDo(outTraining)),
  'the training one is told to write the next block',
)
ok(
  !/write/i.test(whatToDo(outQuiet)),
  'AND THE QUIET ONE IS NEVER TOLD TO WRITE A PROGRAMME',
  'a new block over the top of silence answers a question nobody asked and lets the job feel done',
)
ok(
  /ask/i.test(whatToDo(outQuiet)),
  'it is told to ask',
)
ok(
  !/write/i.test(whatToDo(at(10, 8, null))) && /ask/i.test(whatToDo(at(10, 8, null))),
  'and so is one that has never logged anything',
)

// ---- silence does not wait for the block to expire ------------------------
console.log('\nSILENCE DOES NOT WAIT FOR THE BLOCK TO EXPIRE\n')

/* THE BUG THIS EXISTS FOR, found by printing the real blocks rather than by a
   check. Quiet was only considered once a block had overrun, which put two
   real clients -- five and three weeks without a logged workout, both inside
   an eight week block -- under 'running' with nothing asked about either. */
const quietInside = at(5, 8, 5)
ok(quietInside.verdict === 'quiet', 'quiet inside a block is flagged, not called running', quietInside.verdict)
ok(needsAttention(quietInside), 'and wants the coach\u2019s attention')
ok(
  at(5, 8, QUIET_WEEKS).verdict === 'quiet',
  `${QUIET_WEEKS} weeks of silence is the threshold`,
)
ok(
  at(5, 8, QUIET_WEEKS - 1).verdict === 'running',
  'and a week less than that is still running',
)
ok(
  quietInside.weeksOver === 0,
  'a quiet block inside its weeks is not reported as overrun',
  'it still has programme left, which is the point of flagging it early',
)
ok(
  at(5, 8, 5).verdict !== at(10, 8, 9).verdict,
  'quiet-inside and quiet-overrun stay separate',
  'one has a block to salvage and the other does not',
)

// ---- never started is its own thing --------------------------------------
console.log('\nNEVER STARTED IS ITS OWN THING\n')

ok(at(10, 8, null).verdict === 'never_logged', 'assigned long ago with nothing ever logged')
ok(
  at(10, 8, null).verdict !== at(10, 8, 9).verdict,
  'and that is not the same as having stopped partway',
  'they need different conversations',
)
ok(
  at(1, 8, null).verdict === 'running',
  'but a block assigned this week with nothing yet is not a problem',
  'a client has to be given a chance to start',
)
ok(at(0, 8, null).verdict === 'running', 'nor one assigned today')
ok(
  blockRank('never_logged') < blockRank('overrun_quiet') &&
    blockRank('overrun_quiet') < blockRank('overrun_training'),
  'silence outranks paperwork in the ordering',
)

// ---- it does not accuse anybody ------------------------------------------
console.log('\nIT DOES NOT ACCUSE ANYBODY\n')

const allVerdicts: BlockVerdict[] = ['running', 'ending_soon', 'overrun_training', 'quiet', 'overrun_quiet', 'never_logged']
const words = allVerdicts.map((v) => whatToDo({ ...at(10, 8, 9), verdict: v })).join(' ')
ok(
  !/lazy|slack|excuse|not training|stopped training|gave up|quit|poor adherence|non-compliant/i.test(words),
  'no verdict says anybody stopped training',
  words,
)
ok(
  /logged/i.test(whatToDo(at(10, 8, 9))),
  'the quiet ones talk about what was logged',
  'which is the fact; why is the coach\u2019s to find out',
)
ok(
  /* Whitespace-tolerant: the sentence wraps across two lines in the JSX, so
     a literal match failed against correct markup. */
  /not the same as not\s+training/i.test(page.replace(/\s+/g, ' ')),
  'and the screen says so to the coach in words',
)

// ---- the arithmetic -------------------------------------------------------
console.log('\nTHE ARITHMETIC\n')

ok(at(10, 8, 0).weeksIn === 10 && at(10, 8, 0).weeksOver === 2, 'weeks in and weeks over', JSON.stringify(at(10, 8, 0)))
ok(at(3, 8, 0).weeksOver === 0, 'a running block is never over by a negative amount')
ok(at(10, null, 0).weeks === DEFAULT_BLOCK_WEEKS, 'a block with no length set uses the default')
ok(at(10, null, 0).lengthWasSet === false, 'and says the length was not set')
ok(at(10, 12, 0).lengthWasSet === true, 'while a real length is reported as set')
ok(at(10, 8, 9).weeksQuiet === 9, 'weeks quiet is counted')
ok(at(10, 8, null).weeksQuiet === null, 'and is null when nothing was ever logged, not zero',
  'zero would read as "logged today", which is the opposite')
ok(at(8, 8, 0).verdict === 'ending_soon', 'a block at its end is ending soon, not overrun')
ok(
  blockStatusOf({ assignedAt: 'not a date', blockWeeks: 8, lastWorkoutAt: null }, NOW) === null,
  'an unreadable assignment date produces no verdict at all',
  'a guess here tells a coach whether to phone somebody',
)

const counted = countBlocks([at(3, 8, 0), at(5, 8, 5), at(10, 8, 0), at(10, 8, 9), at(10, 8, null), at(8, 8, 0)])
ok(counted.total === 6, 'the counts total everybody', String(counted.total))
ok(
  counted.running + counted.endingSoon + counted.overrunTraining + counted.quiet + counted.overrunQuiet + counted.neverLogged ===
    counted.total,
  'and every block lands in exactly one group',
  JSON.stringify(counted),
)

// ---- it reads nothing of its own ------------------------------------------
console.log('\nIT READS NOTHING OF ITS OWN\n')

/* This began as a fetchBlockStatuses() in lib/admin.ts that queried
   program_assignments -- the same table, the same ended_at/completed_at
   filters, the same newest-first dedupe as fetchActiveBlocks() in
   lib/programs.ts, which the dashboard was already calling on the same screen.
   Two reads of one table, free to disagree after any future change to either. */
ok(
  !/from\('program_assignments'\)|supabase|createClient/.test(codeOnly(lib)),
  'the block logic reads no table itself',
  'it takes the blocks the dashboard already loaded',
)
ok(
  !/fetchBlockStatuses/.test(admin),
  'and no second fetcher was left behind in the portal library',
)
ok(
  (admin.match(/from\('program_assignments'\)/g) ?? []).length <= 1,
  'the portal library reads program_assignments at most once',
  String((admin.match(/from\('program_assignments'\)/g) ?? []).length),
)
ok(
  /statusesFrom\(bl as Map/.test(page),
  'the screen derives the statuses from the blocks it already had',
)
ok(
  /last_workout_at/.test(page),
  'and from the last workout already on the client row',
)

const mapped = statusesFrom(
  new Map([
    ['a', { assigned_at: weeksAgo(10), block_weeks: 8 }],
    ['b', { assigned_at: 'rubbish', block_weeks: 8 }],
  ]),
  (id) => (id === 'a' ? weeksAgo(0) : null),
  NOW,
)
ok(mapped.size === 1 && mapped.has('a'), 'the mapper drops a block it cannot read rather than guessing', JSON.stringify(Array.from(mapped.keys())))
ok(mapped.get('a')!.verdict === 'overrun_training', 'and judges the rest correctly')

// ---- what he sees ---------------------------------------------------------
console.log('\nWHAT HE SEES\n')

const pc = codeOnly(page)
ok(/Training blocks/.test(page), 'the panel has a heading')
ok(/running to plan/.test(page), 'and leads with how many are running to plan')
ok(/need the next block written/.test(page), 'naming the ones that need programming')
ok(/logged nothing recently/.test(page), 'and the ones that need asking, separately')
ok(/blockAttention\.length > 0/.test(pc), 'it is hidden entirely when nothing wants doing')
ok(
  /needsAttention\(st\)/.test(pc),
  'and shows only the blocks that want attention',
  'a list opening with five healthy blocks is one he scrolls past',
)
ok(/blockRank\(x\[1\]\.verdict\)/.test(pc), 'worst first')
ok(/whatToDo\(st\)/.test(pc), 'each line says what to do, from the shared helper')
ok(/\/luffy\/clients\?id=/.test(pc), 'and the name opens that client')

console.log(
  failed === 0
    ? '\nAll block status checks passed.\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`
)
process.exit(failed === 0 ? 0 : 1)
