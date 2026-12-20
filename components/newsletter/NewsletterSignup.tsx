'use client'

import { useState } from 'react'
/* Client-safe module on purpose: lib/blog.ts holds KIT_API_KEY and must never
   be imported here. */
import { cadenceLead, cadenceSuffix } from '@/lib/newsletter-cadence'

type Variant = 'band' | 'card'

/**
 * Brains & Gains signup. Posts to /api/newsletter (Kit). Two looks:
 *  - 'band': full-width blue gradient block (blog index)
 *  - 'card': white bordered card (end of a post)
 */
export default function NewsletterSignup({ variant = 'card' }: { variant?: Variant }) {
  const [firstName, setFirstName] = useState('')
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle')

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!firstName || !email || state === 'loading') return
    setState('loading')
    try {
      const res = await fetch('/api/newsletter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, first_name: firstName }),
      })
      if (!res.ok) throw new Error('failed')
      setState('done')
    } catch {
      setState('error')
    }
  }

  if (variant === 'band') {
    return (
      <div className="relative overflow-hidden rounded-control bg-gradient-to-br from-brand-bluefill to-brand-bluedark text-white p-9 lg:p-11 grain-overlay">
        <div className="absolute -top-10 -right-8 w-52 h-52 rounded-full bg-white/10 blur-2xl" />
        <div className="absolute -bottom-12 left-10 w-44 h-44 rounded-full bg-brand-orange/20 blur-2xl" />
        <div className="relative grid lg:grid-cols-2 gap-8 items-center">
          <div>
            <span className="font-display font-semibold text-xs uppercase tracking-[0.3em] text-white/80">
              Brains &amp; Gains Newsletter
            </span>
            <h3 className="font-display font-extrabold text-3xl md:text-4xl uppercase tracking-tight mt-2 leading-[0.95]">
              Get Every Issue First
            </h3>
            <p className="text-white/80 mt-3 leading-relaxed max-w-md">
              {cadenceLead('training, nutrition, and mindset, straight to your inbox before it hits the archive. No fluff, no spam.')}
            </p>
          </div>
          {state === 'done' ? (
            <p className="font-display font-bold text-lg uppercase tracking-wide">You&rsquo;re in, check your inbox.</p>
          ) : (
            <form onSubmit={submit} className="flex flex-col gap-3">
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  required
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  aria-label="First name"
                  placeholder="First name"
                  className="flex-1 px-5 py-4 rounded-control bg-white text-brand-navy placeholder:text-brand-slate focus:outline-none focus:ring-2 focus:ring-white/60"
                />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-label="Email address"
                  placeholder="your@email.com"
                  className="flex-1 px-5 py-4 rounded-control bg-white text-brand-navy placeholder:text-brand-slate focus:outline-none focus:ring-2 focus:ring-white/60"
                />
              </div>
              <button
                type="submit"
                disabled={state === 'loading'}
                className="w-full px-8 py-4 bg-brand-orangefill text-white font-display font-bold text-sm uppercase tracking-[0.15em] rounded-control shadow-[0_4px_24px_rgba(194,65,12,0.35)] whitespace-nowrap hover:bg-brand-orangefillhover active:scale-95 transition disabled:opacity-60"
              >
                {state === 'loading' ? 'Subscribing…' : 'Subscribe'}
              </button>
            </form>
          )}
        </div>
        {state === 'error' && <p className="relative mt-3 text-white text-sm">Something went wrong, try again.</p>}
      </div>
    )
  }

  return (
    <div className="rounded-control border border-brand-navy/10 bg-white p-8 text-center shadow-[0_8px_30px_rgba(27,45,80,0.05)]">
      <span className="font-display font-semibold text-xs uppercase tracking-[0.3em] text-brand-bluefill">Brains &amp; Gains</span>
      <h3 className="font-display font-extrabold text-2xl uppercase tracking-tight mt-2 text-brand-navy">
        Don&rsquo;t Miss the Next Issue
      </h3>
      {state === 'done' ? (
        <p className="text-brand-slate mt-3 font-body">You&rsquo;re in, check your inbox to confirm.</p>
      ) : (
        <>
          {/* Said "every week". One issue had gone out in 26 weeks when that
              was checked on 20 December 2026; see NEWSLETTER_CADENCE. */}
          <p className="text-brand-slate mt-2 mb-5 max-w-md mx-auto">
            Get insight like this in your inbox{cadenceSuffix()}, free.
          </p>
          <form onSubmit={submit} className="flex flex-col gap-3 max-w-md mx-auto">
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                aria-label="First name"
                placeholder="First name"
                className="flex-1 px-5 py-3.5 rounded-control bg-brand-offwhite border border-brand-navy/10 text-brand-navy placeholder:text-brand-slate focus:outline-none focus:border-brand-blue/50 transition"
              />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-label="Email address"
                placeholder="your@email.com"
                className="flex-1 px-5 py-3.5 rounded-control bg-brand-offwhite border border-brand-navy/10 text-brand-navy placeholder:text-brand-slate focus:outline-none focus:border-brand-blue/50 transition"
              />
            </div>
            <button
              type="submit"
              disabled={state === 'loading'}
              className="w-full px-7 py-3.5 bg-brand-orangefill text-white font-display font-bold text-sm uppercase tracking-[0.15em] rounded-control whitespace-nowrap hover:bg-brand-orangefillhover active:scale-95 transition disabled:opacity-60"
            >
              {state === 'loading' ? 'Subscribing…' : 'Subscribe'}
            </button>
          </form>
          {state === 'error' && <p className="mt-3 text-state-dangerink text-sm">Something went wrong, try again.</p>}
        </>
      )}
    </div>
  )
}
