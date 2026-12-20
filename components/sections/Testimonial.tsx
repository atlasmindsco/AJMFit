'use client'

/**
 * The one testimonial on the site.
 *
 * PROVENANCE, because the next audit will ask the same question this one did.
 *
 * On 20 December 2026 a sweep of customer-facing claims flagged this quote: no
 * client named Rashad exists in the database — 18 users, all named, and the
 * probe was checked against a known-good match first, so the absence was real
 * rather than a broken query.
 *
 * That was never evidence of fabrication, and it was not treated as such.
 * Anthony trained people in person for years before this app existed and they
 * have no row in it. He was asked directly and CONFIRMED on 20 December 2026
 * that Rashad is a real client who said this.
 *
 * So: do not remove it, and do not re-flag it. An absent database row is the
 * expected state for a pre-app client, not a red flag.
 *
 * IF A TESTIMONIAL IS EVER ADDED HERE, it needs the same treatment: a note
 * saying who confirmed it and when. verify-marketing-claims.ts requires this
 * file to carry one, which is the only thing standing between the site and an
 * invented quote — the brief forbids those outright, and no automated check can
 * tell a real client from a plausible-sounding name.
 */

import { motion } from 'framer-motion'

export default function Testimonial() {
  return (
    <section className="relative py-28 md:py-36 overflow-hidden bg-brand-navy">
      {/* Watermark text */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none select-none overflow-hidden">
        <span className="font-display font-extrabold text-[18vw] uppercase text-white/[0.03] whitespace-nowrap tracking-tighter">
          RESULTS
        </span>
      </div>

      <div className="relative z-10 max-w-4xl mx-auto px-6 lg:px-8 text-center">
        <motion.div
          initial={{ opacity: 0, y: 40 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: '-80px' }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        >
          {/* Quote mark */}
          <span className="block text-brand-orange text-7xl font-display font-extrabold leading-none mb-6">
            &ldquo;
          </span>

          <blockquote className="font-display font-bold text-2xl md:text-3xl lg:text-4xl uppercase leading-[1.2] tracking-tight text-white">
            I went from barely knowing what to do in the gym to training with a real plan, real accountability, and seeing real results. AJMFit changed how I approach fitness entirely.
          </blockquote>

          <div className="mt-10 flex flex-col items-center gap-2">
            <div className="w-12 h-12 rounded-full bg-brand-orange/20 flex items-center justify-center">
              <span className="font-display font-bold text-brand-orange text-lg">R</span>
            </div>
            <p className="font-display font-semibold text-sm uppercase tracking-[0.15em] text-white">
              Rashad
            </p>
            <p className="text-white/60 text-xs font-body">
              AJMFit Client
            </p>
          </div>
        </motion.div>
      </div>
    </section>
  )
}
