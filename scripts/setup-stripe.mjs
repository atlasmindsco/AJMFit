/**
 * Reconciles the AJM FIT Stripe catalog to the desired prices below. Run any
 * time pricing changes:  node scripts/setup-stripe.mjs
 *
 * For each tier/cycle: creates the price if missing, leaves it alone if the
 * amount matches, or (since Stripe prices are immutable) creates a new price and
 * moves the lookup_key onto it + archives the old one when the amount changed.
 * Tiers with `weekly: null` are monthly-only — any existing weekly is archived.
 *
 * Prices are addressed everywhere by lookup_key `<tier>_<cycle>`.
 */
import { readFileSync } from 'node:fs'
import Stripe from 'stripe'

const env = {}
for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
  if (m) env[m[1]] = m[2].trim()
}
const stripe = new Stripe(env.STRIPE_SECRET_KEY)

// amounts in cents; weekly: null => monthly-only
const TIERS = [
  { id: 'blueprint',       name: 'The Blueprint',       monthly: 1997,  weekly: null },
  /* $154, monthly only. The price the arithmetic chose: it is where a
     measured 25-minute written check-in clears $60 an hour. See
     lib/coaching-economics.ts.
     No weekly option on purpose. Weekly billing exists for the plans with
     live calls in them, where somebody might want to pause between blocks.
     This plan is one written check-in a week; a weekly bill for it is just
     four times the admin for the same service. */
  { id: 'momentum',        name: 'The Momentum',        monthly: 15400, weekly: null },
  /* $249, down from $397. Anthony's decision, 29 Nov 2026, taken against the
     recommendation and recorded as such: the work is identical at either
     price (4.4 hours a month), the client ceiling is identical (19), so the
     whole cut comes out of the hourly rate — $87.54 to $54.88. That makes it
     the weakest coached plan, paying less per hour than Momentum at $154
     while costing nearly twice the time. See lib/coaching-economics.ts.

     THE WEEKLY PRICE HAD TO MOVE WITH IT. The pricing page offers a
     monthly/weekly toggle, and $100 a week against $249 a month would have
     made weekly 74% dearer than monthly for the same thing. At $397 the
     pricing page derives weekly as monthly/4, so $63 keeps that rule true
     for every tier rather than making the page advertise one price and
     Stripe charge another.

     EXISTING SUBSCRIPTIONS ARE NOT AFFECTED by running this. Stripe prices
     are immutable: the script creates a new one, moves the lookup key, and
     archives the old. Anyone already on $397 stays on $397 until somebody
     deliberately migrates them. */
  { id: 'accelerator',     name: 'The Accelerator',     monthly: 24900, weekly: 6300 },
  { id: 'full-experience', name: 'The Full Experience', monthly: 69700, weekly: 17500 },
]

async function priceByLookup(key) {
  return (await stripe.prices.list({ lookup_keys: [key], limit: 1 })).data[0]
}

for (const tier of TIERS) {
  const products = await stripe.products.list({ limit: 100, active: true })
  let product = products.data.find((p) => p.metadata?.ajmfit_tier === tier.id)
  if (!product) {
    product = await stripe.products.create({ name: tier.name, metadata: { ajmfit_tier: tier.id } })
    console.log(`product created: ${tier.name} (${product.id})`)
  }

  for (const cycle of ['monthly', 'weekly']) {
    const lookup_key = `${tier.id}_${cycle}`
    const desired = cycle === 'monthly' ? tier.monthly : tier.weekly
    const existing = await priceByLookup(lookup_key)

    if (desired == null) {
      if (existing) {
        await stripe.prices.update(existing.id, { active: false })
        console.log(`  archived ${lookup_key} ($${existing.unit_amount / 100}) — monthly-only tier`)
      }
      continue
    }
    if (existing && existing.unit_amount === desired) {
      console.log(`  ok ${lookup_key} = $${desired / 100}`)
      continue
    }
    const price = await stripe.prices.create({
      product: product.id,
      currency: 'usd',
      unit_amount: desired,
      recurring: { interval: cycle === 'monthly' ? 'month' : 'week' },
      lookup_key,
      transfer_lookup_key: !!existing,
      metadata: { ajmfit_tier: tier.id, ajmfit_cycle: cycle },
    })
    if (existing) {
      await stripe.prices.update(existing.id, { active: false })
      console.log(`  updated ${lookup_key}: $${existing.unit_amount / 100} → $${desired / 100} (${price.id})`)
    } else {
      console.log(`  created ${lookup_key} = $${desired / 100} (${price.id})`)
    }
  }
}

console.log('Stripe catalog reconciled.')
process.exit(0)
