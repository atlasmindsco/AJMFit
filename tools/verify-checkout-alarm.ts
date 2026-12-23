/**
 * When the app stops hearing how checkouts ended, the digest must say so.
 *
 * MEASURED 23 December 2026, in production:
 *
 *   120  buy-button clicks recorded since 16 November
 *   109  of them from real browsers (79 desktop, 30 mobile), 51 with a
 *        referer of ajmfit.com — somebody on the site, clicking through
 *   113  sessions older than 48 hours still marked 'open'
 *    63  created after recordOutcome shipped on 13 December
 *     0  rows where outcome_at has EVER been written
 *
 * A Stripe checkout session expires within 24 hours, and the webhook marks
 * every one 'paid' or 'expired'. A row still 'open' two days later is not a
 * customer who hesitated — it is an outcome that never came back. Ten days,
 * sixty-three sessions, not one recorded.
 *
 * WHAT THIS DOES AND DOES NOT CLAIM. It does not claim anybody was charged
 * and lost, and this check must never be written as though it does: an
 * abandoned cart and a broken webhook both leave an open row, and only Stripe
 * can tell them apart. What it does claim is narrower and certain — the app
 * has no idea, and until 23 December it had no way to notice that it had no
 * idea. It recorded a hundred clicks and never once asked why none of them
 * ever resolved.
 *
 * The fix is Anthony's and lives in the Stripe dashboard, not in this repo.
 * What belongs here is the alarm.
 */

import { readFileSync } from 'node:fs'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : `  — ${extra}`}`)
  if (!cond) failed++
}

const src = readFileSync('app/api/cron/digest/route.ts', 'utf8')
const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

console.log('\nThe digest notices when checkout outcomes stop arriving\n')

ok(/staleCheckoutRows/.test(code), 'the stale-checkout list exists (anti-vacuous)')
ok(
  /\.from\('checkout_attempts'\)/.test(code),
  'the digest actually reads checkout_attempts',
)
ok(/\.eq\('outcome', 'open'\)/.test(code), "only sessions still 'open' count")
ok(
  /\.eq\('looks_like_bot', false\)/.test(code),
  'crawlers are excluded — a bot hitting the link is not a lost sale',
)
ok(
  /48 \* 3600 \* 1000/.test(code),
  'a 48h floor, comfortably past the 24h Stripe expiry, so a live session never trips it',
)
ok(
  /staleCheckoutRows\.length &&/.test(code) || /!staleCheckoutRows\.length/.test(code),
  'it is part of the "is anything waiting" guard',
)
ok(
  /buy \$\{staleCheckoutRows\.length === 1 \? 'click' : 'clicks'\} with no result recorded/.test(code),
  'it reaches the SUBJECT line',
)
ok(
  /section\('Checkout needs a look', checkoutRows\)/.test(code),
  'and the body explains it',
)

/* Written for a non-developer. "Webhook" in the subject or body copy is the
   failure mode here: an alert he cannot act on is the same as no alert. */
const body = code.slice(code.indexOf('const checkoutRows'), code.indexOf('const messageRows'))
ok(body.length > 200, 'the body copy was found to check', `got ${body.length} chars`)
/* "Webhooks" is allowed in exactly one place: the name of the menu he has to
   click in Stripe. That is a signpost, not jargon, and removing it would make
   the alert harder to act on. Anywhere else the word is an explanation he
   cannot use. The first version of this check banned it outright and failed on
   the signpost -- the rule was too blunt, not the copy. */
const explanation = body.split('Developers → Webhooks').join('')
ok(!/webhook/i.test(explanation), 'the body never EXPLAINS anything in terms of webhooks')
ok(/Developers → Webhooks/.test(body), 'but it does name the Stripe menu to click')
ok(
  /Stripe dashboard/.test(body),
  'it says where to look',
)
/* The honest hedge. This must not become "you lost N sales". */
ok(
  /does not by itself mean/.test(body),
  'it does NOT claim anyone was charged or lost',
)

/* The webhook still has to be the thing that records outcomes. */
const hook = readFileSync('app/api/stripe/webhook/route.ts', 'utf8')
ok(
  /recordOutcome\(/.test(hook) && /'checkout\.session\.expired'/.test(hook),
  'the webhook still records expiry, which is what the alarm watches for',
)

console.log(failed === 0 ? `\nAll 14 checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
