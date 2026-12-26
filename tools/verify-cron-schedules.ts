/* ONE OWNER PER SCHEDULED JOB, AND AT AN HOUR THAT ACTUALLY REACHES SOMEBODY
 *
 * Two things went wrong at once, and both were invisible because every run
 * reported success.
 *
 * TWO SCHEDULERS. vercel.json and .github/workflows/cron.yml both called
 * /api/cron/digest and /api/cron/reminders. cron_runs shows the pair every
 * day for 25 days with identical summaries: the digest was built and emailed
 * twice daily. Nothing failed, so nothing complained.
 *
 * THE WRONG HOUR. The punctual reminders run logged "0 at their hour, 0 sent"
 * every single day. 22:00 UTC is 17:00 in New York, DEFAULT_PREFS.send_hour
 * is 18, notification_prefs is empty so every client is on that default, and
 * 17 < 18 skipped all of them. Clients were hearing from us only because
 * GitHub ran hours late and landed past 18:00 by accident.
 *
 * The hour test below is computed from DEFAULT_PREFS and DEFAULT_TIMEZONE,
 * never from a literal, so moving send_hour moves this check with it.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-cron-schedules.ts
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { DEFAULT_PREFS, DEFAULT_TIMEZONE } from '../lib/reminders.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}

const YML = '.github/workflows/cron.yml'
const yml = readFileSync(YML, 'utf8').replace(/\r\n/g, '\n')
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { crons?: Array<{ path: string; schedule: string }> }

/* Comment lines in this file quote cron expressions while explaining them, so
   strip them before reading what is actually scheduled. */
const code = yml.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')

const ghSchedules = Array.from(code.matchAll(/- cron: '([^']+)'/g)).map((m) => m[1])
const ghSteps = Array.from(code.matchAll(/- name: ([^\n]+)\n(?:\s*#[^\n]*\n)*\s*if: ([^\n]+)/g))
  .map((m) => ({ name: m[1].trim(), cond: m[2] }))
const ghPaths = Array.from(code.matchAll(/ajmfit\.com(\/api\/cron\/[a-z-]+)/g)).map((m) => m[1])
const vercelPaths = (vercel.crons ?? []).map((c) => c.path)

console.log('\nEVERY JOB HAS EXACTLY ONE SCHEDULER\n')
ok(ghSchedules.length > 0, 'the workflow schedules something', ghSchedules.join(' | '))
ok(vercelPaths.length > 0, 'and so does vercel.json', vercelPaths.join(' | '))

/* A path counts as GitHub-scheduled only if its step can fire on a schedule.
   A step gated to workflow_dispatch alone is run by hand and is not an owner. */
const scheduledByGh = new Set<string>()
for (const step of ghSteps) {
  if (!/github\.event_name == 'schedule'/.test(step.cond)) continue
  const body = code.slice(code.indexOf(`- name: ${step.name}`))
  const m = body.match(/ajmfit\.com(\/api\/cron\/[a-z-]+)/)
  if (m) scheduledByGh.add(m[1])
}
ok(scheduledByGh.size > 0, 'at least one job is on the GitHub schedule', Array.from(scheduledByGh).join(' | '))

/* TWO SCHEDULERS ARE ALLOWED ONLY WHERE A SECOND RUN CANNOT SEND A SECOND
   MESSAGE. That is the real rule, and it is the distinction the whole
   incident turned on.

   Reminders may run twice: notifications_sent has a unique index on
   (user_id, kind, occurrence_key) and the route claims that key BEFORE it
   sends, so the second run finds the claim taken and stops. Checked against
   the live database on 25 December 2026 by trying to insert a duplicate --
   Postgres refused it with 23505 on notifications_sent_once.

   That redundancy is wanted. Vercel's crons have already died silently once
   in this product's history, for five weeks, which is why the GitHub
   workflow exists at all. One scheduler for the only messages clients
   receive is the failure that was already lived through. Vercel gives the
   punctual run at the promised hour; the hourly GitHub run covers a client
   who picks a later hour, absorbs daylight saving, and keeps working if
   Vercel stops again.

   The digest has no such claim: every run builds and emails it. So it gets
   exactly one scheduler, and this list is how that stays true. */
const MAY_RUN_TWICE = new Set(['/api/cron/reminders'])
const both = vercelPaths.filter((p) => scheduledByGh.has(p))
for (const p of both) {
  ok(MAY_RUN_TWICE.has(p), `${p} is scheduled twice -- only safe if a second run cannot resend`)
}
ok(
  vercelPaths.concat(Array.from(scheduledByGh)).filter((p) => p === '/api/cron/digest').length === 1,
  'the digest has exactly one scheduler, because every run of it emails',
)
/* The permission above is worth nothing if the claim is not really there. */
for (const p of MAY_RUN_TWICE) {
  if (!both.includes(p)) continue
  const notify = readFileSync('lib/notify-client.ts', 'utf8')
  const claimAt = notify.indexOf('async function claim(')
  const sendAt = notify.search(/async function (sendReminder|send)\\b/)
  ok(claimAt > -1, `${p} relies on a claim that exists in lib/notify-client.ts`)
  ok(
    notify.slice(claimAt, claimAt + 900).includes("from('notifications_sent')") &&
      notify.slice(claimAt, claimAt + 900).includes('.insert({'),
    'and the claim is an insert, so the unique index is what enforces it',
  )
  ok(
    notify.includes('await claim('),
    'and the send path calls it',
  )
  ok(sendAt === -1 || claimAt < sendAt || notify.slice(sendAt, sendAt + 1200).includes('claim('), 'before sending, not after')
}

/* Every cron expression in `on.schedule` must be claimed by some step, and
   every schedule-gated step must name an expression that still exists.
   Changing one string and not the other leaves a job that never runs. */
for (const expr of ghSchedules) {
  ok(ghSteps.some((s) => s.cond.includes(`'${expr}'`)), `a step answers the ${expr} schedule`)
}
for (const step of ghSteps) {
  const cited = Array.from(step.cond.matchAll(/github\.event\.schedule == '([^']+)'/g)).map((m) => m[1])
  for (const c of cited) {
    ok(ghSchedules.includes(c), `"${step.name}" is keyed to a schedule that exists`, c)
  }
}

console.log('\nAND IT RUNS LATE ENOUGH TO REACH ANYBODY\n')
const remindersCron = (vercel.crons ?? []).find((c) => c.path === '/api/cron/reminders')?.schedule
ok(!!remindersCron, 'vercel.json still schedules the reminders')
if (remindersCron) {
  const m = remindersCron.match(/^(\d+)\s+(\d+)\s/)
  ok(!!m, 'the reminders schedule is a fixed daily time', remindersCron)
  if (m) {
    const utcHour = Number(m[2])
    /* Resolve that UTC hour into the default timezone the route uses, rather
       than subtracting 5 and hoping. Checked in January and in July, because
       a cron expression cannot follow daylight saving. */
    const localAt = (month: number) => {
      const d = new Date(Date.UTC(2027, month, 15, utcHour, Number(m[1])))
      return Number(new Intl.DateTimeFormat('en-GB', {
        timeZone: DEFAULT_TIMEZONE, hour: '2-digit', hour12: false,
      }).format(d))
    }
    const winter = localAt(0)
    const summer = localAt(6)
    const want = DEFAULT_PREFS.send_hour
    ok(winter >= want, `the punctual run lands at or after the default send hour in winter`, `${winter}:00 vs send_hour ${want}`)
    ok(summer >= want, `and in summer too`, `${summer}:00 vs send_hour ${want}`)
  }
}
/* The hourly run is what covers a client who picks an hour later than the
   default, and what absorbs GitHub being late. */
ok(ghSchedules.includes('0 * * * *'), 'the reminders also run hourly, as the route expects')
/* Read the comparison, not the comment beside it. An earlier version of this
   check grepped the words "at or after their hour" and a mutation that
   replaced the test with an exact-hour one sailed straight through, because
   the phrase still appeared elsewhere in the file. The behaviour is the
   operator. */
const blank = (m: string) => m.replace(/[^\n]/g, ' ')
const stripComments = (src: string) =>
  src.replace(/\{\/\*[\s\S]*?\*\/\}/g, blank)
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/^\s*\/\/.*$/gm, blank)
const routeSrc = stripComments(readFileSync('app/api/cron/reminders/route.ts', 'utf8'))
const hourTest = routeSrc.match(/localHourFor\([^)]*\)\s*(<|<=|>|>=|===|!==|==)\s*prefs\.send_hour/)
ok(!!hourTest, 'the route compares the local hour against the chosen send hour')
ok(
  hourTest ? hourTest[1] === '<' : false,
  'and skips only those BELOW it, so a late or hourly run still reaches them',
  hourTest ? `found "${hourTest[1]}", which fires on one hour a day only` : undefined,
)

console.log('\nNOTHING IS LEFT WITH NO SCHEDULER AT ALL\n')
const routes = existsSync('app/api/cron')
  ? readdirSync('app/api/cron', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => '/api/cron/' + d.name)
  : []
ok(routes.length >= 3, 'there are cron routes to check', `${routes.length}: ${routes.join(' ')}`)
/* nutrition-review is called from inside the digest rather than scheduled, so
   it is named here as deliberately unscheduled rather than quietly missing. */
const CALLED_INLINE = new Set(['/api/cron/nutrition-review'])
for (const r of routes) {
  if (CALLED_INLINE.has(r)) { ok(true, `${r} is run from inside another job, on purpose`); continue }
  ok(vercelPaths.includes(r) || scheduledByGh.has(r), `${r} has a scheduler`)
}

console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
