/**
 * Fill in the outcome of the checkout clicks nobody recorded.
 *
 *   node tools/ops/reconcile-checkout-outcomes.mjs
 *   node tools/ops/reconcile-checkout-outcomes.mjs --confirm
 *   ... --days=120          how far back to look, default everything
 *
 * WHY THIS EXISTS AND WHY IT IS A ONE-OFF. From 15 Nov 2026 the app logged
 * every click on a buy button, kept the Stripe session id so the outcome
 * "could be joined later", and then never joined it. On 13 Dec 2026 the
 * webhook started writing the outcome down as Stripe reports it, which fixes
 * every click from that day on. This is for the 62 that came before: it asks
 * Stripe what happened to each one and writes the answer into the row.
 *
 * Until it runs, those rows read 'open' and both the dashboard and the funnel
 * report count them as "outcome never saved" rather than as abandonments,
 * which is the honest reading -- a sale among them is just as invisible as a
 * loss. Nothing is broken if this is never run. It just means the first month
 * of the funnel stays blank.
 *
 * WHAT IT DOES TO STRIPE: nothing. checkout.sessions.retrieve is a read. No
 * charge is created, no price changes, no subscription is touched, and a
 * session that has already expired cannot be revived by looking at it. The
 * only writes are to our own checkout_attempts rows.
 *
 * IT NEEDS A LIVE SECRET KEY, which is the reason the question went unanswered
 * for thirteen months -- the previous report needed one too. If the key is not
 * in .env.local this script says so and stops rather than half-working.
 *
 * Dry run unless --confirm, like every other script in here.
 */
import { readFileSync } from 'node:fs'
import Stripe from 'stripe'
import { supa, parseArgs, requireConfirm, logAction, fail } from './_lib.mjs'

const args = parseArgs()
const sb = supa()

/**
 * Read the key, LINE BY LINE, and insist it looks like a Stripe key.
 *
 * The regex this replaces was `/^\s*STRIPE_SECRET_KEY\s*=\s*(.+)$/m`, copied
 * from the report that used to live in checkout-funnel-report.mjs, and it was
 * wrong in a way that produced a convincing answer. `\s` matches a newline, so
 * against a file whose STRIPE_SECRET_KEY line is EMPTY -- which this machine's
 * is -- the `\s*` after the `=` swallowed the line break and `(.+)` captured
 * the next line, a comment reading "# LIVE KEY, no longer used by this
 * machine". Stripe was then constructed with that sentence as its secret,
 * every retrieve failed on authentication, and the script reported "62 could
 * not be read (deleted, or from another Stripe account)". A plausible finding,
 * entirely manufactured.
 *
 * So: split on newlines first, and require the sk_ prefix. A key that is
 * missing must look missing.
 */
let key
try {
  const raw = readFileSync(new URL('../../.env.local', import.meta.url), 'utf8')
  for (const line of raw.split(/\r?\n/)) {
    const m = /^[ \t]*STRIPE_SECRET_KEY[ \t]*=[ \t]*(.*)$/.exec(line)
    if (!m) continue
    const v = m[1].trim().replace(/^["']|["']$/g, '')
    if (v) key = v
  }
} catch {
  /* handled below */
}
if (key && !/^sk_(live|test)_/.test(key)) {
  fail(
    'STRIPE_SECRET_KEY in .env.local does not start with sk_live_ or sk_test_.\n' +
      '  Refusing to use it: a wrong key does not error, it just fails to find\n' +
      '  every session and looks exactly like a real answer.'
  )
}
if (!key) {
  fail(
    'STRIPE_SECRET_KEY is not set in .env.local, so Stripe cannot be asked what\n' +
      '  happened to these sessions. Nothing else can answer it: the outcome was\n' +
      '  never written down at the time. Add the key, or leave the old rows\n' +
      '  unscored — everything from 13 Dec 2026 onward is recorded either way.'
  )
}
/* Say which account this is about to read, without printing the key. A live
   key and a test key see completely different sessions, and reconciling live
   rows against a test account would mark every one of them unknown-then-gone. */
console.log(`\nStripe key: ${key.startsWith('sk_live') ? 'LIVE' : key.startsWith('sk_test') ? 'TEST' : 'unrecognised prefix'}`)
if (!key.startsWith('sk_live')) {
  console.log('  These rows came from the live site. A test key will not find their sessions.')
}
const stripe = new Stripe(key)

let q = sb
  .from('checkout_attempts')
  .select('id, stripe_session_id, created_at, flow, looks_like_bot, outcome')
  .eq('outcome', 'open')
  .not('stripe_session_id', 'is', null)
  .order('created_at', { ascending: true })
if (args.days) {
  q = q.gte('created_at', new Date(Date.now() - Number(args.days) * 86400000).toISOString())
}
const { data: rows, error } = await q
if (error) fail(error.message)

console.log(`\n${rows.length} clicks have no outcome saved.\n`)
if (!rows.length) {
  console.log('Nothing to reconcile.\n')
  process.exit(0)
}

/* Ask Stripe about each one first, print the tally, and only then write. An
   ops script that interleaves reads and writes cannot show you what it is
   about to do, which is the one thing a dry run is for. */
const plan = []
let unreadable = 0
for (const row of rows) {
  let status
  try {
    status = (await stripe.checkout.sessions.retrieve(row.stripe_session_id)).status
  } catch {
    unreadable++
    continue
  }
  /* Stripe's three: complete, expired, open. 'open' here means a session that
     is somehow still live, which for a row this old should not happen -- left
     alone rather than guessed at. */
  if (status === 'complete') plan.push({ id: row.id, outcome: 'paid' })
  else if (status === 'expired') plan.push({ id: row.id, outcome: 'expired' })
}

const paid = plan.filter((p) => p.outcome === 'paid').length
const expired = plan.filter((p) => p.outcome === 'expired').length
console.log(`  paid                ${String(paid).padStart(4)}`)
console.log(`  expired unpaid      ${String(expired).padStart(4)}`)
console.log(`  still open at Stripe${String(rows.length - plan.length - unreadable).padStart(4)}`)
console.log(`  could not be read   ${String(unreadable).padStart(4)}   (deleted, or from another Stripe account)`)

requireConfirm(args, `write ${plan.length} outcomes into checkout_attempts`)

let written = 0
for (const p of plan) {
  const { error: e } = await sb
    .from('checkout_attempts')
    .update({ outcome: p.outcome, outcome_at: new Date().toISOString() })
    /* Still guarded on 'open'. The webhook may have recorded one of these
       while this script was reading Stripe, and a live answer beats a
       reconciled one. */
    .eq('id', p.id)
    .eq('outcome', 'open')
  if (e) {
    console.error(`  ✖ ${p.id}: ${e.message}`)
    continue
  }
  written++
}

console.log(`\n✓ Wrote ${written} outcomes.\n`)

await logAction({
  action: 'reconcile_checkout_outcomes',
  target: 'checkout_attempts',
  summary: `Filled in ${written} checkout outcomes from Stripe (${paid} paid, ${expired} expired)`,
  detail: { examined: rows.length, unreadable, written },
})
