'use client'

import { TIER_PRICES, TIER_LABELS, TIERS_SELF_SERVE, weeklyCostOverAYear, type Tier as CatalogTier } from '@/lib/stripe/catalog'
import { TIER_EXPERIENCE } from '@/lib/tiers'
import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import Button from '@/components/ui/Button'

interface Tier {
  /** The catalogue id, so the checkout link and the self-serve rule agree. */
  id: CatalogTier
  selfServe: boolean
  name: string
  monthlyPrice: number
  tagline: string
  features: string[]
  featured?: boolean
  monthlyOnly?: boolean
}

const tiers: Tier[] = [
  {
    id: 'blueprint',
    selfServe: TIERS_SELF_SERVE.indexOf('blueprint') !== -1,
    name: 'The Blueprint',
    monthlyPrice: TIER_PRICES.blueprint.monthly,
    monthlyOnly: true,
    tagline: 'Self-guided. Full app access.',
    features: [
      'Full studio app, workouts, nutrition, programs library',
      'Photo food recognition + macro tracking',
      'Workout logging + PR tracking',
      'Chea AI assistant',
      'Community access',
      'M-F messaging access',
    ],
  },
  /*
   * The two coached tiers take their promises from TIER_EXPERIENCE, which is
   * the same list the client reads inside the app.
   *
   * They used to be written out here separately, and the two drifted badly.
   * This page sold "Form feedback via video review", which does not exist
   * anywhere in the product, and "Weekly 30-45 min video check-in", where the
   * app promises a written reply. It also sold "New plan every 30 days" against
   * 8-week blocks, and "Custom 3-4 day/week" against a library that runs 2 to 6.
   *
   * Selling what you do not deliver is a refund waiting to happen, and keeping
   * two hand-written lists in step is a promise nobody keeps. One list, used in
   * both places, cannot drift.
   */
  {
    id: 'momentum',
    selfServe: TIERS_SELF_SERVE.indexOf('momentum') !== -1,
    name: TIER_LABELS.momentum,
    monthlyPrice: TIER_PRICES.momentum.monthly,
    /* Monthly only, like Blueprint. One written check-in a week does not
       need a weekly bill — that is four times the admin for the same
       service, and Stripe has no weekly price for it. */
    monthlyOnly: true,
    tagline: TIER_EXPERIENCE.momentum.headline,
    features: TIER_EXPERIENCE.momentum.includes,
  },
  {
    id: 'accelerator',
    selfServe: TIERS_SELF_SERVE.indexOf('accelerator') !== -1,
    name: 'The Accelerator',
    monthlyPrice: TIER_PRICES.accelerator.monthly,
    tagline: TIER_EXPERIENCE.accelerator.headline,
    featured: true,
    features: ['Everything in The Blueprint', ...TIER_EXPERIENCE.accelerator.includes],
  },
  {
    id: 'full-experience',
    selfServe: TIERS_SELF_SERVE.indexOf('full-experience') !== -1,
    name: 'The Full Experience',
    monthlyPrice: TIER_PRICES['full-experience'].monthly,
    tagline: TIER_EXPERIENCE['full-experience'].headline,
    features: ['Everything in The Accelerator', ...TIER_EXPERIENCE['full-experience'].includes],
  },
]

/* The weekly price is READ, not derived.

   This was Math.ceil(monthly / 4), which gives 63 and 175 -- exactly the
   catalog's weekly prices, so the page showed the right figures by
   coincidence. Change a monthly price and the coincidence ends: the page
   would quote a weekly figure Stripe does not charge, and the customer
   would find out on their statement. verify-billing-honesty compares the
   two. */
function weeklyPriceOf(id: CatalogTier): number | null {
  return TIER_PRICES[id].weekly
}

const containerVariants = {
  hidden: {},
  visible: {
    transition: { staggerChildren: 0.15 },
  },
}

const cardVariants = {
  hidden: { opacity: 0, y: 50 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.7, ease: [0.22, 1, 0.36, 1] },
  },
}

export default function Pricing() {
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'weekly'>('monthly')

  return (
    <section className="py-28 md:py-36 relative bg-white">
      <div className="max-w-7xl mx-auto px-6 lg:px-8">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-80px' }}
          transition={{ duration: 0.6 }}
          /* A scanning section, so the header is left-aligned over the
             cards it introduces. The rule is in tools/verify-alignment.ts. */
          className="mb-20 max-w-3xl"
        >
          <span className="font-display font-semibold text-sm uppercase tracking-[0.3em] text-brand-bluefill">
            Invest In Yourself
          </span>
          <h2 className="font-display font-extrabold text-4xl md:text-6xl uppercase tracking-[-0.02em] mt-4 text-brand-navy">
            Choose Your
            <br />
            <span className="text-brand-orangefill">Level</span>
          </h2>
        </motion.div>

        {/* Payment Plan Toggle */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-40px' }}
          transition={{ duration: 0.5, delay: 0.1 }}
          className="mb-14 flex flex-col items-start"
        >
          <p className="font-display font-semibold text-xs uppercase tracking-[0.25em] text-brand-slate mb-5">
            Payment Plans Available
          </p>
          <div className="relative inline-flex items-center bg-brand-offwhite rounded-control border border-brand-navy/[0.08] p-1">
            {/* Sliding indicator */}
            <motion.div
              className="absolute top-1 bottom-1 rounded-control bg-brand-navy"
              layout
              transition={{ type: 'spring', stiffness: 400, damping: 30 }}
              style={{
                left: billingCycle === 'monthly' ? 4 : '50%',
                width: 'calc(50% - 4px)',
              }}
            />
            <button
              onClick={() => setBillingCycle('monthly')}
              className={`relative z-10 px-7 py-3 font-display font-bold text-sm uppercase tracking-[0.12em] transition-colors duration-200 ${
                billingCycle === 'monthly' ? 'text-white' : 'text-brand-navy'
              }`}
            >
              Monthly
            </button>
            <button
              onClick={() => setBillingCycle('weekly')}
              className={`relative z-10 px-7 py-3 font-display font-bold text-sm uppercase tracking-[0.12em] transition-colors duration-200 ${
                billingCycle === 'weekly' ? 'text-white' : 'text-brand-navy'
              }`}
            >
              Weekly
            </button>
          </div>
          <p className="mt-4 text-xs font-body text-brand-slate">
            {billingCycle === 'weekly'
              ? 'Billed weekly. Smaller payments, but more over a year than paying monthly \u2014 each plan shows the difference.'
              : 'Billed once per month at the start of each cycle'}
          </p>
          <p className="mt-3 font-display font-bold text-sm uppercase tracking-[0.1em] text-brand-navy">
            Every plan starts with a free 7-day trial, no commitment required.
          </p>
        </motion.div>

        <motion.div
          variants={containerVariants}
          initial="hidden"
          whileInView="visible"
          viewport={{ once: true, margin: '-60px' }}
          className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-4 gap-6 items-stretch"
        >
          {tiers.map((tier) => {
            const isMonthly = tier.monthlyOnly || billingCycle === 'monthly'
            const weekly = weeklyPriceOf(tier.id as CatalogTier)
            const displayPrice = isMonthly ? tier.monthlyPrice : weekly ?? tier.monthlyPrice
            /* What paying weekly actually costs over a year. Stated on the card,
               because it is the one number a weekly buyer cannot work out from
               the price in front of them. */
            const weeklyTruth = isMonthly ? null : weeklyCostOverAYear(tier.id as CatalogTier)

            return (
              <motion.div
                key={tier.name}
                variants={cardVariants}
                className={`relative flex flex-col rounded-control overflow-hidden ${
                  tier.featured
                    ? 'bg-brand-navy text-white lg:scale-105 shadow-[0_8px_60px_rgba(27,45,80,0.2)]'
                    : 'bg-brand-offwhite border border-brand-navy/[0.08] text-brand-navy'
                }`}
              >
                {/* A "MOST POPULAR" ribbon used to sit here, on The Accelerator.
                    Nothing measured said it was: Momentum has never been sold at
                    all, so there was no ranking to be most of. It was a claim
                    about customers, made without customers. The card keeps its
                    visual emphasis, which is a design decision and not a factual
                    claim. To put a badge back, give it something true. */}
                {/* Measured again 19 Dec 2026: The Accelerator has zero active
                    subscriptions and The Blueprint has all 18. Two more copies of
                    this ribbon were still live on /work-with-me and in the intake
                    form and have now gone the same way. */}

                <div className="p-8 md:p-10 flex flex-col flex-1">
                  <h3
                    className={`font-display font-bold text-lg uppercase tracking-wide ${
                      tier.featured ? 'text-brand-orange' : 'text-brand-bluefill'
                    }`}
                  >
                    {tier.name}
                  </h3>

                  <div className="mt-4 flex items-baseline gap-1">
                    <AnimatePresence mode="wait">
                      <motion.span
                        key={`${tier.name}-${isMonthly ? 'm' : 'w'}`}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -12 }}
                        transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
                        className={`font-display font-extrabold text-5xl tracking-tight ${
                          tier.featured ? 'text-white' : 'text-brand-navy'
                        }`}
                      >
                        ${displayPrice}
                      </motion.span>
                    </AnimatePresence>
                    <span
                      className={`text-sm font-body ${
                        tier.featured ? 'text-white/50' : 'text-brand-slate'
                      }`}
                    >
                      /{isMonthly ? 'month' : 'week'}
                    </span>
                  </div>

                  {/* The yearly cost of paying weekly, in full. A weekly buyer sees a
                      smaller number and has no way to tell it is the dearer option;
                      the page previously called it "easier on the wallet", which made
                      that worse. Figures come from the catalog, so they cannot drift
                      away from what Stripe charges. */}
                  {weeklyTruth && (
                    <p
                      className={`mt-2 text-xs font-body ${
                        tier.featured ? 'text-white/70' : 'text-brand-slate'
                      }`}
                    >
                      About ${weeklyTruth.perMonthAverage.toFixed(2)} a month over a year —{' '}
                      ${weeklyTruth.yearlyExtraVsMonthly} more than paying monthly.
                    </p>
                  )}

                  <p
                    className={`mt-3 text-sm font-body ${
                      tier.featured ? 'text-white/60' : 'text-brand-slate'
                    }`}
                  >
                    {tier.tagline}
                  </p>

                  <div
                    className={`mt-8 h-px ${
                      tier.featured ? 'bg-white/10' : 'bg-brand-navy/10'
                    }`}
                  />

                  <ul className="mt-8 flex flex-col gap-4 flex-1">
                    {tier.features.map((feature, i) => (
                      <li key={i} className="flex items-start gap-3">
                        <span className="mt-1 shrink-0 text-xs text-brand-orange">
                          ◆
                        </span>
                        <span
                          className={`text-sm font-body leading-relaxed ${
                            tier.featured ? 'text-white/70' : 'text-brand-slate'
                          }`}
                        >
                          {feature}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-10">
                    {/* SELF-SERVE OR APPLY, decided by the catalogue rather
                        than by matching the plan's NAME, which is what this
                        used to do: it compared tier.name against the
                        Blueprint label. A name is a label somebody rewords
                        one day, and the day
                        they do, the only plan anybody can buy without asking
                        quietly stops being buyable.
                        Blueprint and Momentum go straight to Stripe. The two
                        that commit the coach's calendar still apply first. */}
                    {tier.selfServe ? (
                      // Plain <a> so the checkout route is never prefetched —
                      // a prefetch would mint a live Stripe session.
                      <a
                        href={`/api/stripe/checkout-blueprint?tier=${tier.id}`}
                        className="inline-flex w-full items-center justify-center gap-2 px-8 py-4 font-display font-bold text-sm uppercase tracking-[0.15em] rounded-control transition-colors duration-200 bg-transparent text-brand-navy border-2 border-brand-navy/30 hover:border-brand-navy hover:bg-brand-navy/5 active:bg-brand-navy/10"
                      >
                        Start Now
                      </a>
                    ) : (
                      <Button
                        href="/apply"
                        variant={tier.featured ? 'primary' : 'secondary'}
                        fullWidth
                      >
                        Get Started
                      </Button>
                    )}
                  </div>
                </div>
              </motion.div>
            )
          })}
        </motion.div>

      </div>
    </section>
  )
}
