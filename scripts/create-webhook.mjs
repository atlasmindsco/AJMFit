/**
 * Creates the live Stripe webhook endpoint for production, or brings an
 * existing one's event list up to date. Run: node scripts/create-webhook.mjs
 *
 * WHY IT UPDATES AND NO LONGER JUST BAILS. This script used to print
 * "Endpoint already exists" and exit, which meant adding an event to EVENTS
 * below had no effect on the live account whatsoever. That is how
 * checkout.session.expired came to be missing: the endpoint was created in
 * August listening for four events, and the only way to change that was the
 * Stripe dashboard, which nobody did. An endpoint that silently ignores the
 * list in the repository is worse than no script, because the list reads like
 * the truth.
 *
 * Adding an event to an endpoint is additive and reversible. It cannot charge
 * anybody, cannot change a price, and cannot alter a subscription; Stripe
 * simply starts POSTing one more kind of notification to a URL that already
 * verifies signatures and ignores what it does not handle.
 */
import { readFileSync } from 'node:fs'
import Stripe from 'stripe'

const env = {}
for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
  if (m) env[m[1]] = m[2].trim()
}
if (!env.STRIPE_SECRET_KEY) {
  console.error('\n\u2716 STRIPE_SECRET_KEY is not set in .env.local, so this cannot talk to Stripe.\n')
  process.exit(1)
}
const stripe = new Stripe(env.STRIPE_SECRET_KEY)
const URL_ = 'https://ajmfit.com/api/stripe/webhook'
const EVENTS = [
  'checkout.session.completed',
  /* Nobody finished paying and Stripe closed the session. Without this the
     webhook hears every sale and nothing else, so abandonment is invisible --
     which is exactly the state the funnel was in until 13 Dec 2026. See
     app/api/stripe/webhook/route.ts and lib/checkout-funnel.ts. */
  'checkout.session.expired',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
]

const existing = (await stripe.webhookEndpoints.list({ limit: 100 })).data.find((w) => w.url === URL_)
if (existing) {
  const have = new Set(existing.enabled_events)
  const missing = EVENTS.filter((e) => !have.has(e))
  console.log(`Endpoint already exists: ${existing.id}`)
  console.log(`  listening for ${existing.enabled_events.length}: ${existing.enabled_events.join(', ')}`)
  if (!missing.length) {
    console.log('  nothing missing. No change made.')
    process.exit(0)
  }
  console.log(`  MISSING: ${missing.join(', ')}`)
  if (!process.argv.includes('--confirm')) {
    console.log('\nDRY RUN. Nothing was changed. Re-run with --confirm to add them.\n')
    process.exit(0)
  }
  /* Union, not replacement. Anything somebody added by hand in the dashboard
     stays: this script's list is what production needs, not an exhaustive
     claim about what nothing else may want. */
  const union = [...new Set([...existing.enabled_events, ...EVENTS])]
  const updated = await stripe.webhookEndpoints.update(existing.id, { enabled_events: union })
  console.log(`\n\u2713 Now listening for ${updated.enabled_events.length} events.`)
  console.log('  The signing secret is unchanged, so nothing needs redeploying.\n')
  process.exit(0)
}
const wh = await stripe.webhookEndpoints.create({ url: URL_, enabled_events: EVENTS })
console.log(`Created: ${wh.id}`)
console.log(`URL: ${wh.url}`)
console.log(`SIGNING SECRET: ${wh.secret}`)
process.exit(0)
