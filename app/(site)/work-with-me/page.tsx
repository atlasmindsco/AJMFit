'use client'

import { priceLabel, TIER_LABELS, TIERS_SELF_SERVE, type Tier } from '@/lib/stripe/catalog'
import { TIER_EXPERIENCE } from '@/lib/tiers'
import { motion } from 'framer-motion'
import Button from '@/components/ui/Button'

const tiers = [
  {
    id: 'blueprint' as Tier,
    name: TIER_LABELS.blueprint,
    price: priceLabel('blueprint'),
    tagline: 'Self-guided. Full app access.',
    equipment: 'Any equipment, programs library scales to what you have',
    features: [
      'Full studio app, workouts, nutrition, programs library',
      'Photo food recognition + macro tracking',
      'Workout logging + PR tracking',
      'Chea AI assistant',
      'Community access',
      'M-F messaging access',
    ],
    idealFor:
      "You want structure without the cost of 1:1 coaching. Track your training, nutrition, and progress in one place, choose from the programs library and run your own training.",
  },
  {
    id: 'momentum' as Tier,
    name: TIER_LABELS.momentum,
    price: priceLabel('momentum'),
    tagline: TIER_EXPERIENCE.momentum.headline,
    equipment: 'Any equipment, the program is built around what you have',
    features: TIER_EXPERIENCE.momentum.includes,
    idealFor:
      'You know roughly what to do and you do not do it. Somebody else keeps the program moving and reads what you logged every week, without the cost of calls.',
  },
  {
    id: 'accelerator' as Tier,
    name: TIER_LABELS.accelerator,
    price: priceLabel('accelerator'),
    tagline: 'For those ready to level up.',
    equipment: 'Dumbbells, Bands, or Full Home Gym',
    featured: true,
    // Same list the client reads inside the app. Written out here once rather
    // than invented again: the previous version sold video form review, which
    // the product has never had.
    features: ['Everything in The Blueprint', ...TIER_EXPERIENCE.accelerator.includes],
    idealFor:
      "You want more than just the app, you want a coach in your corner. Anthony builds your program, reads what you logged every week, and adjusts it.",
  },
  {
    id: 'full-experience' as Tier,
    name: TIER_LABELS['full-experience'],
    price: priceLabel("full-experience"),
    tagline: 'Maximum output. Zero guesswork.',
    equipment: 'Full Home Gym Recommended',
    // NOTE FOR ANTHONY: this page used to say "2x live 45-min virtual training
    // sessions/week" — eight a month. The in-app list says "two live training
    // sessions" with no frequency. Those are very different promises and only
    // you can say which is right, so this now shows the in-app wording, which
    // is the more conservative of the two. Decide the number and set it in
    // lib/tiers.ts, and both places follow.
    features: ['Everything in The Accelerator', ...TIER_EXPERIENCE['full-experience'].includes],
    idealFor:
      "You want to be coached like an athlete. Anthony watches you lift, moves first when something slips, and rebuilds your program as you change.",
  },
]

const faqs = [
  {
    q: "I don't have a gym membership. Can I still do this?",
    a: 'Absolutely. Every program is scaled to your available equipment, whether that\'s a pair of dumbbells, resistance bands, or a full home gym setup. No commercial gym required.',
  },
  {
    q: 'How long are the programs?',
    a: 'Each phase runs 30 days. After each phase, you get a fresh program built on your progress. Most clients commit to at least 3 months to see significant transformation.',
  },
  {
    q: 'Which plans include a welcome call, and what does it cover?',
    /* Was "What does the welcome call cover?", which read as though every plan
       had one. The Blueprint and The Momentum book no calls at all, and The
       Blueprint is where every active subscription is -- so the FAQ answered a
       question most readers were not entitled to ask. Naming the plans is the
       whole point of the fix; do not shorten it back. */
    a: "The Accelerator and The Full Experience each start with one. We'll discuss your goals, current fitness level, available equipment, schedule, and any health considerations, which helps build your custom program from day one. The Blueprint and The Momentum are app-based and include messaging rather than calls.",
  },
  {
    q: 'Can I upgrade my tier later?',
    a: "Yes. You can upgrade at any time, you'll simply shift into the higher tier at the start of your next billing cycle.",
  },
  {
    q: 'What if I need to cancel?',
    a: "Life happens. You can cancel anytime with 30 days' notice. No long-term contracts, no penalties.",
  },
]

const fadeUp = {
  hidden: { opacity: 0, y: 40 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] } },
}

export default function WorkWithMePage() {
  return (
    <div className="pt-28 pb-20">
      {/* Header */}
      <section className="max-w-5xl mx-auto px-6 lg:px-8 text-center mb-20">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
        >
          <span className="font-display font-semibold text-sm uppercase tracking-[0.3em] text-brand-bluefill">
            Programs
          </span>
          <h1 className="font-display font-extrabold text-5xl md:text-7xl uppercase tracking-[-0.03em] mt-4 text-brand-navy">
            Work With Me
          </h1>
          <p className="mt-6 text-brand-slate font-body text-lg max-w-2xl mx-auto leading-relaxed">
            Four plans. One standard. Every program is custom-built for your goals, your equipment, and your schedule.
          </p>
        </motion.div>
      </section>

      {/* Tiers */}
      <section className="max-w-7xl mx-auto px-6 lg:px-8 mb-28">
        <div className="flex flex-col gap-12">
          {tiers.map((tier) => (
            <motion.div
              key={tier.name}
              variants={fadeUp}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, margin: '-60px' }}
              className={`grid grid-cols-1 lg:grid-cols-2 gap-0 rounded-control overflow-hidden ${
                tier.featured
                  ? 'ring-2 ring-brand-orange/30 shadow-[0_8px_60px_rgba(240,139,30,0.1)]'
                  : 'border border-brand-navy/[0.08]'
              }`}
            >
              {/* Info side */}
              <div
                className={`p-10 md:p-14 flex flex-col ${
                  tier.featured ? 'bg-brand-navy text-white' : 'bg-brand-offwhite'
                }`}
              >
                {/* No "Most Popular" badge here. The Accelerator, which wore it, has
                    ZERO active subscriptions; The Blueprint has all 18. It was a
                    claim about customers made against the customer data, and the
                    brief forbids it outright. The same ribbon was removed from
                    components/sections/Pricing.tsx earlier and these two copies
                    were missed, which is what a duplicated claim does.
                    Measured 19 Dec 2026. To put a badge back, give it something
                    true -- the data would support one on The Blueprint. */}
                <h2
                  className={`font-display font-extrabold text-3xl md:text-4xl uppercase tracking-tight ${
                    tier.featured ? 'text-white' : 'text-brand-navy'
                  }`}
                >
                  {tier.name}
                </h2>
                <div className="flex items-baseline gap-2 mt-4">
                  <span
                    className={`font-display font-extrabold text-5xl tracking-tight ${
                      tier.featured ? 'text-brand-orange' : 'text-brand-navy'
                    }`}
                  >
                    {tier.price}
                  </span>
                  <span
                    className={`text-sm font-body ${
                      tier.featured ? 'text-white/50' : 'text-brand-slate'
                    }`}
                  >
                    /month
                  </span>
                </div>
                <p
                  className={`mt-4 font-body leading-relaxed ${
                    tier.featured ? 'text-white/60' : 'text-brand-slate'
                  }`}
                >
                  {tier.idealFor}
                </p>
                <div className="mt-6">
                  <span
                    className={`inline-block text-xs font-display font-semibold uppercase tracking-[0.15em] px-3 py-1.5 rounded-control ${
                      tier.featured
                        ? 'bg-white/10 text-white/60'
                        : 'bg-brand-navy/5 text-brand-slate'
                    }`}
                  >
                    Equipment: {tier.equipment}
                  </span>
                </div>
              </div>

              {/* Features side */}
              <div
                className={`p-10 md:p-14 flex flex-col justify-between ${
                  tier.featured ? 'bg-brand-navy/95 text-white' : 'bg-white'
                }`}
              >
                <ul className="flex flex-col gap-4">
                  {tier.features.map((feature, j) => (
                    <li key={j} className="flex items-start gap-3">
                      <span className="mt-1 shrink-0 text-xs text-brand-orange">◆</span>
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
                  {/* Which plans you can simply buy is decided in ONE place,
                      lib/stripe/catalog.ts, and read here. This used to ask
                      `tier.name === 'The Blueprint'`, so when Momentum joined
                      the self-serve list the homepage sold it in one tap
                      while this page still told people to apply and wait for
                      a $154 plan that books none of the coach's time. Two
                      pages disagreeing about how to buy the same thing.

                      The tier is also passed explicitly now. The old link
                      sent no `tier` at all and leaned on the route's
                      `?? 'blueprint'` default, which was right only for as
                      long as this branch was reachable by one plan — a
                      correctness living in two files that never met. */}
                  {TIERS_SELF_SERVE.indexOf(tier.id) !== -1 ? (
                    <a
                      href={`/api/stripe/checkout-blueprint?tier=${tier.id}`}
                      /* The featured card is bg-brand-navy/95. A navy
                         outline button on it would be the invisible
                         SEE PROGRAMS fault again — navy on navy, 1.00:1 —
                         so the one self-serve plan that is also featured
                         gets white. No tier is both today; the branch
                         exists so that the day one is, it is readable. */
                      className={`inline-flex w-full items-center justify-center gap-2 px-8 py-4 font-display font-bold text-sm uppercase tracking-[0.15em] rounded-control transition-colors duration-200 bg-transparent border-2 ${
                        tier.featured
                          ? 'text-white border-white/40 hover:border-white hover:bg-white/10 active:bg-white/20'
                          : 'text-brand-navy border-brand-navy/30 hover:border-brand-navy hover:bg-brand-navy/5 active:bg-brand-navy/10'
                      }`}
                    >
                      Start Now
                    </a>
                  ) : (
                    <Button
                      href="/apply"
                      variant={tier.featured ? 'primary' : 'secondary'}
                      fullWidth
                    >
                      Apply Now
                    </Button>
                  )}
                </div>
              </div>
            </motion.div>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="max-w-3xl mx-auto px-6 lg:px-8 mb-28">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
          className="text-center mb-16"
        >
          <span className="font-display font-semibold text-sm uppercase tracking-[0.3em] text-brand-bluefill">
            FAQ
          </span>
          <h2 className="font-display font-extrabold text-3xl md:text-5xl uppercase tracking-[-0.02em] mt-4 text-brand-navy">
            Common Questions
          </h2>
        </motion.div>

        <div className="flex flex-col gap-6">
          {faqs.map((faq, i) => (
            <motion.div
              key={i}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.5, delay: i * 0.08 }}
              className="bg-brand-offwhite border border-brand-navy/[0.06] rounded-control p-8"
            >
              <h3 className="font-display font-bold text-lg uppercase tracking-tight text-brand-navy mb-3">
                {faq.q}
              </h3>
              <p className="text-brand-slate font-body leading-[1.7] text-sm">
                {faq.a}
              </p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="max-w-3xl mx-auto px-6 lg:px-8 text-center">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
        >
          <h2 className="font-display font-extrabold text-3xl md:text-4xl uppercase tracking-tight text-brand-navy">
            Ready to <span className="text-brand-orangefill">Start?</span>
          </h2>
          <p className="mt-4 text-brand-slate font-body">
            Fill out the intake form and we&rsquo;ll be in touch within 24 hours.
          </p>
          <div className="mt-8">
            <Button href="/apply" variant="primary">
              Apply for Coaching
            </Button>
          </div>
        </motion.div>
      </section>
    </div>
  )
}
