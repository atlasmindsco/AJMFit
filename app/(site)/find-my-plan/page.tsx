'use client'

import { useState } from 'react'
import Link from 'next/link'
import { QUESTIONS, recommend, type Answers } from '@/lib/assessment'
import { TIER_LABELS, TIER_PRICES, TIERS_SELF_SERVE, type Tier } from '@/lib/stripe/catalog'

/**
 * Find my plan.
 *
 * ONE QUESTION ON THE SCREEN AT A TIME. A six-question form shown all at once
 * is a form, and a form is a thing people put off. One question with four big
 * answers is a decision, and each one takes a second.
 *
 * Nothing is typed and nothing is required before the result: no email, no
 * name, no account. Asking for an address before telling somebody the answer
 * turns advice into a trade, and the person who refuses the trade leaves
 * without ever seeing which plan fits them.
 *
 * The rules that decide the answer — budget is a ceiling, the dearest plan is
 * never reached by accident, the cheapest is a real result — live in
 * lib/assessment.ts and are checked across every possible set of answers in
 * tools/verify-assessment.ts. Nothing here decides anything.
 */
export default function FindMyPlan() {
  const [step, setStep] = useState(0)
  const [answers, setAnswers] = useState<Partial<Answers>>({})

  const done = step >= QUESTIONS.length
  const question = done ? null : QUESTIONS[step]

  const choose = (value: string | number) => {
    setAnswers((prev) => ({ ...prev, [QUESTIONS[step].id]: value }))
    setStep((s) => s + 1)
  }

  const back = () => setStep((s) => Math.max(0, s - 1))
  const restart = () => {
    setAnswers({})
    setStep(0)
  }

  return (
    <div className="pt-32 pb-24 min-h-[80vh]">
      <div className="max-w-xl mx-auto px-6">
        {!done && question && (
          <>
            {/* How far through, without a percentage. Counting questions is
                honest; a progress bar that moves in jumps is not. */}
            <p className="font-display font-semibold text-xs uppercase tracking-[0.3em] text-brand-slate">
              Question {step + 1} of {QUESTIONS.length}
            </p>
            <h1 className="font-display font-extrabold text-3xl md:text-4xl tracking-[-0.02em] mt-3 text-brand-navy text-balance">
              {question.prompt}
            </h1>

            <div className="mt-8 space-y-3">
              {question.options.map((o) => (
                <button
                  key={String(o.value)}
                  onClick={() => choose(o.value)}
                  className="w-full text-left px-6 py-5 rounded-card border-2 border-brand-navy/15 hover:border-brand-navy hover:bg-brand-navy/[0.03] active:bg-brand-navy/[0.06] transition-colors duration-150"
                >
                  <span className="block font-display font-bold text-lg text-brand-navy">{o.label}</span>
                  {o.hint && <span className="block text-brand-slate text-sm mt-1">{o.hint}</span>}
                </button>
              ))}
            </div>

            <div className="mt-8 flex items-center justify-between text-sm">
              {step > 0 ? (
                <button onClick={back} className="text-brand-slate hover:text-brand-navy transition-colors duration-150">
                  &larr; Back
                </button>
              ) : (
                <span />
              )}
              {/* Skipping is a real option, not a dark pattern to hide. Some
                  people would rather read the table and decide themselves. */}
              <Link href="/work-with-me" className="text-brand-slate hover:text-brand-navy transition-colors duration-150 inline-block py-1">
                Skip and compare plans
              </Link>
            </div>
          </>
        )}

        {done && <Result answers={answers as Answers} onRestart={restart} />}
      </div>
    </div>
  )
}

function Result({ answers, onRestart }: { answers: Answers; onRestart: () => void }) {
  const r = recommend(answers)
  const price = TIER_PRICES[r.tier].monthly
  const selfServe = TIERS_SELF_SERVE.indexOf(r.tier) !== -1

  return (
    <div>
      <p className="font-display font-semibold text-xs uppercase tracking-[0.3em] text-brand-bluefill">
        Your plan
      </p>
      <h1 className="font-display font-extrabold text-4xl md:text-5xl tracking-[-0.02em] mt-3 text-brand-navy">
        {TIER_LABELS[r.tier]}
      </h1>
      <p className="font-display font-bold text-2xl text-brand-navy mt-2">
        ${price}
        <span className="text-brand-slate text-base font-body font-normal"> / month</span>
      </p>

      <div className="mt-8 space-y-3">
        {r.because.map((line) => (
          <p key={line} className="text-brand-navy/80 leading-relaxed">
            {line}
          </p>
        ))}
      </div>

      {/* Money was the limit. Said once, with the real number, and not sold
          against. */}
      {r.budgetNote && (
        <p className="mt-6 px-5 py-4 rounded-card bg-brand-offwhite text-brand-navy/80 leading-relaxed text-sm">
          {r.budgetNote}
        </p>
      )}

      <div className="mt-10 space-y-3">
        {selfServe ? (
          // Plain <a>: the checkout route must never be prefetched, or a
          // hover would mint a live Stripe session.
          <a
            href={`/api/stripe/checkout-blueprint?tier=${r.tier}`}
            className="flex w-full items-center justify-center px-8 py-4 font-display font-bold text-sm uppercase tracking-[0.15em] rounded-control bg-brand-bluefill text-white hover:bg-brand-bluefillhover transition-colors duration-200"
          >
            Start {TIER_LABELS[r.tier]}
          </a>
        ) : (
          <Link
            href="/apply"
            className="flex w-full items-center justify-center px-8 py-4 font-display font-bold text-sm uppercase tracking-[0.15em] rounded-control bg-brand-bluefill text-white hover:bg-brand-bluefillhover transition-colors duration-200"
          >
            Apply for {TIER_LABELS[r.tier]}
          </Link>
        )}
        <Link
          href="/work-with-me"
          className="flex w-full items-center justify-center px-8 py-4 font-display font-bold text-sm uppercase tracking-[0.15em] rounded-control border-2 border-brand-navy/20 text-brand-navy hover:border-brand-navy transition-colors duration-200"
        >
          Compare all plans
        </Link>
      </div>

      {/* One thing worth knowing, when it genuinely answers what they said.
          Below the buttons on purpose: the recommendation is the answer, and
          this is a footnote, not a second offer competing with it. */}
      {r.alsoConsider && <AlsoConsider tier={r.alsoConsider.tier} why={r.alsoConsider.why} />}

      <button
        onClick={onRestart}
        className="mt-8 text-sm text-brand-slate hover:text-brand-navy transition-colors duration-150"
      >
        Start over
      </button>
    </div>
  )
}

function AlsoConsider({ tier, why }: { tier: Tier; why: string }) {
  return (
    <div className="mt-8 pt-6 border-t border-brand-navy/10">
      <p className="font-display font-semibold text-xs uppercase tracking-[0.3em] text-brand-slate">
        Worth knowing
      </p>
      <p className="text-brand-navy/80 leading-relaxed mt-3">{why}</p>
      <p className="text-brand-slate text-sm mt-2">
        {TIER_LABELS[tier]} is ${TIER_PRICES[tier].monthly} a month.
      </p>
    </div>
  )
}
