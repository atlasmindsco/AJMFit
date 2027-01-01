/**
 * Today's plan, as a short ordered list.
 *
 * The rules live in lib/game-plan.ts, which imports nothing and is exercised
 * by tools/verify-game-plan.ts. This file only draws them.
 *
 * It renders NOTHING when there are no steps -- a client with no program, no
 * food read and no water read has no plan, and an empty card headed "Today"
 * would be worse than no card. Today's own session card and attention card
 * already handle those cases.
 */
'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import { gamePlan, planHeadline, stepsLeft, type PlanInput, type PlanStep } from '@/lib/game-plan'

function Tick({ done }: { done: boolean }) {
  return done ? (
    <span
      aria-hidden
      className="shrink-0 w-5 h-5 rounded-full bg-state-success/15 border border-state-success/40 grid place-items-center"
    >
      <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" stroke="#32D583" strokeWidth="2">
        <path d="M2.5 6.2 L4.8 8.5 L9.5 3.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  ) : (
    <span aria-hidden className="shrink-0 w-5 h-5 rounded-full border border-white/25" />
  )
}

function Row({ step, first, onPress }: { step: PlanStep; first: boolean; onPress?: () => void }) {
  const body = (
    <>
      <Tick done={step.done} />
      <span className="min-w-0 flex-1">
        <span
          className={[
            'block font-display font-bold',
            /* The first undone step is the one that matters. Everything below
               it is deliberately quieter -- see the header of lib/game-plan.ts
               on why this is not a chore list. */
            first && !step.done ? 'text-white text-body' : 'text-ink-2 text-label',
            step.done ? 'line-through decoration-white/20' : '',
          ].join(' ')}
        >
          {step.title}
        </span>
        {step.detail && !step.done && (
          <span className="block text-ink-4 text-caption font-body mt-0.5">{step.detail}</span>
        )}
      </span>
      {step.optional && !step.done && (
        <span className="shrink-0 text-ink-4 text-badge font-display font-bold uppercase tracking-[0.14em]">
          Optional
        </span>
      )}
    </>
  )
  /* The daily check lives on this same screen, so a link to it went nowhere. */
  return onPress ? (
    <button type="button" onClick={onPress} className="w-full text-left flex items-center gap-3 min-h-tap px-1 rounded-control active:scale-[0.99] transition-transform duration-150">
      {body}
    </button>
  ) : (
    <Link href={step.href} className="flex items-center gap-3 min-h-tap px-1 rounded-control active:scale-[0.99] transition-transform duration-150">
      {body}
    </Link>
  )
}

export default function GamePlan({ input, onReadiness }: { input: PlanInput; onReadiness?: () => void }) {
  const steps = gamePlan(input)
  if (steps.length === 0) return null

  const left = stepsLeft(steps)
  const firstUndone = steps.findIndex((s) => !s.done && !s.optional)

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="mb-5 bg-surface-raised rounded-card border border-white/[0.06] px-5 py-4"
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-[0.18em]">
          {planHeadline(input, steps)}
        </p>
        {/* A count, not a percentage, and only while something is left. "0 of
            4" on a finished day is a statistic about nothing. */}
        {left > 0 && (
          <p className="shrink-0 text-ink-4 text-caption font-body tabular-nums">
            {left} left
          </p>
        )}
      </div>
      <div className="mt-2 divide-y divide-white/[0.06]">
        {steps.map((s, idx) => (
          <div key={s.kind} className="py-1">
            <Row
              step={s}
              first={idx === firstUndone}
              onPress={s.kind === 'readiness' ? onReadiness : undefined}
            />
          </div>
        ))}
      </div>
    </motion.div>
  )
}
