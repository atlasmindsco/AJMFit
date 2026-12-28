'use client'

import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import ShareSheet from '@/components/studio/ShareSheet'
import { sessionTotals, exerciseLines, type CountedSet } from '@/lib/session-summary'
import { setLine, countSets, uncountedNote, techniqueLabel, type DetailExercise } from '@/lib/workout-detail'
import { durationLabel } from '@/lib/coach-training'
import type { WorkoutDetailRow } from '@/lib/workout'

/**
 * A past session, opened from the History list.
 *
 * The ask, from Anthony on 27 December 2026: somebody trained on Tuesday,
 * meant to post about it, and by Thursday the app could tell them only that
 * it had been "Full Body C, 18 sets, 87 min". Everything they would actually
 * want to say -- which lifts, what weight, how many -- was on disk and had
 * never been put on a screen.
 *
 * So the sheet is the session, read back: every exercise in the order it was
 * done, every set as it was written down. Share is the same sheet the
 * completion screen opens, from the same numbers, which is the point -- a
 * card made on Thursday about Tuesday has to be the card Tuesday would have
 * made, or the feature is a second source of truth about somebody's lifts.
 */

const fmtDate = (iso: string): string => {
  const d = new Date(`${iso}T12:00:00`)
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
}

/** DetailExercise -> what sessionTotals and exerciseLines expect. */
const counted = (exercises: DetailExercise[]): Array<{ name: string; rows: CountedSet[] }> =>
  exercises.map((ex) => ({
    name: ex.name,
    rows: ex.sets.map((s) => ({
      weight: s.weight,
      reps: s.reps,
      /* groupSets already dropped anything unticked, so every row here was
         done. A set with no reps still fails sessionTotals' own rep guard,
         which is how it stays out of the volume without a second rule. */
      logged: true,
      isIntensitySet: s.isIntensitySet,
      /* A warm-up HAS reps, so sessionTotals' rep guard will not catch it
         the way it catches a set taken to failure. It has to be told. */
      isWarmup: s.isWarmup,
    })),
  }))

export default function WorkoutDetailSheet({
  detail,
  onClose,
}: {
  detail: WorkoutDetailRow
  onClose: () => void
}) {
  const [sharing, setSharing] = useState(false)

  const rows = useMemo(() => counted(detail.exercises), [detail.exercises])
  const totals = useMemo(() => sessionTotals(rows.flatMap((e) => e.rows)), [rows])
  const { ticked } = useMemo(() => countSets(detail.exercises), [detail.exercises])
  const note = useMemo(() => uncountedNote(detail.exercises), [detail.exercises])
  /* The existing formatter, not a second one. It gives "1h 27m" rather than
     "1 hr 27 min", which also stops the stat tile wrapping onto two lines --
     and keeps a card made on Thursday identical to the one Tuesday made. */
  const duration = durationLabel(detail.durationSeconds) ?? '--'

  const shareInput = useMemo(
    () => ({
      dayName: detail.dayName,
      reps: totals.reps,
      sets: totals.sets,
      duration,
      recordCount: detail.recordCount,
      volume: totals.volume,
      exercises: exerciseLines(rows),
    }),
    [detail, totals, duration, rows],
  )

  const empty = detail.exercises.length === 0

  return (
    <>
      <div className="fixed inset-0 z-[71] flex items-end sm:items-center sm:justify-center">
        <div className="absolute inset-0 bg-black/80" onClick={onClose} aria-hidden="true" />
        <motion.div
          initial={{ y: 48, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 24, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 380, damping: 34 }}
          className="relative w-full sm:max-w-sm max-h-[92vh] overflow-y-auto bg-surface-raised border-t sm:border border-white/[0.12] rounded-t-card sm:rounded-card px-card"
          style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
          role="dialog"
          aria-label={`${detail.dayName}, ${fmtDate(detail.date)}`}
        >
          <div className="sticky top-0 -mx-card px-card pt-3 pb-2 bg-surface-raised z-10">
            <div className="w-10 h-1 rounded-full bg-white/20 mx-auto" aria-hidden="true" />
          </div>

          <div className="pt-1 pb-3">
            <h2 className="font-display font-bold text-white text-title">{detail.dayName}</h2>
            <p className="text-ink-3 text-label font-body mt-0.5">
              {fmtDate(detail.date)}
              {detail.programName ? ` · ${detail.programName}` : ''}
            </p>
          </div>

          {!empty && (
            <div className="grid grid-cols-3 gap-2 mb-4">
              {[
                { k: 'Sets', v: String(ticked) },
                { k: 'Reps', v: String(totals.reps) },
                { k: 'Time', v: duration },
              ].map((t) => (
                <div key={t.k} className="rounded-xl bg-surface-overlay px-3 py-2.5">
                  <p className="text-ink-4 text-caption font-body">{t.k}</p>
                  <p className="text-white text-heading font-display font-bold tabular-nums mt-0.5">
                    {t.v}
                  </p>
                </div>
              ))}
            </div>
          )}

          {!empty && totals.volume > 0 && (
            <div className="rounded-xl bg-brand-blue/[0.12] border border-brand-blue/20 px-3 py-2.5 mb-2">
              <p className="text-brand-blueink text-caption font-body">Total weight moved</p>
              <p className="text-white text-heading font-display font-bold tabular-nums mt-0.5">
                {totals.volume.toLocaleString()} lb
              </p>
            </div>
          )}

          {note && <p className="text-ink-4 text-caption font-body mb-3">{note}</p>}

          {empty ? (
            <p className="text-ink-2 text-body font-body py-6">
              This session was opened but no sets were ticked, so there is nothing to show.
            </p>
          ) : (
            <div className="space-y-3">
              {detail.exercises.map((ex, i) => (
                <div
                  key={`${ex.name}-${i}`}
                  className="rounded-card bg-surface-overlay border border-white/[0.06] px-3.5 py-3"
                >
                  <p className="text-white text-label font-display font-bold">{ex.name}</p>
                  {ex.swappedFrom && (
                    <p className="text-ink-4 text-caption font-body mt-0.5">
                      swapped from {ex.swappedFrom}
                    </p>
                  )}
                  <div className="mt-2 space-y-1">
                    {ex.sets.map((s, j) => (
                      <div key={j} className="flex items-baseline gap-2.5">
                        {/* An intensity set numbers itself from 1, so a drop
                             set printed as "Set 1" sits under working Set 2
                             reading like a repeat of the first set. The gold
                             technique name to the right is what identifies it,
                             so the slot is left blank rather than filled with
                             a number that means something else. */}
                        <span className="text-ink-4 text-caption font-body tabular-nums w-10 shrink-0">
                          {s.isIntensitySet ? '' : `Set ${s.setNumber}`}
                        </span>
                        <span className="text-ink text-body font-body tabular-nums">
                          {setLine(s)}
                        </span>
                        {s.rir != null && (
                          <span className="text-ink-4 text-caption font-body">RIR {s.rir}</span>
                        )}
                        {s.isWarmup && (
                          /* Listed, because somebody looking back at a
                             session wants to see what they actually did --
                             and marked, because the number at the top of
                             this sheet does not include it. */
                          <span className="text-ink-4 text-caption font-body">Warm-up</span>
                        )}
                        {techniqueLabel(s) && (
                          /* "Drop Set" rather than "intensity": the client
                             chose a named technique and the history should
                             give it back in the same words the workout screen
                             used. */
                          <span className="text-brand-gold text-caption font-body">{techniqueLabel(s)}</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex gap-2 mt-5">
            {!empty && (
              <button
                onClick={() => setSharing(true)}
                className="flex-1 min-h-tap rounded-xl bg-brand-bluefill text-white text-label font-display font-bold active:scale-[0.98] transition-transform motion-reduce:transition-none motion-reduce:active:scale-100"
              >
                Share this workout
              </button>
            )}
            <button
              onClick={onClose}
              className={`${empty ? 'flex-1' : ''} min-h-tap px-5 rounded-xl bg-white/[0.06] text-ink text-label font-display font-bold active:scale-[0.98] transition-transform motion-reduce:transition-none motion-reduce:active:scale-100`}
            >
              Close
            </button>
          </div>
        </motion.div>
      </div>

      {sharing && <ShareSheet input={shareInput} onClose={() => setSharing(false)} />}
    </>
  )
}
