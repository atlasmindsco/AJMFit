/* A CRON SUMMARY THAT READS THE SAME WHETHER IT WORKED OR NOT
 *
 * The reminders job logged "0 at their hour, 0 sent" with ok: true every day
 * for 25 days while reaching nobody at all, and that line was true every
 * time. sendReminder returned a plain false for three unrelated things -- the
 * nudge had already gone out today, which is the dedupe working; the client
 * has no email address; and the send genuinely failed -- and the route
 * collapsed all three into one count of successes.
 *
 * So the only line anybody reads could not tell "nothing needed doing" from
 * "every send failed", and ok was a literal true regardless.
 *
 * close-workouts already had this right: it writes ok: closed === rows.length,
 * so ok is earned rather than assumed. This checks the rest match.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-cron-reporting.ts
 */
import { readFileSync, readdirSync } from 'node:fs'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}
const blank = (m: string) => m.replace(/[^\n]/g, ' ')
const stripComments = (src: string) =>
  src.replace(/\{\/\*[\s\S]*?\*\/\}/g, blank)
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/^\s*\/\/.*$/gm, blank)

console.log('\nEVERY JOB EARNS ITS ok, RATHER THAN ASSERTING IT\n')

const routes = readdirSync('app/api/cron', { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => `app/api/cron/${d.name}/route.ts`)
ok(routes.length >= 3, 'there are cron routes to read', `${routes.length}`)

/* Every insert into cron_runs, with the job it names and how ok was decided.
   Comments are blanked first: these files discuss ok: true in prose. */
type Ins = { file: string; job: string; okExpr: string }
const inserts: Ins[] = []
for (const f of routes) {
  const src = stripComments(readFileSync(f, 'utf8')).replace(/\r\n/g, '\n')
  for (const m of src.matchAll(/from\('cron_runs'\)[\s\S]{0,400}?\.insert\(\{([\s\S]{0,400}?)\}\)/g)) {
    const fields = m[1]
    const job = fields.match(/job:\s*'([a-z-]+)'/)?.[1]
    const okExpr = fields.match(/ok:\s*([^,\n}]+)/)?.[1]?.trim()
    if (job && okExpr) inserts.push({ file: f, job, okExpr })
  }
}
ok(inserts.length >= 4, 'and they record their runs', `${inserts.length} inserts`)
const jobs = Array.from(new Set(inserts.map((i) => i.job)))
ok(jobs.length >= 4, 'covering every job', jobs.join(', '))

/* A job may write a literal ok: true ONLY if some other insert for the same
   job can write a non-true ok. Otherwise the column is decorative. */
for (const job of jobs) {
  const mine = inserts.filter((i) => i.job === job)
  const computed = mine.filter((i) => i.okExpr !== 'true')
  ok(
    computed.length > 0,
    `${job} can record a run that did not go well`,
    mine.map((i) => `ok: ${i.okExpr}`).join(' | '),
  )
}

console.log('\nAND THE REMINDER OUTCOMES ARE TOLD APART\n')

const notify = stripComments(readFileSync('lib/notify-client.ts', 'utf8'))
const OUTCOMES = ['sent', 'already_sent', 'no_email', 'failed'] as const
ok(/export type ReminderOutcome =/.test(notify), 'sendReminder reports a named outcome')
for (const o of OUTCOMES) {
  ok(notify.includes(`return '${o}'`), `and can return ${o}`)
}
/* The point of the type is that a bare false cannot come back. */
const fnStart = notify.indexOf('export async function sendReminder')
const fnBody = fnStart > -1 ? notify.slice(fnStart, notify.indexOf('\nexport', fnStart + 10)) : ''
ok(fnStart > -1, 'sendReminder is still called that', 'verify-cron-schedules keys off the name')
ok(!/\breturn (false|true)\b/.test(fnBody), 'and never returns a bare boolean again')

const route = stripComments(readFileSync('app/api/cron/reminders/route.ts', 'utf8'))
ok(/const tally = \{/.test(route), 'the route tallies the outcomes')
for (const o of OUTCOMES) {
  ok(route.includes(`tally.${o}`), `and reads the ${o} count`)
}
/* A summary naming only successes is the thing that hid this. */
ok(/FAILED/.test(route), 'the summary says so, loudly, when sends failed')
/* And the summary has to be BUILT from those counts. A mutation that left
   every push in place but went back to
       const summary = considered + ' at their hour, ' + tally.sent + ' sent'
   passed every check above, because the parts were all still there -- just
   no longer read. Counting something and then not printing it is the same
   blind spot in a new place. */
ok(
  /const summary = parts\.join\(/.test(route),
  'and the summary is built from those counts, not just the successes',
)
ok(/no email address/.test(route), 'and names clients it had no address for')
const okField = route.match(/job: 'reminders', summary, ok: ([^\s,}]+)/)?.[1]
ok(!!okField && okField !== 'true', 'and reminders no longer records a flat ok: true', okField)
ok(
  /tally\.failed === 0/.test(route),
  'ok is false when a send failed',
)

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
