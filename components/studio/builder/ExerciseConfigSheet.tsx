'use client'

/**
 * Sets, reps and rest — all taps, no keyboard.
 *
 * Rep RANGES rather than single numbers, because double progression needs a
 * range to work with: a client who enters "10" gets an engine that can only
 * ever tell them to add weight. Custom is there for the 5x5 crowd.
 *
 * No RIR target, no tempo, no percentage of 1RM. RIR is asked after a set,
 * which is where it belongs; tempo is a column no program uses; and no 1RM is
 * recorded, so a percentage field could not be computed from anything.
 */
import { useState } from 'react'
import { motion } from 'framer-motion'
import { REP_PRESETS, REST_PRESETS } from '@/lib/builder-rules'
import { HOLD_PRESETS, formatHold, isHold } from '@/lib/holds'
import type { BuilderExercise } from '@/lib/custom-program'

const restLabel = (s: number) => (s === 0 ? 'None' : s < 60 ? `${s}s` : s % 60 === 0 ? `${s / 60} min` : `${Math.floor(s / 60)}m ${s % 60}s`)

export default function ExerciseConfigSheet({
  exercise,
  library,
  onSave,
  onRemove,
  onClose,
}: {
  exercise: BuilderExercise
  /** The library record, so a held exercise can be offered seconds. */
  library: { force?: string | null } | null
  onSave: (next: BuilderExercise) => void
  /** Removes it from the day. Lives here because a 28px x in the list row
   *  sat between the reorder arrows and the card edge. */
  onRemove: () => void
  onClose: () => void
}) {
  const hold = isHold(library)
  const [sets, setSets] = useState(exercise.sets)
  const [reps, setReps] = useState(exercise.reps)
  const [rest, setRest] = useState(exercise.restSeconds)
  const [notes, setNotes] = useState(exercise.notes ?? '')
  const [customReps, setCustomReps] = useState(
    !REP_PRESETS.includes(exercise.reps) && !HOLD_PRESETS.map(formatHold).includes(exercise.reps)
  )

  const commit = () => {
    onSave({ ...exercise, sets, reps: reps.trim() || (hold ? formatHold(45) : '8-12'), restSeconds: rest, notes: notes.trim() || null })
    onClose()
  }

  return (
    <div className="fixed inset-0 z-[78] flex items-end sm:items-center sm:justify-center">
      <div className="absolute inset-0 bg-brand-navy/50 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <motion.div
        initial={{ y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 20, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
        className="relative w-full sm:max-w-sm max-h-[85vh] overflow-y-auto bg-surface-raised border-t sm:border border-white/[0.12] rounded-t-card sm:rounded-card px-5 py-5"
        role="dialog"
        aria-label={`Configure ${exercise.exerciseName}`}
      >
        <p className="font-display font-extrabold text-lg text-white tracking-tight">{exercise.exerciseName}</p>

        <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-wide mt-5 mb-2">Sets</p>
        <div className="flex items-center gap-3">
          <button
            onClick={() => setSets((s) => Math.max(1, s - 1))}
            className="w-12 h-12 rounded-control bg-white/[0.06] text-white font-display font-bold text-xl active:scale-95 transition-transform duration-150"
            aria-label="Fewer sets"
          >
            &minus;
          </button>
          <span className="flex-1 text-center font-display font-extrabold text-3xl text-white tabular-nums">{sets}</span>
          <button
            onClick={() => setSets((s) => Math.min(10, s + 1))}
            className="w-12 h-12 rounded-control bg-white/[0.06] text-white font-display font-bold text-xl active:scale-95 transition-transform duration-150"
            aria-label="More sets"
          >
            +
          </button>
        </div>

        {/* A plank is held, not repeated. The library says which exercises
            those are (force === 'static'), and asking for a rep count on one
            is what Alex reported from a real session. */}
        <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-wide mt-5 mb-2">
          {hold ? 'Hold for' : 'Reps'}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {(hold ? HOLD_PRESETS.map(formatHold) : REP_PRESETS).map((r) => (
            <button
              key={r}
              onClick={() => { setReps(r); setCustomReps(false) }}
              className={`min-h-tap px-3.5 py-2.5 rounded-control text-body font-body transition-colors duration-150 ${
                !customReps && reps === r ? 'bg-brand-bluefill text-white' : 'bg-white/[0.05] text-ink-2 hover:text-white'
              }`}
            >
              {r}
            </button>
          ))}
          <button
            onClick={() => setCustomReps(true)}
            className={`min-h-tap px-3.5 py-2.5 rounded-control text-body font-body transition-colors duration-150 ${
              customReps ? 'bg-brand-bluefill text-white' : 'bg-white/[0.05] text-ink-2 hover:text-white'
            }`}
          >
            Other
          </button>
        </div>
        {customReps && (
          <input
            value={reps}
            onChange={(e) => setReps(e.target.value)}
            placeholder={hold ? "e.g. 75 sec" : "e.g. 5, or 20 min"}
            className="min-h-tap mt-2 w-full px-3 py-3 rounded-control bg-white/[0.04] border border-white/[0.08] text-white text-base font-body placeholder:text-ink-4 focus:outline-none focus:border-brand-blueink"
          />
        )}

        <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-wide mt-5 mb-2">Rest between sets</p>
        <div className="flex flex-wrap gap-1.5">
          {REST_PRESETS.map((s) => (
            <button
              key={s}
              onClick={() => setRest(s)}
              className={`min-h-tap px-3.5 py-2.5 rounded-control text-body font-body transition-colors duration-150 ${
                rest === s ? 'bg-brand-bluefill text-white' : 'bg-white/[0.05] text-ink-2 hover:text-white'
              }`}
            >
              {restLabel(s)}
            </button>
          ))}
        </div>

        <details className="mt-5">
          <summary className="text-ink-3 text-label font-body cursor-pointer">Add a note</summary>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. pause at the bottom"
            className="min-h-tap mt-2 w-full px-3 py-3 rounded-control bg-white/[0.04] border border-white/[0.08] text-white text-base font-body placeholder:text-ink-4 focus:outline-none focus:border-brand-blueink"
          />
        </details>

        {/* This button said "Done" while it was the only thing on the screen
            that kept your sets, reps and rest — and tapping the dimmed area
            behind the sheet threw them away without saying so. Two labelled
            buttons instead: one keeps, one does not, and both say which. */}
        <button
          onClick={commit}
          className="min-h-tap w-full mt-6 py-3.5 rounded-control bg-brand-bluefill text-white text-label font-display font-bold uppercase tracking-[0.12em] hover:bg-brand-bluefillhover active:scale-[0.98] transition-all duration-200"
        >
          Save
        </button>
        <button
          onClick={onClose}
          className="min-h-tap w-full mt-2 py-3 rounded-control text-ink-3 hover:text-white text-body font-body transition-colors duration-200"
        >
          Cancel
        </button>
        {/* Removing used to be a 28px x in the list row, wedged between the
            reorder arrows and the edge of the card -- a thumb aiming for
            "move down" could delete the exercise instead. Here it is
            full width, labelled, and nowhere near the arrows. */}
        <button
          onClick={onRemove}
          className="min-h-tap w-full mt-4 py-3 rounded-control border border-state-danger/30 text-state-dangerlight text-label font-display font-bold uppercase tracking-[0.12em] hover:bg-state-danger/10 active:scale-[0.98] transition-all duration-200"
        >
          Remove from this day
        </button>
      </motion.div>
    </div>
  )
}
