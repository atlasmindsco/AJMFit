/** Checks each live subscription for discounts (ZEROOUT) + identifies customers. */
import { readFileSync } from 'node:fs'
import Stripe from 'stripe'
const env = {}
for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split('\n')) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim()
}
const stripe = new Stripe(env.STRIPE_SECRET_KEY)
const subs = await stripe.subscriptions.list({ limit: 100, status: 'all', expand: ['data.customer', 'data.discounts.source.coupon'] })
for (const s of subs.data) {
  const cust = typeof s.customer === 'object' ? s.customer : { email: s.customer }
  const disc = (s.discounts ?? [])
    .map((d) => {
      /* Stripe SDK 22 moved the coupon to discount.source.coupon. This read
         d.coupon, which is undefined there, so a script written to find the
         revenue leak printed a raw object for every subscription and named
         no coupon at all — on an account where all of them carry a 100%-off
         forever coupon. */
      const c = typeof d === 'object' && d && typeof d.source?.coupon === 'object' ? d.source.coupon : null
      return c
        ? `${c.name ?? c.id} (${c.percent_off}% off, duration=${c.duration})`
        : `unexpanded discount ${typeof d === 'object' ? d?.id : d}`
    })
    .join('; ')
  console.log(`${s.id} | ${s.status} | ${cust.email} | trial_end=${s.trial_end ? new Date(s.trial_end * 1000).toISOString().slice(0, 10) : '-'} | discount: ${disc || 'NONE'}`)
}
const invoices = await stripe.invoices.list({ limit: 10 })
console.log('\nInvoices:')
for (const inv of invoices.data) {
  console.log(`  ${inv.id} | ${inv.status} | total $${(inv.total / 100).toFixed(2)} | paid $${(inv.amount_paid / 100).toFixed(2)} | ${inv.customer_email}`)
}
process.exit(0)
