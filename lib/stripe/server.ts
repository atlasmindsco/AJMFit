import Stripe from 'stripe'

/**
 * Server-side Stripe client. SERVER-ONLY, never import into a 'use client'
 * file. Uses the SDK's pinned API version.
 *
 * BUILT ON FIRST USE, NOT ON IMPORT.
 *
 * This was `new Stripe(process.env.STRIPE_SECRET_KEY!)` at module scope. The
 * SDK throws "Neither apiKey nor config.authenticator provided" the moment it
 * is constructed without a key, and Next runs module scope while collecting
 * page data — so with no key in the environment the whole build fails on
 * whichever route importing this file happens to be collected first. Local
 * builds broke exactly that way once STRIPE_SECRET_KEY was emptied out of
 * .env.local for the move to test keys, and the message named an unrelated
 * invite route, which is not where anybody would look.
 *
 * It also defeated the one thing a caller might reasonably do about it: a
 * route that checks `process.env.STRIPE_SECRET_KEY` before calling Stripe
 * never reaches its own check, because the import threw first.
 *
 * The proxy keeps every call site identical — `stripe.subscriptions.list(...)`
 * still reads the same — and moves the error to the first actual use, where a
 * caller can catch it and say which figure is missing and why.
 */
let client: Stripe | null = null

function real(): Stripe {
  if (!client) client = new Stripe(process.env.STRIPE_SECRET_KEY!)
  return client
}

/** True when a key is configured. Check this before reaching for `stripe`. */
export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY)
}

export const stripe = new Proxy({} as Stripe, {
  get(_target, prop, receiver) {
    return Reflect.get(real(), prop, receiver)
  },
  set(_target, prop, value, receiver) {
    return Reflect.set(real(), prop, value, receiver)
  },
  has(_target, prop) {
    return Reflect.has(real(), prop)
  },
})
