'use client'

/**
 * The daily readiness check, on the Today screen.
 *
 * QUICK IS THE WHOLE DESIGN. The weekly check-in on this app has a richer
 * form and has been completed zero times in five months. The thing most
 * likely to make this one different is that it is five taps, above the fold,
 * on a screen clients already open. Every field is optional and the card can
 * be dismissed; nothing nags.
 *
 * It never says "recovery score". It is an average of self-reported answers
 * and the limitations sentence is shown with it, not behind a tooltip.
 */
import { useEffect, useRef, useState } from 'react'
import {
  READINESS_SCALES,
  explainReadiness,
  readinessLabel,
  scoreReadiness,
  suggestTraining,
  type ReadinessInput,
  type ReadinessScale,
  hasAnyAnswer,
} from '@/lib/readiness'
import { saveReadiness } from '@/lib/readiness-store'

/** Both ends labelled, because 1-5 means nothing on its own -- and because */
/** soreness and stress run "worst to best" like the others, which is the */
/** opposite of how the words sound. */
const ENDS: Record<ReadinessScale, { label: string; low: string; high: string }> = {
  sleepQuality: { label: 'Sleep', low: 'Poor', high: 'Great' },
  energy: { label: 'Energy', low: 'Drained', high: 'Fresh' },
  soreness: { label: 'Soreness', low: 'Very sore', high: 'None' },
  stress: { label: 'Stress', low: 'High', high: 'Low' },
  motivation: { label: 'Motivation', low: 'None', high: 'Keen' },
}

const EMPTY: ReadinessInput = {
  sleepHours: null,
  sleepQuality: null,
  energy: null,
  soreness: null,
  stress: null,
  motivation: null,
  pain: null,
}

export default function ReadinessCheck({
  userId,
  existing,
  onSaved,
  openSignal = 0,
}: {
  userId: string
  existing: ReadinessInput | null
  onSaved?: (input: ReadinessInput) => void
  /** Goes up each time something else on the screen asks for the form. */
  openSignal?: number
}) {
  const [answers, setAnswers] = useState<ReadinessInput>(existing ?? EMPTY)
  const [open, setOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  /*
   * A ROW IS NOT AN ANSWER. This was `existing !== null`, so a daily_logs row
   * with every scale null collapsed the card to its answered state -- reading
   * "Today’s check: Not answered" with a Change link, instead of showing the
   * form. One client had three such rows on 28 December 2026 and would have
   * had to find "Change" to answer at all.
   *
   * The row may exist for water or notes, which is why the fix is to read the
   * answers rather than to stop creating the row.
   */
  const [saved, setSaved] = useState(existing !== null && hasAnyAnswer(existing))
  const [failed, setFailed] = useState(false)
  const card = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (openSignal > 0) setOpen(true)
  }, [openSignal])
  /* After the form has drawn, so it scrolls to the form and not to the row. */
  useEffect(() => {
    if (open && openSignal > 0) card.current?.scrollIntoView({ block: 'start' })
  }, [open, openSignal])

  const verdict = scoreReadiness(answers)
  const suggestion = suggestTraining(verdict)

  /* Answered already: the card is the answer, not the form again. */
  if (saved && !open) {
    return (
      <div className="mb-5 px-5 py-4 rounded-card bg-surface-raised border border-white/[0.06]">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-[0.18em]">
            Today&rsquo;s check
          </p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="text-brand-blueink text-caption font-body shrink-0 min-h-tap px-1"
          >
            Change
          </button>
        </div>
        <p className="text-white text-body font-display font-bold mt-1">
          {readinessLabel(verdict)}
          {verdict.kind === 'scored' && verdict.used.length > 0 && (
            <span className="text-ink-3 font-body tabular-nums"> &middot; {verdict.score} of 5</span>
          )}
        </p>
        {suggestion && <p className="text-ink-2 text-body font-body mt-2 leading-relaxed">{suggestion}</p>}
        <p className="text-ink-4 text-caption font-body mt-2 leading-relaxed">{explainReadiness(verdict)}</p>
      </div>
    )
  }

  /* NOT ANSWERED, NOT ASKED FOR: ONE ROW. The open form is 580px of an
     optional question, standing between the session and everything below it on
     the one screen everybody opens. */
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={false}
        className="mb-5 w-full min-h-tap px-5 py-4 flex items-center justify-between gap-3 text-left rounded-card bg-surface-raised border border-white/[0.06] hover:border-white/[0.12] transition-colors duration-200"
      >
        <span className="min-w-0">
          <span className="block text-white text-body font-display font-bold">How do you feel today?</span>
          <span className="block text-ink-3 text-body font-body mt-0.5">Optional. About fifteen seconds.</span>
        </span>
        <span className="shrink-0 text-brand-blueink text-label font-display font-bold">Answer</span>
      </button>
    )
  }

  const set = (k: ReadinessScale, v: number) =>
    setAnswers((a) => ({ ...a, [k]: a[k] === v ? null : v }))

  return (
    <div ref={card} className="mb-5 px-5 py-4 scroll-mt-20 rounded-card bg-surface-raised border border-white/[0.06]">
      <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-[0.18em]">
        Today&rsquo;s check
      </p>
      <p className="text-ink-2 text-body font-body mt-1 leading-relaxed">
        Optional, and about fifteen seconds. Skip anything you would rather not answer.
      </p>

      <div className="mt-4 space-y-3">
        {READINESS_SCALES.map((k) => (
          <div key={k}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-ink-2 text-label font-body">{ENDS[k].label}</span>
              <span className="text-ink-4 text-badge font-body shrink-0">
                {ENDS[k].low} &rarr; {ENDS[k].high}
              </span>
            </div>
            <div className="flex gap-1.5 mt-1.5" role="group" aria-label={ENDS[k].label}>
              {[1, 2, 3, 4, 5].map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-label={`${ENDS[k].label} ${v} of 5`}
                  aria-pressed={answers[k] === v}
                  onClick={() => set(k, v)}
                  className={`flex-1 min-h-tap rounded-control border text-label font-display font-bold tabular-nums transition-colors duration-150 ${
                    answers[k] === v
                      ? 'bg-brand-bluefill border-brand-blueink text-white'
                      : 'bg-white/[0.04] border-white/[0.08] text-ink-3 hover:bg-white/[0.08]'
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>
        ))}

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-ink-2 text-label font-body">Hours slept</span>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={24}
            step={0.5}
            value={answers.sleepHours ?? ''}
            onChange={(e) =>
              setAnswers((a) => ({
                ...a,
                sleepHours: e.target.value === '' ? null : Number(e.target.value),
              }))
            }
            placeholder="—"
            className="w-24 min-h-tap px-3 rounded-control bg-surface-base border border-white/[0.10] text-white text-body font-body text-right tabular-nums placeholder:text-ink-4"
          />
        </div>

        {/* Pain is a flag, not a scale. It is last because answering yes
            changes what the app may suggest, and it should not be the first
            thing somebody taps by accident. */}
        <button
          type="button"
          aria-pressed={answers.pain === true}
          onClick={() => setAnswers((a) => ({ ...a, pain: a.pain === true ? false : true }))}
          className={`w-full min-h-tap px-4 rounded-control border text-label font-body text-left transition-colors duration-150 ${
            answers.pain === true
              ? 'bg-state-danger/15 border-state-danger/40 text-state-dangerlight'
              : 'bg-white/[0.04] border-white/[0.08] text-ink-3 hover:bg-white/[0.08]'
          }`}
        >
          {answers.pain === true ? 'Pain or discomfort \u2014 yes' : 'Any pain or discomfort?'}
        </button>
      </div>

      {failed && (
        <p className="text-state-dangerlight text-body font-body mt-3">
          That didn&rsquo;t save. Your answers are still here &mdash; try again.
        </p>
      )}

      <div className="flex gap-2 mt-4">
        <button
          type="button"
          /* NOTHING ANSWERED, NOTHING SAVED. This was `saving` alone, so
             tapping Save on an untouched form recorded an answer of five
             nulls and stamped it as answered. The store refuses it too --
             this half is here so the button is visibly off rather than
             appearing to work and quietly doing nothing. */
          disabled={saving || !hasAnyAnswer(answers)}
          onClick={async () => {
            setSaving(true)
            setFailed(false)
            try {
              await saveReadiness(userId, answers)
              setSaved(true)
              setOpen(false)
              onSaved?.(answers)
            } catch (err) {
              console.error('[Readiness] save failed:', err)
              setFailed(true)
            } finally {
              setSaving(false)
            }
          }}
          className="flex-1 min-h-tap rounded-control bg-brand-bluefill text-white text-label font-display font-bold hover:bg-brand-bluefillhover active:scale-[0.98] transition-all duration-200 disabled:opacity-50"
        >
          {saving ? 'Saving…' : hasAnyAnswer(answers) ? 'Save' : 'Answer one to save'}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="min-h-tap px-4 rounded-control bg-white/[0.06] border border-white/[0.08] text-ink-2 text-label font-body"
        >
          {saved ? 'Cancel' : 'Not now'}
        </button>
      </div>
    </div>
  )
}
