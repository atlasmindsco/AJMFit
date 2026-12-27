/* AN UNAUTHENTICATED REQUEST MUST NOT BE ABLE TO SEND AN EMAIL PER REQUEST
 *
 * /api/newsletter takes no authentication and had no limit of any kind. When
 * Kit refused to start a welcome sequence it emailed anthony@ajmfit.com, on
 * every failing request. The failure it reports is almost always that the Kit
 * plan has lapsed, which disables sequences -- the route's own comment says
 * so -- and that is a global, persistent condition rather than a fact about
 * one signup. So while Kit sits in that state, every POST to a public URL put
 * another identical message in his inbox, and anyone could send as many as
 * they liked.
 *
 * One email saying the plan has lapsed is worth reading. Five hundred are an
 * attack on the person they are meant to help.
 *
 * This checks that no public route can send mail without something standing
 * between the request and the send.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-alert-amplification.ts
 */
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) { passed++; console.log(`  ok   ${label}`) }
  else { console.log(`  FAIL ${label}${extra ? ' -- ' + extra : ''}`); failed++ }
}
const blank = (m: string) => m.replace(/[^\n]/g, ' ')
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/^\s*\/\/.*$/gm, blank)

const walk = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(d, e.name)
    return e.isDirectory() ? walk(p) : e.name === 'route.ts' ? [p] : []
  })

console.log('\nNO PUBLIC ROUTE SENDS MAIL ON EVERY REQUEST\n')

const routes = walk('app/api')
ok(routes.length > 15, 'there are API routes to read', `${routes.length}`)

type R = { name: string; src: string }
const sendsMail: R[] = []
for (const f of routes) {
  const src = stripComments(readFileSync(f, 'utf8'))
  if (!/export async function (POST|PUT|PATCH|GET)/.test(src)) continue
  if (!/sendMail\(/.test(src)) continue
  sendsMail.push({ name: f.replace(/\\/g, '/').replace('app/api/', '').replace('/route.ts', ''), src })
}
ok(sendsMail.length >= 5, 'and routes among them that send mail (anti-vacuous)', `${sendsMail.length}`)

/* Anything that proves the request is allowed to be here: a signed-in user, an
   admin check, a cron secret, or a verified Stripe signature. */
const AUTHED = /requireAdmin|requireTrainer|requireUser|getUser\(|CRON_SECRET|constructEvent\(|authorization/i
/* Or something that stops one request from becoming one email: a counted
   limit, or a check of what has already been sent. */
const THROTTLED = /applyLimitVerdict|rateLimit|alreadyAlerted|occurrenceKey|occurrence_key|claim\(|_alerted/

const publicSenders = sendsMail.filter((r) => !AUTHED.test(r.src))
ok(publicSenders.length >= 1, 'with public ones among them (anti-vacuous)', publicSenders.map((r) => r.name).join(', '))
for (const r of publicSenders) {
  ok(THROTTLED.test(r.src), `${r.name} cannot send one email per request`)
}

console.log('\nAND THE NEWSLETTER ALERT COLLAPSES\n')

const nl = stripComments(readFileSync('app/api/newsletter/route.ts', 'utf8'))

/* EVERY CHECK BELOW READS STRUCTURE, NOT THE PRESENCE OF A WORD.

   The first version of this file checked that strings like
   'newsletter_kit_failed' and 'alreadyAlerted' appeared somewhere in the
   route. Five mutations walked straight through it, because every one of
   those strings appears in TWO roles -- once in the insert that writes the
   row and once in the query that counts it. Deleting the insert left the
   query, the word was still there, and the check passed on nothing. */

/** The body of each .insert({ ... }) call, so a write can be told from a read. */
const insertBodies = (src: string): string[] => {
  const out: string[] = []
  for (let i = src.indexOf('.insert('); i !== -1; i = src.indexOf('.insert(', i + 1)) {
    let depth = 0
    for (let j = i + '.insert'.length; j < src.length; j++) {
      if (src[j] === '(') depth++
      else if (src[j] === ')') { depth--; if (depth === 0) { out.push(src.slice(i, j + 1)); break } }
    }
  }
  return out
}
const inserts = insertBodies(nl)
ok(inserts.length >= 2, 'the newsletter writes to the ops log (anti-vacuous)', `${inserts.length} inserts`)
ok(
  inserts.some((b) => b.includes('newsletter_kit_failed')),
  'every failure is WRITTEN, not merely mentioned in a query',
)
ok(
  inserts.some((b) => b.includes('newsletter_kit_alerted')),
  'and the alert records itself, so the next request can see it',
)

/* The window is read as a number and judged, rather than matched against the
   literal that happens to be there today -- two hours is a real choice and
   must not fail, while no window at all must. */
const windowMs = Number((nl.match(/Date\.now\(\) - ([\d_]+)/)?.[1] ?? '0').replace(/_/g, ''))
ok(windowMs >= 60_000 && windowMs <= 86_400_000, 'the quiet period is a sane length', `${windowMs} ms`)
const windowVar = nl.match(/const (\w+) = new Date\(Date\.now\(\) - [\d_]+\)/)?.[1]
ok(!!windowVar, 'and it is held in a variable the queries can use', windowVar)
const gteCalls = Array.from(nl.matchAll(/\.gte\('created_at', ([^)]+)\)/g)).map((m) => m[1].trim())
ok(gteCalls.length >= 2, 'both counts are time-bounded (anti-vacuous)', gteCalls.join(' | '))
ok(
  gteCalls.length > 0 && gteCalls.every((a) => a === windowVar),
  'and BOTH use that window, so neither can quietly look back forever',
  gteCalls.join(' | '),
)

/* The early return has to be the one guarded by the flag. Checking that the
   flag and a success return both exist somewhere passed a mutation that
   deleted the guard, because the function's final return matched. */
const guard = nl.match(/if \(alreadyAlerted\) \{[\s\S]{0,160}?\}/)
ok(!!guard, 'there is an if (alreadyAlerted) block')
ok(!!guard && /return\b/.test(guard[0]), 'and it returns, so a told coach is not told again', guard ? guard[0].replace(/\s+/g, ' ') : '')

/* supabase-js returns its errors rather than throwing, so a try/catch around
   these reads would catch nothing and a failed read would look like zero --
   which would stop the alert forever. */
ok(/recorded\.error/.test(nl), 'the insert result is checked, not assumed')
ok(/alerts\.error \|\| fails\.error/.test(nl), 'and so are both counts')
const unreadable = nl.slice(nl.indexOf('alerts.error || fails.error'))
ok(
  /alreadyAlerted = false/.test(unreadable.slice(0, 400)),
  'and when the history cannot be read it sends rather than going quiet',
)

/* One email standing for forty has to say so. */
ok(/failuresThisHour/.test(nl), 'the alert counts the signups it covers')
ok(
  (nl.match(/failuresThisHour === 1/g) ?? []).length >= 2,
  'and reads differently for one than for many, in the subject and the body',
)
console.log(failed === 0 ? `\nAll ${passed} checks passed.` : `\n${failed} CHECKS FAILED`)
process.exit(failed === 0 ? 0 : 1)
