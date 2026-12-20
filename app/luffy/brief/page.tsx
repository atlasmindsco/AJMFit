'use client'

import { useState } from 'react'
import { TIER_PRICES, weeklyCostOverAYear } from '@/lib/stripe/catalog'

/* ------------------------------------------------------------------ */
/*  Data                                                               */
/* ------------------------------------------------------------------ */

const competitors = [
  { name: 'Trainwell (CoPilot)', price: 99, model: '1:1 dedicated coach', features: 'Custom workouts, unlimited messaging, video calls, nutrition guidance' },
  { name: 'Future', price: 199, model: '1:1 dedicated coach', features: 'Custom programming, daily accountability texts, video feedback' },
  { name: 'Caliber Premium', price: 200, model: '1:1 certified coach', features: 'Science-based programming, nutrition coaching, weekly lessons' },
  { name: 'Caliber Plus', price: 266, model: '1:1 + monthly Zoom', features: 'Everything in Premium + monthly live strategy calls' },
  { name: 'Tailored Coaching (Basic)', price: 347, model: '1:1 nutrition-only', features: 'Custom macros, weekly video check-ins, form feedback' },
  { name: 'Tailored Coaching (All-In)', price: 497, model: '1:1 full coaching', features: 'Custom training + nutrition, weekly calls, form checks' },
  { name: 'WarriorBabe (Standard)', price: 400, model: '1:1 specialized', features: 'Dedicated coach, custom programming, weekly check-ins' },
  { name: 'WarriorBabe (Premium)', price: 700, model: '1:1 high-touch', features: 'Daily check-ins, real-time adjustments, specialized expertise' },
]

/* THESE ARE THE PRICES AS THEY WERE IN APRIL 2026, NOT TODAY'S.
 *
 * Left exactly as prepared, deliberately. This is a dated report and its
 * conclusions were reached about these numbers; quietly swapping today's prices
 * into them would produce a document that says "$19.97 sits in the Standard 1:1
 * range" next to competitors at $199 and $347, which is not what the analysis
 * found and not true. The banner above the report states what has changed since,
 * reading from lib/stripe/catalog.ts so it cannot itself go stale.
 *
 * What moved between April and December 2026: Blueprint $297 -> $19.97,
 * Accelerator $497 -> $249, Full Experience unchanged at $697. The report's own
 * headline recommendation -- add a self-guided entry tier -- is what Blueprint
 * became, so the advice was taken rather than ignored. */
const ajmTiers = [
  { name: 'The Blueprint', price: 297, weekly: 74, color: '#1A7BFF', features: ['Custom 3-4 day/week program', 'New plan every 30 days (3 phases)', 'Scaled to your equipment', 'M-F messaging access', 'Supplement recommendations'] },
  { name: 'The Accelerator', price: 497, weekly: 124, color: '#F76B16', popular: true, features: ['Everything in The Blueprint', 'Weekly 30-45 min video check-in', 'Form feedback via video review', 'Progress tracking & adjustments', 'Priority response M-F'] },
  { name: 'The Full Experience', price: 697, weekly: 174, color: '#1B2D50', features: ['Everything in The Accelerator', '2x live 45-min virtual sessions/week', 'Real-time coaching & intensity', 'Live form correction every session'] },
]

const platformFeatures = [
  { feature: 'Custom workout programs', ajm: true, future: true, caliber: true, trainwell: true },
  { feature: 'Weight & reps logging', ajm: true, future: true, caliber: true, trainwell: true },
  { feature: 'PR tracking with history', ajm: true, future: false, caliber: true, trainwell: false },
  { feature: 'Exercise swap/alternatives', ajm: true, future: false, caliber: false, trainwell: false },
  { feature: 'Muscle map visualization', ajm: true, future: false, caliber: false, trainwell: false },
  { feature: 'Macro & calorie tracking', ajm: true, future: false, caliber: true, trainwell: false },
  { feature: 'Full meal plan with macros', ajm: true, future: false, caliber: false, trainwell: false },
  { feature: 'Hydration tracking', ajm: true, future: false, caliber: false, trainwell: false },
  { feature: 'Supplement checklist', ajm: true, future: false, caliber: false, trainwell: false },
  { feature: 'Weekly calorie trends', ajm: true, future: false, caliber: true, trainwell: false },
  { feature: 'Daily habit checklist', ajm: true, future: false, caliber: false, trainwell: false },
  { feature: 'Community forum', ajm: true, future: false, caliber: false, trainwell: false },
  { feature: 'Leaderboard & points', ajm: true, future: false, caliber: false, trainwell: false },
  { feature: 'Community events & Q&As', ajm: true, future: false, caliber: false, trainwell: false },
  { feature: 'AI assistant (Chea)', ajm: true, future: false, caliber: false, trainwell: false },
  { feature: 'Coach admin dashboard', ajm: true, future: true, caliber: true, trainwell: true },
]

const commitmentDiscounts = [
  { period: 'Month-to-month', blueprint: 297, accelerator: 497, full: 697, discount: '' },
  { period: '3-month (save 10%)', blueprint: 267, accelerator: 447, full: 627, discount: '10%' },
  { period: '6-month (save 15%)', blueprint: 252, accelerator: 422, full: 592, discount: '15%' },
]

const marketTiers = [
  { model: 'DIY / App-Only', range: '$30, $100', avg: 65, color: '#94A3B8' },
  { model: 'Group / Hybrid', range: '$100, $300', avg: 200, color: '#1A7BFF' },
  { model: 'Standard 1:1', range: '$200, $500', avg: 350, color: '#F76B16' },
  { model: 'Premium 1:1', range: '$350, $800+', avg: 575, color: '#1B2D50' },
]

/* ------------------------------------------------------------------ */
/*  Components                                                         */
/* ------------------------------------------------------------------ */

function Check() {
  return (
    <svg className="w-5 h-5 text-state-success mx-auto" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  )
}

function X() {
  return (
    <svg className="w-5 h-5 text-state-danger/60 mx-auto" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
    </svg>
  )
}

function SectionHeader({ label, title, subtitle }: { label: string; title: string; subtitle?: string }) {
  return (
    <div className="mb-10">
      <span className="inline-block text-label font-semibold tracking-[0.2em] uppercase text-brand-orange mb-3">{label}</span>
      <h2 className="font-display text-3xl sm:text-4xl font-bold text-ink tracking-tight leading-tight">{title}</h2>
      {subtitle && <p className="mt-3 text-ink-3 text-lg max-w-2xl leading-relaxed">{subtitle}</p>}
    </div>
  )
}

function StatCard({ value, label, sublabel }: { value: string; label: string; sublabel?: string }) {
  return (
    <div className="bg-surface-raised rounded-card p-6 shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)] border border-white/[0.08]">
      <div className="text-3xl sm:text-4xl font-display font-bold text-ink tracking-tight">{value}</div>
      <div className="text-label font-semibold text-ink-3 mt-1 uppercase tracking-wide">{label}</div>
      {sublabel && <div className="text-label text-ink-3/70 mt-1">{sublabel}</div>}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function BriefPage() {
  const [activeTab, setActiveTab] = useState<'overview' | 'competitors' | 'features' | 'recommendations'>('overview')

  const tabs = [
    { id: 'overview' as const, label: 'Overview' },
    { id: 'competitors' as const, label: 'Competitors' },
    { id: 'features' as const, label: 'Feature Matrix' },
    { id: 'recommendations' as const, label: 'Recommendations' },
  ]

  return (
    <div className="min-h-screen bg-surface-base">
      {/* Header */}
      <header className="bg-surface-raised text-white">
        <div className="max-w-6xl mx-auto px-6 py-12 sm:py-16">
          <div className="flex items-center gap-3 mb-6">
            <div className="w-10 h-10 rounded-control bg-brand-orange flex items-center justify-center">
              <span className="font-display font-bold text-label tracking-tight">AJM</span>
            </div>
            <span className="text-label font-semibold tracking-[0.15em] uppercase text-ink-2">Pricing Brief</span>
          </div>
          <h1 className="font-display text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.05]">
            Online Fitness Coaching<br />
            <span className="text-brand-orange">Pricing Benchmark Report</span>
          </h1>
          <p className="mt-5 text-ink-2 text-lg max-w-xl leading-relaxed">
            Competitive analysis, platform value premium, and pricing recommendations for AJM FIT, 2025-2026.
          </p>
          <div className="mt-8 flex flex-wrap gap-3 text-label text-ink-3">
            <span className="bg-white/10 rounded-full px-4 py-1.5">Prepared April 2026</span>
            <span className="bg-white/10 rounded-full px-4 py-1.5">13 Sources Cited</span>
            <span className="bg-white/10 rounded-full px-4 py-1.5">Confidential</span>
          </div>
        </div>
      </header>

      {/* Tab Navigation */}
      <nav className="sticky top-0 z-30 bg-surface-raised border-b border-white/[0.08] shadow-[0_2px_8px_rgba(27,45,80,0.04)]">
        <div className="max-w-6xl mx-auto px-6 flex gap-1 overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`py-4 px-5 text-label font-semibold tracking-wide whitespace-nowrap border-b-2 transition-colors duration-200 ${
                activeTab === tab.id
                  ? 'border-brand-orange text-ink'
                  : 'border-transparent text-ink-3 hover:text-ink'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </nav>

      {/* What has changed since this was prepared */}
      <div className="max-w-6xl mx-auto px-6 pt-10">
        <div className="bg-state-warning/[0.08] border border-state-warning/30 rounded-card p-6">
          <p className="font-display font-bold text-ink text-lg leading-snug">
            Two of these three prices are no longer what AJM Fit charges.
          </p>
          <p className="mt-3 text-body text-ink-2 leading-relaxed">
            This report was prepared in <strong>April 2026</strong> and everything below
            analyses the prices as they stood then. They have since changed, so its
            verdict that &ldquo;your pricing is correct&rdquo; is about the old figures,
            not the current ones.
          </p>
          <div className="mt-5 grid gap-2 text-label tabular-nums">
            <div className="flex items-baseline gap-3">
              <span className="text-ink-3 w-40">The Blueprint</span>
              <span className="text-ink-3 line-through">$297</span>
              <span className="text-ink font-semibold">now ${TIER_PRICES.blueprint.monthly}/mo</span>
            </div>
            <div className="flex items-baseline gap-3">
              <span className="text-ink-3 w-40">Momentum</span>
              <span className="text-ink-3">not in this report</span>
              <span className="text-ink font-semibold">now ${TIER_PRICES.momentum.monthly}/mo</span>
            </div>
            <div className="flex items-baseline gap-3">
              <span className="text-ink-3 w-40">The Accelerator</span>
              <span className="text-ink-3 line-through">$497</span>
              <span className="text-ink font-semibold">now ${TIER_PRICES.accelerator.monthly}/mo</span>
            </div>
            <div className="flex items-baseline gap-3">
              <span className="text-ink-3 w-40">The Full Experience</span>
              <span className="text-ink-3">$697</span>
              <span className="text-ink font-semibold">
                unchanged at ${TIER_PRICES['full-experience'].monthly}/mo
              </span>
            </div>
          </div>
          <p className="mt-5 text-body text-ink-2 leading-relaxed">
            The report&apos;s main recommendation was to add a self-guided entry tier.
            That is what The Blueprint became, so the advice was acted on. Weekly billing
            now exists on two plans and costs more over a year, not less, which this
            report does not cover: The Accelerator averages{' '}
            <strong>${weeklyCostOverAYear('accelerator')?.perMonthAverage.toFixed(2)}</strong> a
            month paid weekly and The Full Experience{' '}
            <strong>${weeklyCostOverAYear('full-experience')?.perMonthAverage.toFixed(2)}</strong>.
          </p>
          <p className="mt-4 text-caption text-ink-3 leading-relaxed">
            Nothing below has been recalculated against the current prices. Treat the
            competitor figures and the market averages as an April 2026 snapshot.
          </p>
        </div>
      </div>

      {/* Content */}
      <main className="max-w-6xl mx-auto px-6 py-12 sm:py-16">

        {/* ============ OVERVIEW ============ */}
        {activeTab === 'overview' && (
          <div className="space-y-16">
            {/* Executive Summary */}
            <section>
              <SectionHeader label="Executive Summary" title="Your pricing is correct." subtitle="The primary opportunity isn't a price change, it's adding a self-guided entry tier and commitment discounts." />
              <div className="bg-surface-raised rounded-card p-8 border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)]">
                <div className="flex items-start gap-4">
                  <div className="w-10 h-10 rounded-full bg-state-success/[0.10] flex items-center justify-center flex-shrink-0 mt-0.5">
                    <svg className="w-5 h-5 text-state-success" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <div>
                    <p className="text-ink font-semibold text-lg leading-snug">All three tiers ($297 / $497 / $697) are market-aligned and correctly priced.</p>
                    <p className="text-ink-3 mt-2 leading-relaxed">
                      AJM FIT competes in the Standard-to-Premium 1:1 coaching segment. The platform&apos;s feature depth, AI assistant, community, macro tracking, exercise swaps, exceeds every direct competitor. The $200 gap between tiers is well-structured, with each jump adding clear, tangible service upgrades.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* Stats Grid */}
            <section>
              <SectionHeader label="At a Glance" title="Key numbers from the research" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard value="$350" label="Market Average" sublabel="Standard 1:1 coaching/mo" />
                <StatCard value="12-15" label="Unique Features" sublabel="Not offered by competitors" />
                <StatCard value="50-100%" label="Platform Premium" sublabel="Over PDF/WhatsApp delivery" />
                <StatCard value="$79" label="Suggested New Tier" sublabel="Self-guided platform access" />
              </div>
            </section>

            {/* Current Tiers */}
            <section>
              <SectionHeader label="Current Pricing" title="AJM FIT coaching tiers" subtitle="Where each tier lands relative to the market." />
              <div className="grid sm:grid-cols-3 gap-5">
                {ajmTiers.map((tier) => (
                  <div
                    key={tier.name}
                    className={`relative bg-surface-raised rounded-card p-7 border shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)] ${
                      tier.popular ? 'border-brand-orange ring-2 ring-brand-orange/20' : 'border-white/[0.08]'
                    }`}
                  >
                    {tier.popular && (
                      <span className="absolute -top-3 left-1/2 -translate-x-1/2 bg-brand-orangefill text-white text-label font-bold tracking-wider uppercase px-4 py-1 rounded-full">
                        Most Popular
                      </span>
                    )}
                    <div className="text-label font-semibold tracking-[0.15em] uppercase mb-2" style={{ color: tier.color }}>{tier.name}</div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl font-display font-bold text-ink">${tier.price}</span>
                      <span className="text-ink-3 text-label">/mo</span>
                    </div>
                    <div className="text-label text-ink-3 mt-1">${tier.weekly}/week</div>
                    <div className="mt-5 space-y-2.5">
                      {tier.features.map((f) => (
                        <div key={f} className="flex items-start gap-2.5 text-label text-ink">
                          <svg className="w-4 h-4 text-state-success mt-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                          </svg>
                          {f}
                        </div>
                      ))}
                    </div>
                    <div className="mt-6 pt-5 border-t border-white/[0.08]">
                      <div className="text-label font-semibold text-state-success bg-state-success/[0.10] rounded-full px-3 py-1.5 inline-block">
                        Market-aligned, no change needed
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Market Tiers */}
            <section>
              <SectionHeader label="Market Context" title="Where AJM FIT sits in the industry" />
              <div className="space-y-4">
                {marketTiers.map((tier) => (
                  <div key={tier.model} className="bg-surface-raised rounded-card p-5 border border-white/[0.08] flex flex-col sm:flex-row sm:items-center gap-4">
                    <div className="sm:w-48 flex-shrink-0">
                      <div className="font-semibold text-ink">{tier.model}</div>
                      <div className="text-label text-ink-3">{tier.range}/mo</div>
                    </div>
                    <div className="flex-1">
                      <div className="h-6 bg-surface-base rounded-full overflow-hidden relative">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${(tier.avg / 800) * 100}%`, backgroundColor: tier.color }}
                        />
                      </div>
                    </div>
                    <div className="sm:w-24 text-right">
                      <span className="font-display font-bold text-ink text-lg">${tier.avg}</span>
                      <span className="text-label text-ink-3 block">avg</span>
                    </div>
                  </div>
                ))}
                <div className="bg-white/[0.04] rounded-card p-5 border border-white/[0.10] mt-2">
                  <p className="text-label text-ink">
                    <strong>Blueprint ($297)</strong> sits in the Standard 1:1 range. <strong>Accelerator ($497)</strong> at the top of Standard 1:1. <strong>Full Experience ($697)</strong> lands in Premium 1:1 territory, all defensible given AJM FIT&apos;s platform depth.
                  </p>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* ============ COMPETITORS ============ */}
        {activeTab === 'competitors' && (
          <div className="space-y-16">
            <section>
              <SectionHeader
                label="Competitive Landscape"
                title="Direct competitor pricing"
                subtitle="Solo online coaches and coach-led platforms that bundle app/portal access with coaching."
              />

              {/* Competitor Bar Chart */}
              <div className="bg-surface-raised rounded-card p-8 border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)] mb-8">
                <div className="space-y-4">
                  {[...competitors, ...ajmTiers.map(t => ({ name: `AJM FIT, ${t.name}`, price: t.price, model: '', features: '' }))].sort((a, b) => a.price - b.price).map((c) => {
                    const isAjm = c.name.startsWith('AJM')
                    return (
                      <div key={c.name} className="flex items-center gap-4">
                        <div className="w-48 sm:w-56 flex-shrink-0 text-right">
                          <span className={`text-label font-medium ${isAjm ? 'text-brand-orange font-bold' : 'text-ink'}`}>{c.name}</span>
                        </div>
                        <div className="flex-1 h-8 bg-surface-base rounded-control overflow-hidden relative">
                          <div
                            className={`h-full rounded-control transition-all duration-500 ${isAjm ? 'bg-brand-orange' : 'bg-white/[0.14]'}`}
                            style={{ width: `${(c.price / 700) * 100}%` }}
                          />
                          <span className={`absolute right-3 top-1/2 -translate-y-1/2 text-label font-bold ${isAjm ? 'text-brand-orange' : 'text-ink-3'}`}>
                            ${c.price}/mo
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Competitor Table */}
              <div className="bg-surface-raised rounded-card border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)] overflow-x-auto">
                <table className="w-full text-label">
                  <thead>
                    <tr className="border-b border-white/[0.08]">
                      <th className="text-left p-4 font-semibold text-ink">Competitor</th>
                      <th className="text-left p-4 font-semibold text-ink">Price/mo</th>
                      <th className="text-left p-4 font-semibold text-ink">Coaching Model</th>
                      <th className="text-left p-4 font-semibold text-ink hidden lg:table-cell">Key Features</th>
                    </tr>
                  </thead>
                  <tbody>
                    {competitors.map((c) => (
                      <tr key={c.name} className="border-b border-white/[0.06] hover:bg-surface-base/30 transition-colors">
                        <td className="p-4 font-medium text-ink">{c.name}</td>
                        <td className="p-4 font-display font-bold text-ink">${c.price}</td>
                        <td className="p-4 text-ink-3">{c.model}</td>
                        <td className="p-4 text-ink-3 hidden lg:table-cell">{c.features}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Platform Premium */}
            <section>
              <SectionHeader
                label="Platform Value"
                title="The tech-enabled coaching premium"
                subtitle="Coaches using a dedicated app/portal command significantly higher rates than those delivering via PDFs or WhatsApp."
              />
              <div className="grid sm:grid-cols-2 gap-5">
                <div className="bg-surface-raised rounded-card p-7 border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)]">
                  <div className="text-label font-semibold tracking-[0.15em] uppercase text-state-danger mb-3">Without Platform</div>
                  <div className="text-3xl font-display font-bold text-ink">$100, $200<span className="text-lg font-normal text-ink-3">/mo</span></div>
                  <p className="text-label text-ink-3 mt-3 leading-relaxed">PDF programs, WhatsApp check-ins, spreadsheet tracking. Fragmented experience, low accountability infrastructure.</p>
                </div>
                <div className="bg-surface-raised rounded-card p-7 border border-state-success/25 shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)] ring-2 ring-state-success/25">
                  <div className="text-label font-semibold tracking-[0.15em] uppercase text-state-success mb-3">With Platform (AJM FIT)</div>
                  <div className="text-3xl font-display font-bold text-ink">$200, $600+<span className="text-lg font-normal text-ink-3">/mo</span></div>
                  <p className="text-label text-ink-3 mt-3 leading-relaxed">Branded portal, full tracking, AI assistant, community, accountability systems. 50-100% price premium justified by platform.</p>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* ============ FEATURE MATRIX ============ */}
        {activeTab === 'features' && (
          <div className="space-y-16">
            <section>
              <SectionHeader
                label="Feature Comparison"
                title="AJM FIT vs. leading competitors"
                subtitle="AJM FIT includes 12-15 features that no direct competitor offers. The platform itself is a major differentiator."
              />
              <div className="bg-surface-raised rounded-card border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)] overflow-x-auto">
                <table className="w-full text-label">
                  <thead>
                    <tr className="border-b-2 border-white/[0.08]">
                      <th className="text-left p-4 font-semibold text-ink">Feature</th>
                      <th className="p-4 font-semibold text-brand-orange text-center">AJM FIT</th>
                      <th className="p-4 font-semibold text-ink-3 text-center">Future<br /><span className="font-normal text-label">$199/mo</span></th>
                      <th className="p-4 font-semibold text-ink-3 text-center">Caliber<br /><span className="font-normal text-label">$200/mo</span></th>
                      <th className="p-4 font-semibold text-ink-3 text-center">Trainwell<br /><span className="font-normal text-label">$99/mo</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {platformFeatures.map((f, i) => (
                      <tr key={f.feature} className={`border-b border-white/[0.06] ${i % 2 === 0 ? 'bg-surface-base/20' : ''}`}>
                        <td className="p-4 font-medium text-ink">{f.feature}</td>
                        <td className="p-4 text-center">{f.ajm ? <Check /> : <X />}</td>
                        <td className="p-4 text-center">{f.future ? <Check /> : <X />}</td>
                        <td className="p-4 text-center">{f.caliber ? <Check /> : <X />}</td>
                        <td className="p-4 text-center">{f.trainwell ? <Check /> : <X />}</td>
                      </tr>
                    ))}
                    <tr className="bg-white/[0.04]">
                      <td className="p-4 font-bold text-ink">Total Features</td>
                      <td className="p-4 text-center font-display font-bold text-brand-orange text-lg">16/16</td>
                      <td className="p-4 text-center font-display font-bold text-ink-3 text-lg">5/16</td>
                      <td className="p-4 text-center font-display font-bold text-ink-3 text-lg">6/16</td>
                      <td className="p-4 text-center font-display font-bold text-ink-3 text-lg">4/16</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="mt-8 bg-brand-orange/5 rounded-card p-6 border border-brand-orange/15">
                <p className="text-label text-ink leading-relaxed">
                  <strong>Key insight:</strong> Competitors charge $99-$266/mo for coaching with 4-6 platform features.
                  AJM FIT delivers 16 features including an AI assistant, community ecosystem, and comprehensive nutrition tracking, at a comparable effective cost per feature.
                  The platform alone would cost clients $30-$50/mo if purchased as standalone apps.
                </p>
              </div>
            </section>

            {/* AI & Community Premium */}
            <section>
              <SectionHeader label="Differentiators" title="Features no competitor offers" />
              <div className="grid sm:grid-cols-2 gap-5">
                <div className="bg-surface-raised rounded-card p-7 border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)]">
                  <div className="text-2xl mb-3">AI</div>
                  <h3 className="font-display font-bold text-xl text-ink">Kid Striker AI Assistant</h3>
                  <p className="text-label text-ink-3 mt-2 leading-relaxed">
                    Context-aware AI chat powered by GPT-4o-mini. Answers training and nutrition questions instantly. Standalone AI fitness apps charge $10-$30/mo, AJM FIT includes it in every tier.
                  </p>
                  <div className="mt-4 text-label font-semibold text-brand-blueink">AI fitness market: $16.9B (2025) projected $35B+ by 2030</div>
                </div>
                <div className="bg-surface-raised rounded-card p-7 border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)]">
                  <div className="text-2xl mb-3">Community</div>
                  <h3 className="font-display font-bold text-xl text-ink">Forum, Leaderboard & Events</h3>
                  <p className="text-label text-ink-3 mt-2 leading-relaxed">
                    Community features drive 60-80% adherence rates vs. 10-25% for budget apps. Forums, points/leaderboards, live Q&As, and monthly challenges create accountability that no competitor offers.
                  </p>
                  <div className="mt-4 text-label font-semibold text-brand-blueink">Justifies $20-$50/mo in additional perceived value</div>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* ============ RECOMMENDATIONS ============ */}
        {activeTab === 'recommendations' && (
          <div className="space-y-16">
            {/* Pricing Recommendation */}
            <section>
              <SectionHeader
                label="Recommendation #1"
                title="Keep current pricing. Add a self-guided tier."
                subtitle="The primary strategic gap is the absence of a lower-entry tier, not a mispricing of existing tiers."
              />
              <div className="bg-surface-raised rounded-card border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)] overflow-x-auto">
                <table className="w-full text-label">
                  <thead>
                    <tr className="border-b-2 border-white/[0.08]">
                      <th className="text-left p-4 font-semibold text-ink">Tier</th>
                      <th className="p-4 font-semibold text-ink text-center">Current</th>
                      <th className="p-4 font-semibold text-ink text-center">Suggested</th>
                      <th className="p-4 font-semibold text-ink text-center">Change</th>
                      <th className="text-left p-4 font-semibold text-ink hidden lg:table-cell">Rationale</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="border-b border-white/[0.06] bg-state-success/[0.10]/30">
                      <td className="p-4 font-bold text-ink">Platform Access <span className="text-label text-state-success font-semibold ml-1">NEW</span></td>
                      <td className="p-4 text-center text-ink-3">, </td>
                      <td className="p-4 text-center font-display font-bold text-state-success text-lg">$79/mo</td>
                      <td className="p-4 text-center"><span className="text-label font-semibold bg-state-success/[0.14] text-state-success px-3 py-1 rounded-full">New tier</span></td>
                      <td className="p-4 text-ink-3 hidden lg:table-cell">Full app access, AI assistant, community, pre-built programs. No coaching.</td>
                    </tr>
                    <tr className="border-b border-white/[0.06]">
                      <td className="p-4 font-bold text-ink">The Blueprint</td>
                      <td className="p-4 text-center font-display font-bold text-ink">$297</td>
                      <td className="p-4 text-center font-display font-bold text-ink">$297</td>
                      <td className="p-4 text-center"><span className="text-label font-semibold bg-surface-base text-ink-3 px-3 py-1 rounded-full">No change</span></td>
                      <td className="p-4 text-ink-3 hidden lg:table-cell">Well-positioned vs. Tailored CM ($347) and above Future ($199).</td>
                    </tr>
                    <tr className="border-b border-white/[0.06]">
                      <td className="p-4 font-bold text-ink">The Accelerator</td>
                      <td className="p-4 text-center font-display font-bold text-ink">$497</td>
                      <td className="p-4 text-center font-display font-bold text-ink">$497</td>
                      <td className="p-4 text-center"><span className="text-label font-semibold bg-surface-base text-ink-3 px-3 py-1 rounded-full">No change</span></td>
                      <td className="p-4 text-ink-3 hidden lg:table-cell">Matches Tailored CM all-inclusive. Video check-ins justify price.</td>
                    </tr>
                    <tr>
                      <td className="p-4 font-bold text-ink">The Full Experience</td>
                      <td className="p-4 text-center font-display font-bold text-ink">$697</td>
                      <td className="p-4 text-center font-display font-bold text-ink">$697</td>
                      <td className="p-4 text-center"><span className="text-label font-semibold bg-surface-base text-ink-3 px-3 py-1 rounded-full">No change</span></td>
                      <td className="p-4 text-ink-3 hidden lg:table-cell">2x live sessions/week worth $288-$704/mo alone at market rates.</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="mt-6 bg-surface-raised rounded-card p-7 text-white">
                <h3 className="font-display font-bold text-lg mb-3">Why a $79 self-guided tier?</h3>
                <div className="grid sm:grid-cols-2 gap-4 text-label text-ink">
                  <div className="flex items-start gap-3">
                    <span className="text-brand-orange font-bold text-lg leading-none mt-0.5">1</span>
                    <p><strong className="text-white">Captures a new market.</strong> Price-sensitive prospects excluded by the $297 floor.</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="text-brand-orange font-bold text-lg leading-none mt-0.5">2</span>
                    <p><strong className="text-white">Creates a funnel.</strong> Self-guided users experience the platform, then upgrade to coached tiers.</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="text-brand-orange font-bold text-lg leading-none mt-0.5">3</span>
                    <p><strong className="text-white">Passive revenue.</strong> Minimal coach time required, the platform does the work.</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="text-brand-orange font-bold text-lg leading-none mt-0.5">4</span>
                    <p><strong className="text-white">Grows social proof.</strong> Larger user base = more testimonials, community activity, leaderboard engagement.</p>
                  </div>
                </div>
              </div>
            </section>

            {/* Commitment Discounts */}
            <section>
              <SectionHeader
                label="Recommendation #2"
                title="Introduce commitment discounts"
                subtitle="Fitness results take 3-6 months. Aligning commitment periods with outcomes improves conversion and upfront cash flow."
              />
              <div className="bg-surface-raised rounded-card border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)] overflow-x-auto">
                <table className="w-full text-label">
                  <thead>
                    <tr className="border-b-2 border-white/[0.08]">
                      <th className="text-left p-4 font-semibold text-ink">Commitment</th>
                      <th className="p-4 font-semibold text-ink text-center">Blueprint</th>
                      <th className="p-4 font-semibold text-ink text-center">Accelerator</th>
                      <th className="p-4 font-semibold text-ink text-center">Full Experience</th>
                    </tr>
                  </thead>
                  <tbody>
                    {commitmentDiscounts.map((row, i) => (
                      <tr key={row.period} className={`border-b border-white/[0.06] ${i === 0 ? '' : 'bg-state-success/[0.10]/20'}`}>
                        <td className="p-4 font-medium text-ink">
                          {row.period}
                          {row.discount && <span className="ml-2 text-label font-semibold text-state-success bg-state-success/[0.14] px-2 py-0.5 rounded-full">{row.discount} off</span>}
                        </td>
                        <td className="p-4 text-center font-display font-bold text-ink">${row.blueprint}/mo</td>
                        <td className="p-4 text-center font-display font-bold text-ink">${row.accelerator}/mo</td>
                        <td className="p-4 text-center font-display font-bold text-ink">${row.full}/mo</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Other Recommendations */}
            <section>
              <SectionHeader label="Additional Recommendations" title="Other strategic moves to consider" />
              <div className="grid sm:grid-cols-2 gap-5">
                <div className="bg-surface-raised rounded-card p-7 border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)]">
                  <h3 className="font-display font-bold text-lg text-ink mb-2">Onboarding Fee</h3>
                  <p className="text-label text-ink-3 leading-relaxed">Consider a one-time $97-$147 setup fee for coached tiers. Covers the welcome call, assessment, and custom program design. Signals that your time has value from day one.</p>
                </div>
                <div className="bg-surface-raised rounded-card p-7 border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)]">
                  <h3 className="font-display font-bold text-lg text-ink mb-2">Keep Weekly Price Display</h3>
                  <p className="text-label text-ink-3 leading-relaxed">Displaying &quot;$74/week&quot; alongside &quot;$297/month&quot; is an effective psychological anchor. Reduces perceived cost by framing it in smaller, more digestible units. Keep this.</p>
                </div>
                <div className="bg-surface-raised rounded-card p-7 border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)]">
                  <h3 className="font-display font-bold text-lg text-ink mb-2">Reframe the Value Prop</h3>
                  <p className="text-label text-ink-3 leading-relaxed">Shift marketing from &quot;coaching + app&quot; to <strong>&quot;a complete fitness operating system, powered by a certified coach.&quot;</strong> Competitors charge $199-$266 for coaching alone, AJM FIT delivers more at a comparable cost per feature.</p>
                </div>
                <div className="bg-surface-raised rounded-card p-7 border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)]">
                  <h3 className="font-display font-bold text-lg text-ink mb-2">No Higher Tier (Yet)</h3>
                  <p className="text-label text-ink-3 leading-relaxed">$697 is well-positioned at the ceiling. Only worth going to $800-$1,000+ if you add specialized offerings like competition prep, post-rehab, or executive wellness down the road.</p>
                </div>
              </div>
            </section>

            {/* Sources */}
            <section>
              <SectionHeader label="Sources" title="Data sources cited in this research" />
              <div className="bg-surface-raised rounded-card p-7 border border-white/[0.08] shadow-[0_1px_3px_rgba(27,45,80,0.06),0_8px_24px_rgba(27,45,80,0.04)]">
                <ol className="text-label text-ink-3 space-y-2 list-decimal list-inside">
                  <li>TrueCoach, How Much Should I Charge for Personal Training? (2025)</li>
                  <li>WarriorBabe, Online Fitness Coaching Prices 2026 Data</li>
                  <li>PT Distinction, How to Price Your Coaching Services (2025)</li>
                  <li>ISSA, The Human Advantage: AI in Personal Training (2025)</li>
                  <li>Rayfit, Top AI Personal Trainer Apps 2026</li>
                  <li>The Health Rocks, Premium Online Coaching vs. Cheap Apps (2025)</li>
                  <li>ISSA, How Much Should I Charge for Online Personal Training? (2024)</li>
                  <li>PTDC / Jonathan Goodman, How to Get Started as an Online Personal Trainer (2025)</li>
                  <li>Tailored Coaching Method, Online Fitness Coaching Cost in 2025</li>
                  <li>Garage Gym Reviews, Best Online Personal Trainers (2026)</li>
                  <li>Reddit r/personaltraining, Online coaching pricing thread (2025)</li>
                  <li>Zenoti, From Free Trials to Full Membership (2025)</li>
                  <li>Garage Gym Reviews, FlexIt session pricing data (2026)</li>
                </ol>
              </div>
            </section>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="bg-surface-raised text-ink-3 py-8">
        <div className="max-w-6xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-label">
          <span>Prepared for AJM FIT by Atlas Minds Co.</span>
          <span>Confidential, not for distribution</span>
        </div>
      </footer>
    </div>
  )
}
