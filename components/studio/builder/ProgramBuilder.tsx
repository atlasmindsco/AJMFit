'use client'

/**
 * The builder: a week of days, and a day of exercises.
 *
 * Two screens rather than a wizard. Building a week is iterative — people jump
 * between days and come back — so the week view is a home you return to, with
 * save always available, rather than step four of seven.
 *
 * A half-built program saves. Someone who adds two days on the bus and three
 * that evening must not lose the two, and a builder that only saves at the end
 * is one you cannot use in the gaps, which on a phone is when it will mostly
 * be used.
 */
import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import ExercisePickerSheet from './ExercisePickerSheet'
import ExerciseConfigSheet from './ExerciseConfigSheet'
import ProgramReview from './ProgramReview'
import { reviewProgram, volumeOf, healthSummary } from '@/lib/program-health'
import { seriesLabels, canPair, newSupersetId } from '@/lib/supersets'
import {
  canSave,
  defaultPrescription,
  defaultRestSeconds,
  dominantGroup,
  estimateMinutes,
  type LibraryExercise,
} from '@/lib/builder-rules'
import type { BuilderDay, BuilderExercise, BuilderProgram } from '@/lib/custom-program'

export default function ProgramBuilder({
  initial,
  library,
  saving,
  editing = false,
  onSave,
  saveLabel = 'Save',
  onCancel,
  onRequestExercise,
  onDirtyChange,
}: {
  initial: BuilderProgram
  library: LibraryExercise[]
  saving: boolean
  /**
   * Editing a saved program rather than building a new one. Only then can a
   * day have history behind it, and only then is renaming worth a word.
   */
  editing?: boolean
  onSave: (program: BuilderProgram) => void
  /**
   * What saving does here, said on the button.
   *
   * There used to be two save buttons — "Save" and "Save & start" — side by
   * side, with nothing explaining the difference. Worse, on the only screen a
   * new client ever sees the builder from, the parent ignored which one was
   * pressed and started the program either way: two buttons, identical
   * behaviour, no way to tell.
   *
   * The builder no longer has an opinion about activation. Whoever opened it
   * knows what saving means in their context and says so here.
   */
  saveLabel?: string
  onCancel: () => void
  /** Tell Anthony the library is missing something. */
  onRequestExercise: (term: string) => Promise<void>
  /**
   * Whether there is unsaved work in here.
   *
   * Only this component knows: `program` is its own state and the page that
   * holds it sees nothing between opening the builder and a save. Without
   * this, leaving by the Back link or the phone's back gesture threw the
   * draft away in silence.
   */
  onDirtyChange?: (dirty: boolean) => void
}) {
  const [program, setProgram] = useState<BuilderProgram>(initial)
  const [openDay, setOpenDay] = useState<number | null>(null)
  const [picking, setPicking] = useState(false)
  const [configuring, setConfiguring] = useState<number | null>(null)
  /** True while the review sheet is open. */
  const [reviewing, setReviewing] = useState(false)

  /**
   * Compared against what was loaded, not tracked as "has anything been
   * tapped". Someone who adds a day and removes it again has nothing to lose,
   * and asking them about it would be the kind of prompt people learn to
   * dismiss without reading.
   */
  const dirty = useMemo(
    () => JSON.stringify(program) !== JSON.stringify(initial),
    [program, initial]
  )
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  const byName = useMemo(() => {
    const m = new Map(library.map((e) => [e.name, e]))
    return (n: string) => m.get(n) ?? null
  }, [library])

  const block = canSave(program)
  const day = openDay != null ? program.days[openDay] : null

  const health = useMemo(() => {
    const input = {
      /* Carried from whatever was copied, and null for a program built from a
         blank slate — see BuilderProgram.location. The equipment warning is
         silent on null rather than assuming a gym. */
      location: program.location ?? null,
      days: program.days.map((d) => ({
        name: d.name,
        exercises: d.exercises.map((e) => ({
          exerciseName: e.exerciseName,
          sets: e.sets,
          restSeconds: e.restSeconds,
        })),
      })),
    }
    return { findings: reviewProgram(input, byName), volume: volumeOf(input, byName) }
  }, [program, byName])

  const trainingDays = program.days.filter((d) => d.exercises.length > 0).length
  const warnCount = health.findings.filter((f) => f.severity === 'warn').length

  /**
   * Save, but show the review first when something is worth saying.
   *
   * Only WARNINGS interrupt. A note is an observation, and stopping someone on
   * their way out of the door to mention that eight sets of legs is on the
   * light side would teach them to tap past this screen without reading it,
   * which is the one outcome that makes the check worthless.
   */
  const attemptSave = () => {
    if (warnCount > 0) setReviewing(true)
    else onSave(program)
  }

  const setDay = (index: number, next: BuilderDay) =>
    setProgram((p) => ({ ...p, days: p.days.map((d, i) => (i === index ? next : d)) }))

  const addExercise = (ex: LibraryExercise) => {
    if (openDay == null) return
    const p = defaultPrescription(ex)
    const added: BuilderExercise = {
      exerciseName: ex.name,
      sets: p.sets,
      reps: p.reps,
      restSeconds: defaultRestSeconds(ex),
      notes: null,
    }
    setDay(openDay, { ...program.days[openDay], exercises: [...program.days[openDay].exercises, added] })
  }

  const move = (from: number, to: number) => {
    if (openDay == null || !day) return
    if (to < 0 || to >= day.exercises.length) return
    const next = [...day.exercises]
    const [moved] = next.splice(from, 1)
    next.splice(to, 0, moved)
    setDay(openDay, { ...day, exercises: next })
  }

  /**
   * Pair an exercise with the one below it, or unpair it.
   *
   * Pairing with the NEXT exercise rather than offering a picker, because that
   * is how a superset is written on paper and it keeps partners adjacent —
   * which is what makes the day read correctly in the workout screen.
   */
  const togglePair = (i: number) => {
    if (openDay == null || !day) return
    const list = [...day.exercises]
    const mine = list[i].supersetGroup
    const theirs = list[i + 1]?.supersetGroup

    if (mine && mine === theirs) {
      // Already paired with the next one: break this exercise out. Anything
      // left alone in the group stops being a superset on its own.
      const remaining = list.filter((e, j) => j !== i && e.supersetGroup === mine)
      list[i] = { ...list[i], supersetGroup: null }
      if (remaining.length === 1) {
        const j = list.findIndex((e) => e.supersetGroup === mine)
        if (j !== -1) list[j] = { ...list[j], supersetGroup: null }
      }
      setDay(openDay, { ...day, exercises: list })
      return
    }

    if (i + 1 >= list.length) return
    // Join the next exercise's group if it has one and has room, else start one.
    const target = theirs ?? null
    const size = target ? list.filter((e) => e.supersetGroup === target).length : 1
    if (target && !canPair(size)) return
    const id = target ?? newSupersetId(list.map((e) => e.supersetGroup))
    list[i] = { ...list[i], supersetGroup: id }
    list[i + 1] = { ...list[i + 1], supersetGroup: id }
    setDay(openDay, { ...day, exercises: list })
  }

  /* ---------------------------------------------------------------- day view */
  if (day && openDay != null) {
    const minutes = estimateMinutes(day.exercises)
    // The A1/A2 letters, exactly as the workout screen will show them.
    const labels = seriesLabels(day.exercises)
    return (
      <div className="max-w-xl mx-auto pb-24">
        <div className="flex items-center gap-3 mb-4">
          <button
            onClick={() => setOpenDay(null)}
            className="min-h-tap inline-flex items-center justify-center text-ink-3 hover:text-ink-2 text-label font-display font-semibold uppercase tracking-wide transition-colors duration-200"
          >
            &lsaquo; My week
          </button>
        </div>

        <input
          value={day.name}
          onChange={(e) => setDay(openDay, { ...day, name: e.target.value })}
          placeholder="Name this day"
          className="min-h-tap w-full px-3 py-3 rounded-control bg-white/[0.04] border border-white/[0.08] text-white text-lg font-display font-bold placeholder:text-ink-4 focus:outline-none focus:border-brand-blueink"
        />
        {/* Workout rows store the day's NAME, so a rename without a migration
            would orphan every session logged under the old one. It does
            migrate — saying so is what stops the rename feeling risky. */}
        {editing && day.key && (
          <p className="text-ink-4 text-body font-body mt-1.5 mb-4">
            Rename it freely &mdash; your logged sessions come with it.
          </p>
        )}
        {!(editing && day.key) && <div className="mb-4" />}

        {day.exercises.length === 0 ? (
          <p className="text-ink-4 text-body font-body text-center py-10">
            Nothing here yet. Add your first exercise.
          </p>
        ) : (
          <div className="space-y-2">
            {day.exercises.map((ex, i) => {
              const pairedWithNext =
                Boolean(ex.supersetGroup) && ex.supersetGroup === day.exercises[i + 1]?.supersetGroup
              const pairedWithPrev =
                Boolean(ex.supersetGroup) && ex.supersetGroup === day.exercises[i - 1]?.supersetGroup
              const inSuperset = pairedWithNext || pairedWithPrev
              return (
              <div
                key={`${ex.exerciseName}-${i}`}
                className={`rounded-card bg-surface-raised border px-3.5 py-3 ${
                  inSuperset ? 'border-state-success/30' : 'border-white/[0.10]'
                } ${pairedWithPrev ? 'mt-1' : ''}`}
              >
                <div className="flex items-start gap-3">
                  <span
                    className={`text-label font-display font-bold mt-1 w-4 shrink-0 ${
                      inSuperset ? 'text-state-success' : 'text-ink-4'
                    }`}
                  >
                    {inSuperset ? labels[i] : i + 1}
                  </span>
                  <button
                    onClick={() => setConfiguring(i)}
                    className="min-h-tap flex-1 min-w-0 text-left"
                  >
                    <span className="block text-white text-body font-body">{ex.exerciseName}</span>
                    <span className="block text-ink-3 text-label font-body mt-0.5">
                      {ex.sets} &times; {ex.reps} &middot; {ex.restSeconds === 0 ? 'no rest' : `${ex.restSeconds}s rest`}
                    </span>
                  </button>
                  {/* The only way to reorder. There is no drag-and-drop in this
                      builder, whatever the comment that stood here claimed, so these
                      arrows are not a convenience -- they are the feature.
                  
                      Side by side rather than stacked, because two 44px targets cannot
                      sit two pixels apart: the lower one wins the overlap, so the
                      bottom of the up arrow would have moved the exercise DOWN. */}
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => move(i, i - 1)}
                      disabled={i === 0}
                      className="w-tap h-tap rounded-control bg-white/[0.05] text-ink-2 text-label disabled:opacity-20 active:scale-95 transition-all duration-150"
                      aria-label="Move up"
                    >
                      &uarr;
                    </button>
                    <button
                      onClick={() => move(i, i + 1)}
                      disabled={i === day.exercises.length - 1}
                      className="w-tap h-tap rounded-control bg-white/[0.05] text-ink-2 text-label disabled:opacity-20 active:scale-95 transition-all duration-150"
                      aria-label="Move down"
                    >
                      &darr;
                    </button>
                  </div>
                </div>

                {/* Pair with the one below. Offered on every exercise but the
                    last, because a superset needs something to pair WITH. */}
                {i < day.exercises.length - 1 && (
                  <button
                    onClick={() => togglePair(i)}
                    className={`min-h-tap inline-flex items-center justify-center mt-2 ml-7 px-2.5 py-1 rounded-control text-caption font-display font-bold uppercase tracking-wide transition-colors duration-150 ${
                      pairedWithNext
                        ? 'bg-state-success/15 text-state-success hover:bg-state-success/25'
                        : 'bg-white/[0.05] text-ink-3 hover:text-ink-2'
                    }`}
                  >
                    {pairedWithNext ? 'Superset ✓' : 'Superset with next'}
                  </button>
                )}
              </div>
              )
            })}
          </div>
        )}

        {day.exercises.some((e) => e.supersetGroup) && (
          <p className="text-ink-4 text-body font-body mt-3 leading-relaxed">
            Supersets run back to back with no rest between them. You rest after the last one.
          </p>
        )}

        <button
          onClick={() => setPicking(true)}
          className="min-h-tap w-full mt-3 py-3.5 rounded-card bg-brand-blue/[0.12] border border-brand-blue/30 text-brand-blueink text-label font-display font-bold uppercase tracking-wide hover:bg-brand-blue/20 active:scale-[0.99] transition-all duration-200"
        >
          + Add exercise
        </button>

        {day.exercises.length > 0 && (
          <p className="text-ink-4 text-label font-body text-center mt-3">
            {day.exercises.length} {day.exercises.length === 1 ? 'exercise' : 'exercises'} &middot; roughly {minutes} min
          </p>
        )}

        <AnimatePresence>
          {picking && (
            <ExercisePickerSheet
              library={library}
              alreadyAdded={day.exercises.map((e) => e.exerciseName)}
              openOnGroup={dominantGroup(day.exercises.map((e) => e.exerciseName), byName)}
              onAdd={addExercise}
              onRequestExercise={onRequestExercise}
              onClose={() => setPicking(false)}
            />
          )}
          {configuring != null && day.exercises[configuring] && (
            <ExerciseConfigSheet
              exercise={day.exercises[configuring]}
              library={byName(day.exercises[configuring].exerciseName)}
              onSave={(next) =>
                setDay(openDay, {
                  ...day,
                  exercises: day.exercises.map((e, j) => (j === configuring ? next : e)),
                })
              }
              onRemove={() => {
                setDay(openDay, { ...day, exercises: day.exercises.filter((_, j) => j !== configuring) })
                setConfiguring(null)
              }}
              onClose={() => setConfiguring(null)}
            />
          )}
        </AnimatePresence>
      </div>
    )
  }

  /* --------------------------------------------------------------- week view */
  return (
    <div className="max-w-xl mx-auto pb-28">
      <input
        value={program.name}
        onChange={(e) => setProgram((p) => ({ ...p, name: e.target.value }))}
        placeholder="Name your program"
        className="min-h-tap w-full px-3 py-3 mb-4 rounded-control bg-white/[0.04] border border-white/[0.08] text-white text-lg font-display font-bold placeholder:text-ink-4 focus:outline-none focus:border-brand-blueink"
      />

      <div className="space-y-2">
        {program.days.map((d, i) => (
          <div
            key={d.key ?? `new-${i}`}
            className="flex items-center gap-2 px-4 py-3.5 rounded-card bg-surface-raised border border-white/[0.10] hover:border-white/[0.18] transition-colors duration-200"
          >
            <button onClick={() => setOpenDay(i)} className="min-h-tap flex items-center gap-3 min-w-0 flex-1 text-left">
              <span className="text-ink-4 text-label font-display font-bold w-5 shrink-0">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-white text-label font-display font-bold truncate">{d.name || `Day ${i + 1}`}</span>
                <span className="block text-ink-3 text-label font-body mt-0.5">
                  {d.exercises.length === 0
                    ? 'Rest day — tap to add exercises'
                    : `${d.exercises.length} ${d.exercises.length === 1 ? 'exercise' : 'exercises'} · roughly ${estimateMinutes(d.exercises)} min`}
                </span>
              </span>
            </button>
            {/* Copying a 6-day program when you train four times a week should
                not mean deleting thirty exercises one at a time. */}
            {program.days.length > 1 && (
              <button
                onClick={() => setProgram((p) => ({ ...p, days: p.days.filter((_, j) => j !== i) }))}
                className="w-tap h-tap rounded-full bg-white/[0.05] text-ink-4 hover:text-state-danger shrink-0 active:scale-95 transition-all duration-150"
                aria-label={`Remove ${d.name || `day ${i + 1}`}`}
              >
                &times;
              </button>
            )}
            <span className="text-ink-4 shrink-0" aria-hidden="true">&rsaquo;</span>
          </div>
        ))}
      </div>

      <button
        onClick={() => setProgram((p) => ({ ...p, days: [...p.days, { name: `Day ${p.days.length + 1}`, exercises: [] }] }))}
        disabled={program.days.length >= 7}
        className="min-h-tap w-full mt-2 py-3 rounded-card bg-white/[0.04] border border-white/[0.07] text-ink-3 text-label font-display font-bold uppercase tracking-wide hover:text-ink-2 disabled:opacity-30 transition-colors duration-200"
      >
        + Add a day
      </button>

      {!block.ok && <p className="text-state-warning/90 text-label font-body mt-4 text-center">{block.reason}</p>}

      {/* A live second pair of eyes. Always reachable, never in the way —
          tapping it opens the full review with the volume bars. */}
      {block.ok && (
        <button
          onClick={() => setReviewing(true)}
          className="min-h-tap w-full mt-4 px-4 py-3 rounded-card bg-white/[0.03] border border-white/[0.07] text-left hover:bg-white/[0.06] transition-colors duration-200"
        >
          <span className="flex items-center gap-2">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                warnCount > 0 ? 'bg-state-warning' : 'bg-state-success'
              }`}
            />
            <span className="flex-1 text-ink-2 text-label font-body">
              {healthSummary(health.findings) ?? 'Looks balanced — all six groups covered'}
            </span>
            <span className="text-ink-4 text-label shrink-0">Review &rsaquo;</span>
          </span>
        </button>
      )}

      <div className="flex gap-2 mt-3">
        <button
          onClick={onCancel}
          className="min-h-tap px-5 py-3.5 rounded-control bg-white/[0.06] text-ink-2 text-label font-display font-bold uppercase tracking-wide hover:bg-white/[0.10] active:scale-[0.98] transition-all duration-200"
        >
          Cancel
        </button>
        <button
          onClick={attemptSave}
          disabled={!block.ok || saving}
          className="min-h-tap flex-1 py-3.5 rounded-control bg-brand-orangefill text-white text-label font-display font-bold uppercase tracking-wide hover:bg-brand-orangefillhover active:scale-[0.98] transition-all duration-200 disabled:opacity-40"
        >
          {saving ? 'Saving…' : saveLabel}
        </button>
      </div>

      <AnimatePresence>
        {reviewing && (
          <ProgramReview
            findings={health.findings}
            volume={health.volume}
            trainingDays={trainingDays}
            saving={saving}
            saveLabel={saveLabel}
            onSave={() => {
              setReviewing(false)
              onSave(program)
            }}
            onBack={() => setReviewing(false)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}
