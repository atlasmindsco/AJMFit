/* "HAS NEVER BEGUN" IS NOT "HAS STOPPED"
 *
 * The daily digest is the only thing in this product that reaches Anthony
 * without him choosing to look, and until 13 Dec 2026 its quiet list was one
 * bucket: every active client with no workout in ten days, every row reading
 * "no workout in 10+ days". Measured that day it held twelve names, SIX of
 * whom had never logged a workout in their lives. One joined 239 days ago.
 *
 * Two failures, and the second is the worse one. The label described a lapse
 * to people who had never had a habit to lapse. And the section caps at five
 * rows while the names were in database order, so which five he saw was
 * arbitrary — the coach dashboard shows the top THREE clients and ranks by who
 * is waiting on a reply, which these six were not. The product knew about all
 * six and had nowhere to say so.
 *
 * The client-facing side is deliberately NOT changed and this file does not
 * test it: lib/reminders.ts stops nudging after twelve days on purpose, with
 * data behind it. What was broken is the handoff to the coach, not the policy.
 *
 * There was no verifier for the digest at all before this one.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-coach-digest.ts
 */
import { readFileSync } from 'node:fs'
import {
  splitQuiet,
  neverTrainedLabel,
  neverTrainedHeadline,
  type QuietClient,
} from '@/lib/coach-digest'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

const TODAY = '2026-12-13'
const who = (over: Partial<QuietClient> = {}): QuietClient => ({
  userId: 'u1',
  lastWorkoutDate: null,
  signedUpAt: '2026-12-01T00:00:00.000Z',
  hasProgram: true,
  /* These cases are all about a client who HAS reached the app and still has
     not trained -- the coaching conversation. The one who never got in is a
     different row with a different sentence, covered by
     verify-never-opened.ts. Left explicit rather than defaulted, because
     undefined here reads as "never opened" and would quietly rewrite every
     label below. tsc did not catch that: a Partial spread satisfies the type
     without the field. */
  hasOpenedApp: true,
  ...over,
})

console.log('\nTHE SPLIT\n')

const one = splitQuiet([who()], TODAY)
ok(one.neverTrained.length === 1 && one.lapsed.length === 0, 'no workout ever means never trained')
ok(one.neverTrained[0].daysSinceJoining === 12, 'counted from signup', String(one.neverTrained[0].daysSinceJoining))

const lapsedOne = splitQuiet([who({ lastWorkoutDate: '2026-11-13' })], TODAY)
ok(lapsedOne.lapsed.length === 1 && lapsedOne.neverTrained.length === 0, 'a logged workout means lapsed')
ok(lapsedOne.lapsed[0].daysSinceWorkout === 30, 'counted from the last session', String(lapsedOne.lapsed[0].daysSinceWorkout))

ok(
  splitQuiet([who({ lastWorkoutDate: '2026-12-13' })], TODAY).lapsed[0].daysSinceWorkout === 0,
  'trained today counts as zero days, not as never',
)

const empty = splitQuiet([], TODAY)
ok(empty.neverTrained.length === 0 && empty.lapsed.length === 0, 'nobody quiet means two empty lists')

console.log('\nWORST FIRST, BECAUSE THE SECTION CAPS AT FIVE\n')

const manyNew = splitQuiet(
  [
    who({ userId: 'recent', signedUpAt: '2026-12-11T00:00:00.000Z' }),
    who({ userId: 'ancient', signedUpAt: '2026-04-17T00:00:00.000Z' }),
    who({ userId: 'middle', signedUpAt: '2026-09-10T00:00:00.000Z' }),
  ],
  TODAY,
)
ok(
  manyNew.neverTrained.map((c) => c.userId).join(',') === 'ancient,middle,recent',
  'the longest-neglected account is listed first',
  manyNew.neverTrained.map((c) => c.userId).join(','),
)

const manyLapsed = splitQuiet(
  [
    who({ userId: 'a', lastWorkoutDate: '2026-12-01' }),
    who({ userId: 'b', lastWorkoutDate: '2026-08-01' }),
    who({ userId: 'c', lastWorkoutDate: '2026-10-01' }),
  ],
  TODAY,
)
ok(
  manyLapsed.lapsed.map((c) => c.userId).join(',') === 'b,c,a',
  'and the longest-quiet client is listed first',
  manyLapsed.lapsed.map((c) => c.userId).join(','),
)

console.log('\nWHAT IT WILL NOT INVENT\n')

const noDate = splitQuiet([who({ userId: 'nodate', signedUpAt: null })], TODAY)
ok(noDate.neverTrained.length === 1, 'an account with no signup date is still listed')
ok(
  !/\d/.test(neverTrainedLabel(noDate.neverTrained[0])),
  'and its row carries no number at all',
  `reads "${neverTrainedLabel(noDate.neverTrained[0])}" — a made-up age is worse than none`,
)

const mixedDates = splitQuiet(
  [who({ userId: 'nodate', signedUpAt: null }), who({ userId: 'known', signedUpAt: '2026-11-01T00:00:00.000Z' })],
  TODAY,
)
ok(
  mixedDates.neverTrained[0].userId === 'known',
  'and it sorts below a known age rather than above it',
  'an unknown age cannot outrank 42 days',
)

console.log('\nWHAT THE ROW SAYS\n')

ok(
  neverTrainedLabel(splitQuiet([who()], TODAY).neverTrained[0]) === 'joined 12 days ago, never trained',
  'the normal row names the wait and the fact',
)
ok(
  /nothing assigned yet/.test(neverTrainedLabel(splitQuiet([who({ hasProgram: false })], TODAY).neverTrained[0])),
  'a client with no program says so',
  'not training with nothing assigned is our omission, not theirs',
)
ok(
  !/nothing assigned/.test(neverTrainedLabel(splitQuiet([who({ hasProgram: true })], TODAY).neverTrained[0])),
  'and a client who has one does not',
)
ok(
  neverTrainedLabel(splitQuiet([who({ signedUpAt: `${TODAY}T09:00:00.000Z` })], TODAY).neverTrained[0]) ===
    'joined today, never trained',
  'somebody who joined this morning reads as today, not "0 days ago"',
)
ok(
  neverTrainedLabel(splitQuiet([who({ signedUpAt: '2026-12-12T00:00:00.000Z' })], TODAY).neverTrained[0]) ===
    'joined 1 day ago, never trained',
  'and one day is singular',
)

/* Never a verdict on the client. The coach is being told a fact and left to
   decide the conversation; an automated opinion about somebody's commitment
   is not the app's to have. */
for (const c of [who(), who({ hasProgram: false }), who({ signedUpAt: null })]) {
  const text = neverTrainedLabel(splitQuiet([c], TODAY).neverTrained[0])
  ok(
    !/lazy|lapsed|gave up|unmotivated|drifting|quit|failed/i.test(text),
    `the row passes no judgement: "${text}"`,
  )
}

console.log('\nTHE SUBJECT LINE\n')

ok(neverTrainedHeadline(splitQuiet([], TODAY)) === null, 'nothing to say means nothing said')
ok(neverTrainedHeadline(splitQuiet([who()], TODAY)) === '1 has never trained', 'one reads singular')
ok(
  neverTrainedHeadline(splitQuiet([who({ userId: 'a' }), who({ userId: 'b' })], TODAY)) === '2 have never trained',
  'two read plural',
)
ok(
  neverTrainedHeadline(splitQuiet([who({ lastWorkoutDate: '2026-10-01' })], TODAY)) === null,
  'and a lapsed client is NOT counted among them',
  'one number covering both is what let six people hide inside twelve',
)

/* The 13 Dec case, end to end: six who never began and six who stopped. The
   old headline said "12 gone quiet". */
const real = splitQuiet(
  [
    ...['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) =>
      who({ userId: id, signedUpAt: new Date(Date.parse(`${TODAY}T00:00:00Z`) - (40 + i * 40) * 86400000).toISOString() }),
    ),
    ...['g', 'h', 'i', 'j', 'k', 'l'].map((id, i) =>
      who({
        userId: id,
        lastWorkoutDate: new Date(Date.parse(`${TODAY}T00:00:00Z`) - (16 + i * 20) * 86400000)
          .toISOString()
          .slice(0, 10),
      }),
    ),
  ],
  TODAY,
)
ok(real.neverTrained.length === 6 && real.lapsed.length === 6, 'twelve quiet clients split six and six')
ok(neverTrainedHeadline(real) === '6 have never trained', 'and the subject line names the six')

console.log('\nTHE WIRING (source: a cron route cannot be called from here)\n')

const digest = read('app/api/cron/digest/route.ts')
ok(/from '@\/lib\/coach-digest'/.test(digest), 'the digest uses the shared split')
ok(/section\('Never trained', neverTrainedRows[,)]/.test(digest), 'and renders a Never trained section')
ok(
  digest.indexOf("section('Never trained'") < digest.indexOf("section('Gone quiet'"),
  'above Gone quiet, because paying and never starting is the worse one',
)
ok(
  !/no workout in 10\+ days/.test(digest),
  'the old label is gone',
  'it described a lapse to six people who never had a habit to lapse',
)
ok(/last trained \$\{c\.daysSinceWorkout\} days ago/.test(digest), 'and a lapse now names how long')
ok(
  /neverTrainedHeadline\(\{ neverTrained, lapsed \}\) \?\? ''/.test(digest),
  'the subject line counts them separately',
)
ok(
  /lapsed\.length \? `\$\{lapsed\.length\} gone quiet`/.test(digest),
  'and "gone quiet" now counts only the people who actually stopped',
  'it used to count quietIds, which included everybody who never started',
)
ok(
  /\.eq\('is_internal', false\)/.test(digest),
  'staff and demo accounts are left out of the client lists',
  "the first list this produced was topped by the developer's own account",
)
ok(
  /!neverTrained\.length &&[\s\S]{0,40}!lapsed\.length/.test(digest),
  'and the send-nothing guard names both halves rather than the old union',
  'a guard still speaking the old language is what drifts next',
)
ok(/readAllRows<[^>]*>\('older workouts', \(from, to\) =>/.test(digest), 'the ever-trained lookup is paginated')

/* ---- the row cap, after Anthony chose to leave the two accounts in --------
   He was asked on 13 Dec 2026 whether to mark the developer and demo accounts
   internal and said to leave them. So the top of "Never trained" is a
   non-customer for good, and at a cap of five that costs a real client their
   row. These checks pin the section's own larger cap, and pin that it was NOT
   bought by widening every section -- the five-name argument in that file is
   still right about "gone quiet". */
const capLine = /const NEVER_TRAINED_CAP = (\d+)/.exec(digest)
ok(capLine !== null, 'the never-trained list has a row cap of its own')
const defaultCap = Number((/const SECTION_CAP = (\d+)/.exec(digest) ?? [])[1])
const ntCap = Number((capLine ?? [])[1])
ok(
  Number.isFinite(ntCap) && Number.isFinite(defaultCap) && ntCap > defaultCap,
  'and it is bigger than the one every other section uses',
  `never trained ${ntCap} vs default ${defaultCap}`,
)
ok(
  defaultCap === 5,
  'while the other sections keep their five',
  `a wider digest everywhere is the thing the comment there argues against; got ${defaultCap}`,
)
ok(
  /section\('Never trained', neverTrainedRows, NEVER_TRAINED_CAP\)/.test(digest),
  'and the section is actually called with it',
)
ok(
  /section\('Gone quiet', quietSectionRows\)/.test(digest),
  'and gone quiet was not widened along with it',
)
ok(
  ntCap >= 6,
  'the cap fits the six who have never trained as of 13 Dec 2026',
  `six real rows do not fit in ${ntCap}`,
)
ok(
  /rows\.length < PAGE/.test(read('lib/read-rows.ts')),
  'and stops only when a short page says it is done',
  'a silent truncation would report somebody who HAS trained as somebody who never has',
)

const migration = read('supabase/migrations/20261213_internal_accounts.sql')
ok(/is_internal boolean not null default false/.test(migration), 'the flag defaults to false')
ok(
  !/shane|demo@|anthony@/i.test(migration),
  'and the migration names nobody',
  'this repository is public and has already leaked nine client names',
)

const script = read('tools/ops/mark-internal-account.mjs')
ok(/requireConfirm\(/.test(script), 'flagging an account is a dry run unless --confirm')
ok(/--undo/.test(script), 'and is reversible')
ok(
  !/@gmail|@ajmfit\.com|@example\.com/.test(script.replace(/someone@example\.com/g, '')),
  'and hard-codes nobody',
  'the email is an argument precisely so no address lands in a public repo',
)

console.log(
  '\n(the digest email itself is not sent or rendered here — it needs CRON_SECRET and a live mailer;' +
    '\n the split was run against production data separately and produced 6 and 6)',
)
console.log(failed === 0 ? '\nAll coach digest checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
