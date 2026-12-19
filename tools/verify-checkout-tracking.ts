/* WHAT HAPPENED AFTER SOMEBODY CLICKED BUY
 *
 * checkout_attempts has logged every click since 15 Nov 2026 and kept the
 * Stripe session id "so outcomes can be joined later". Nothing joined it for
 * thirteen months, because the only thing that could needed a live secret key.
 * On 13 Dec 2026 the webhook started writing the outcome down instead.
 *
 * THE RULE THIS FILE EXISTS TO DEFEND, and it is not a conversion rate:
 *
 *   a click whose outcome was never recorded is NOT an abandonment.
 *
 * 62 rows predate the recording. Counting them as losses would turn a gap in
 * our own instrumentation into a damning statistic about Anthony's checkout,
 * and it would read as evidence. The brief forbids exactly that twice -- "use
 * actual data, clearly distinguish estimates from measured results" and "do
 * not treat missing data as evidence of poor adherence" -- and the same
 * principle is already written down in tools/ops/outcome-report.mjs: a zero is
 * a fact about a client, an uncollected outcome is a fact about the app.
 *
 * Most of this runs the real functions over synthetic rows. The checks that
 * can only read source are marked, and they are the minority on purpose: this
 * project has had three checks pass against text while the behaviour they
 * named was broken.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-checkout-tracking.ts
 */
import { readFileSync } from 'node:fs'
import {
  summarize,
  verdict,
  tierFromFlow,
  plainSentence,
  suspiciousPlans,
  SESSION_LIFETIME_MS,
  SUSPICIOUS_AFTER,
  OUTCOMES_RECORDED_FROM,
  type CheckoutAttemptRow,
} from '@/lib/checkout-funnel'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

/* A fixed "now" well after the cutoff, so nothing here depends on the day the
   suite is run. A test whose answer changes in January is not a test. */
const NOW = new Date('2027-03-01T12:00:00.000Z').getTime()
const CUTOFF = new Date(OUTCOMES_RECORDED_FROM).getTime()
const at = (ms: number) => new Date(ms).toISOString()

const row = (over: Partial<CheckoutAttemptRow> = {}): CheckoutAttemptRow => ({
  created_at: at(NOW - 60_000),
  flow: 'blueprint_direct',
  looks_like_bot: false,
  outcome: 'open',
  ...over,
})

console.log('\nWHAT A SINGLE CLICK MEANS\n')

ok(verdict(row({ outcome: 'paid' }), NOW) === 'paid', 'Stripe said completed, so they paid')
ok(
  verdict(row({ outcome: 'paid', created_at: at(CUTOFF - 90 * 86400000) }), NOW) === 'paid',
  'and a paid row from before the cutoff still counts as paid',
  'a recorded sale must never be downgraded to "unknown" by its age',
)
ok(verdict(row({ outcome: 'expired' }), NOW) === 'gone', 'Stripe said expired, so they left')

ok(
  verdict(row({ created_at: at(NOW - 60_000) }), NOW) === 'in_flight',
  'open and a minute old: still deciding, not a loss',
  'counting live sessions as losses makes abandonment depend on the hour the page is read',
)
ok(
  verdict(row({ created_at: at(NOW - SESSION_LIFETIME_MS - 1000) }), NOW) === 'gone',
  'open and over 24 hours old: gone, because Stripe will have expired it',
)
ok(
  verdict(row({ created_at: at(NOW - SESSION_LIFETIME_MS + 60_000) }), NOW) === 'in_flight',
  'and the boundary is 24 hours, not 23',
)

console.log('\nTHE RULE: AN UNRECORDED OUTCOME IS NOT AN ABANDONMENT\n')

const old = row({ created_at: at(CUTOFF - 86400000) })
ok(verdict(old, NOW) === 'unknown', 'a click from before anything was recorded is "unknown"')
ok(verdict(old, NOW) !== 'gone', 'and specifically NOT counted as having left', 'this is the whole point of the file')

const mixed = summarize(
  [
    row({ created_at: at(CUTOFF - 10 * 86400000) }),
    row({ created_at: at(CUTOFF - 9 * 86400000) }),
    row({ created_at: at(CUTOFF - 8 * 86400000) }),
    row({ outcome: 'paid' }),
    row({ created_at: at(NOW - SESSION_LIFETIME_MS - 1) }),
  ],
  NOW,
)
ok(mixed.unknown === 3, 'the three pre-cutoff clicks are counted as unknown', `got ${mixed.unknown}`)
ok(mixed.gone === 1, 'and only the one genuine expiry counts as gone', `got ${mixed.gone}`)
ok(mixed.paid === 1, 'the sale is counted', `got ${mixed.paid}`)
ok(
  mixed.paid + mixed.gone + mixed.inFlight + mixed.unknown === mixed.people,
  'every click lands in exactly one bucket',
  `${mixed.paid}+${mixed.gone}+${mixed.inFlight}+${mixed.unknown} ≠ ${mixed.people}`,
)

console.log('\nROBOTS ARE COUNTED, NEVER JUDGED\n')

const withBots = summarize(
  [row(), row({ looks_like_bot: true }), row({ looks_like_bot: true, outcome: 'expired' })],
  NOW,
)
ok(withBots.clicks === 3, 'every click is in the headline total', `got ${withBots.clicks}`)
ok(withBots.bots === 2, 'the robots are named', `got ${withBots.bots}`)
ok(withBots.people === 1, 'and left out of the number that matters', `got ${withBots.people}`)
ok(
  withBots.gone === 0,
  'a crawler that let a session expire is not a lost customer',
  'this is how "92% of checkout abandons" became a number nobody could act on',
)

console.log('\nWHICH PLAN THEY WERE TRYING TO BUY\n')

ok(tierFromFlow('momentum_direct') === 'momentum', 'momentum_direct is The Momentum')
ok(tierFromFlow('blueprint_direct') === 'blueprint', 'blueprint_direct is The Blueprint')
ok(
  tierFromFlow('something_else') === null,
  'an unrecognised flow returns null rather than guessing',
  'a silent default would file a new plan under Blueprint and hide it',
)

const perPlan = summarize(
  [
    row({ flow: 'momentum_direct', outcome: 'expired' }),
    row({ flow: 'momentum_direct', outcome: 'expired' }),
    row({ flow: 'blueprint_direct', outcome: 'paid' }),
  ],
  NOW,
)
ok(perPlan.byPlan.length === 2, 'the plans are reported separately', `got ${perPlan.byPlan.length}`)
ok(
  perPlan.byPlan[0].people >= perPlan.byPlan[perPlan.byPlan.length - 1].people,
  'most-attempted first',
)
const mom = perPlan.byPlan.find((p) => p.tier === 'momentum')
ok(mom?.gone === 2 && mom?.paid === 0, 'and each plan carries its own tally', JSON.stringify(mom))

console.log('\nTHE SENTENCE THE COACH ACTUALLY READS\n')

ok(plainSentence(summarize([], NOW), 30) === null, 'no clicks means no card at all, not a row of zeroes')
ok(
  plainSentence(summarize([row({ looks_like_bot: true })], NOW), 30) === null,
  'and robots alone do not earn a card either',
)

const onlyUnknown = plainSentence(summarize([old, old, old], NOW), 30) ?? ''
ok(/never recorded/.test(onlyUnknown), 'when nothing can be judged it says so', onlyUnknown)
ok(
  !/nobody bought/i.test(onlyUnknown),
  'and does NOT say nobody bought',
  `"${onlyUnknown}" — a lie told with a true number`,
)

const onlyLive = plainSentence(summarize([row(), row()], NOW), 30) ?? ''
ok(/still deciding/.test(onlyLive), 'everybody mid-purchase reads as still deciding', onlyLive)
ok(!/nobody bought/i.test(onlyLive), 'and not as a failure', onlyLive)

const realLoss = plainSentence(
  summarize([row({ outcome: 'expired' }), row({ outcome: 'expired' })], NOW),
  30,
) ?? ''
ok(/[Nn]obody bought/.test(realLoss), 'two real expiries and no sale does say nobody bought', realLoss)

const oneSale = plainSentence(summarize([row({ outcome: 'paid' }), row({ outcome: 'expired' })], NOW), 30) ?? ''
ok(/1 bought/.test(oneSale), 'one sale is reported as one', oneSale)
ok(!/ and .* and /.test(oneSale), 'and the sentence does not run two "and"s together', oneSale)

/* The sentence must never claim more people than it judged. It counts the
   judgeable ones; if that ever drifts back to counting everybody, a month of
   unrecorded clicks would be announced as a month of refusals. */
const skewed = summarize([old, old, old, old, row({ outcome: 'paid' })], NOW)
const skewedText = plainSentence(skewed, 30) ?? ''
ok(
  !/5 people/.test(skewedText),
  'and never counts unrecorded clicks among the people it judged',
  `"${skewedText}" — 4 of those 5 have no outcome`,
)

console.log('\nTHE SHAPE OF A BROKEN CHECKOUT\n')

const nearly = summarize(
  Array.from({ length: SUSPICIOUS_AFTER - 1 }, () => row({ flow: 'momentum_direct', outcome: 'expired' })),
  NOW,
)
ok(suspiciousPlans(nearly).length === 0, `${SUSPICIOUS_AFTER - 1} refusals is not yet worth interrupting him`)

const enough = summarize(
  Array.from({ length: SUSPICIOUS_AFTER }, () => row({ flow: 'momentum_direct', outcome: 'expired' })),
  NOW,
)
ok(suspiciousPlans(enough)[0]?.tier === 'momentum', `${SUSPICIOUS_AFTER} is`, 'nothing flagged')

const soldOne = summarize(
  [
    ...Array.from({ length: SUSPICIOUS_AFTER + 5 }, () => row({ flow: 'momentum_direct', outcome: 'expired' })),
    row({ flow: 'momentum_direct', outcome: 'paid' }),
  ],
  NOW,
)
ok(
  suspiciousPlans(soldOne).length === 0,
  'a plan that has sold even once is not flagged as broken',
  'it cannot be unreachable if somebody reached it',
)

const allUnknown = summarize(
  Array.from({ length: 20 }, () => row({ flow: 'momentum_direct', created_at: at(CUTOFF - 86400000) })),
  NOW,
)
ok(
  suspiciousPlans(allUnknown).length === 0,
  'and 20 clicks with no recorded outcome raise no alarm at all',
  'an alarm built on missing data is how you get told a working checkout is broken',
)

console.log('\nTHE WIRING (source, because a webhook cannot be called from here)\n')

const webhook = read('app/api/stripe/webhook/route.ts')
ok(/async function recordOutcome\(/.test(webhook), 'the webhook has something that records an outcome')
ok(
  /case 'checkout\.session\.completed'[\s\S]{0,400}?recordOutcome\(session\.id, 'paid'\)/.test(webhook),
  'a completed session is recorded as paid',
)
ok(
  /case 'checkout\.session\.expired'[\s\S]{0,200}?recordOutcome\([\s\S]{0,120}?'expired'\)/.test(webhook),
  'an expired session is recorded as expired',
  'without this case abandonment is invisible, which is the state this fixed',
)
ok(
  /\.eq\('outcome', 'open'\)/.test(webhook),
  "and neither write can overwrite a decided row",
  'Stripe redelivers events; a late expiry must not undo a sale',
)
ok(
  /recordOutcome[\s\S]{0,1400}?try \{[\s\S]{0,600}?\} catch/.test(webhook),
  'recording is wrapped in try/catch',
  'a failed webhook is retried, and a retry re-runs account creation and the invite email',
)

const hook = read('scripts/create-webhook.mjs')
ok(/'checkout\.session\.expired'/.test(hook), 'the endpoint script asks Stripe for the expiry event')
ok(
  /webhookEndpoints\.update\(/.test(hook),
  'and it UPDATES an endpoint that already exists',
  'it used to print "already exists" and exit, so adding an event here changed nothing live',
)
ok(/--confirm/.test(hook), 'and it will not change the live endpoint without --confirm')

const migration = read('supabase/migrations/20261213_checkout_outcomes.sql')
ok(/add column if not exists outcome text/.test(migration), 'the column exists in a migration')
ok(
  /check \(outcome in \('open', 'paid', 'expired'\)\)/.test(migration),
  'and only the three real answers can be stored',
)
ok(/default 'open'/.test(migration), "with 'open' as the default, not a guess at abandonment")

const route = read('app/api/admin/checkout-funnel/route.ts')
/* The shared guard, not its text. This read /role !== 'trainer'/ -- the
   mistake tools/verify-api-auth.ts now exists to stop, since that literal
   survives the one-character change that opens the route to every signed-in
   client. The guard's behaviour is proved by calling it there; what matters
   here is that this route is one of the callers. */
ok(/if \(!isTrainer\(user, role\)\)/.test(route), 'the funnel route is gated by the shared guard')
ok(/status: 403/.test(route), 'and refuses everybody else')
ok(
  !/user_agent|referer/.test(route.split('return NextResponse.json({ days')[0].split('.select(')[1] ?? ''),
  "and does not ship visitors' browser strings to the browser",
)
ok(/status: 500/.test(route), 'a failed read says so instead of posing as an empty funnel')

const dash = read('app/luffy/page.tsx')
ok(/plainSentence\(funnel, 30\)/.test(dash), 'the dashboard prints the plain sentence')
ok(/funnel\.unknown > 0 &&/.test(dash), 'and says how many clicks have no result saved')
ok(/suspiciousPlans\(funnel\)/.test(dash), 'and flags a plan nobody manages to buy')
ok(
  /funnel && funnel\.people > 0 &&/.test(dash),
  'and leaves the card out entirely when nobody clicked',
)

console.log('\nTHE BUG THAT MADE A MISSING KEY LOOK LIKE AN ANSWER\n')

/* The old regex was /^\s*STRIPE_SECRET_KEY\s*=\s*(.+)$/m. On a file whose key
   line is empty, \s* swallows the newline and (.+) captures the next line --
   here a comment reading "# LIVE KEY, no longer used by this machine". Stripe
   was then built with that sentence, every lookup failed on authentication,
   and the script reported "62 could not be read (deleted, or from another
   Stripe account)". Reproduced rather than described: */
const trap = 'STRIPE_SECRET_KEY=\n# LIVE KEY, no longer used by this machine\n'
const oldWay = /^\s*STRIPE_SECRET_KEY\s*=\s*(.+)$/m.exec(trap)?.[1]
ok(
  oldWay === '# LIVE KEY, no longer used by this machine',
  'the old regex really does read the comment as the key',
  `got ${JSON.stringify(oldWay)} — if this fails the reproduction is wrong, not the fix`,
)
const newWay = (() => {
  let k: string | undefined
  for (const line of trap.split(/\r?\n/)) {
    const m = /^[ \t]*STRIPE_SECRET_KEY[ \t]*=[ \t]*(.*)$/.exec(line)
    if (m && m[1].trim()) k = m[1].trim()
  }
  return k
})()
ok(newWay === undefined, 'and the line-by-line version correctly finds nothing')

const reconcile = read('tools/ops/reconcile-checkout-outcomes.mjs')
ok(
  /split\(\/\\r\?\\n\/\)/.test(reconcile),
  'the reconcile script splits the env file into lines first',
)
ok(
  /\[ \\t\]\*STRIPE_SECRET_KEY/.test(reconcile),
  'and matches with horizontal whitespace only, so no newline can be swallowed',
)

/* Repo-wide, because the broken regex was COPIED into the reconcile script
   from the old report -- a bug that spreads by copy-paste is worth a guard
   that looks everywhere rather than at the one file that had it.
   `$/m.exec(` is the signature: a multiline regex being run against a whole
   file. Matching that rather than the pattern's text keeps the comment in
   reconcile-checkout-outcomes.mjs, which quotes the old regex on purpose,
   from failing its own fix. */
const sources = [
  'tools/ops/reconcile-checkout-outcomes.mjs',
  'tools/ops/checkout-funnel-report.ts',
  'tools/ops/apply-migration.mjs',
  'scripts/create-webhook.mjs',
]
for (const path of sources) {
  const src = read(path)
  ok(
    !/\$\/m\.exec\(/.test(src),
    `${path} does not run a multiline regex over the whole env file`,
    'that is the shape that reads the next line as the value',
  )
}
ok(/\^sk_\(live\|test\)_/.test(reconcile), 'and refuses a value that is not a Stripe key')
ok(/requireConfirm\(/.test(reconcile), 'and is a dry run unless --confirm')

const report = read('tools/ops/checkout-funnel-report.ts')
ok(
  !/stripe\.checkout\.sessions\.retrieve/.test(report),
  'the funnel report no longer needs Stripe at all',
  'needing a live key is why nobody ever ran it',
)
ok(/from '@\/lib\/checkout-funnel'/.test(report), 'and shares its judgement with the dashboard')

console.log(
  '\n(the webhook, the Stripe endpoint and the dashboard render are not exercised here —' +
    '\n the first two need Stripe to deliver an event, the third needs a trainer login)',
)
console.log(failed === 0 ? '\nAll checkout tracking checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
