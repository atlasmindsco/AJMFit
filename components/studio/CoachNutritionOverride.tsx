'use client'

import { useState } from 'react'
import { motion } from 'framer-motion'

/**
 * Coach-facing override for a client's macro targets.
 *
 * FOR THREE MONTHS NOTHING RENDERED THIS. It arrived in 7c70275 with the
 * nutrition goals system, complete with its /api/nutrition/override route and
 * eight database columns, and no page, layout or component ever imported it.
 * Every design audit found it and called it the app's last light-themed
 * holdout; it was not a holdout, it was a finished feature nobody could reach.
 *
 * Anthony chose to finish it rather than drop it, on 29 December 2026. It now
 * renders on app/luffy/nutrition under the review queue, which is where it
 * belongs: the queue is the engine proposing a change for him to approve, and
 * this is him making one without the engine. Since the weekly review cannot
 * currently run for a single client, this panel is the only way a target
 * actually moves.
 *
 * Converted to the 2.0 dark tokens at the same time. The number inputs got an
 * explicit text-ink: they carried a background and a border and NO text
 * colour, which on a dark surface renders navy on black -- exactly the bug
 * Anthony reported on the food screen, waiting to happen again.
 */
interface CoachNutritionOverrideProps {
  userId: string
  currentTargets: {
    calories: number
    protein: number
    carbs: number
    fats: number
  }
  customTargets: {
    calories: number | null
    protein: number | null
    carbs: number | null
    fats: number | null
  }
  onSaved: () => void
}

export default function CoachNutritionOverride({
  userId,
  currentTargets,
  customTargets,
  onSaved,
}: CoachNutritionOverrideProps) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const [overrides, setOverrides] = useState({
    calories: customTargets.calories ?? currentTargets.calories,
    protein: customTargets.protein ?? currentTargets.protein,
    carbs: customTargets.carbs ?? currentTargets.carbs,
    fats: customTargets.fats ?? currentTargets.fats,
  })

  const hasOverrides =
    customTargets.calories !== null ||
    customTargets.protein !== null ||
    customTargets.carbs !== null ||
    customTargets.fats !== null

  const handleSubmit = async () => {
    setLoading(true)
    setError('')

    try {
      const response = await fetch(`/api/nutrition/override`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId,
          targets: {
            calories: overrides.calories,
            protein: overrides.protein,
            carbs: overrides.carbs,
            fats: overrides.fats,
          },
        }),
      })

      if (!response.ok) {
        const data = await response.json()
        throw new Error(data.error || 'Failed to save overrides')
      }

      setOpen(false)
      onSaved()
    } catch (err: any) {
      setError(err.message || 'Something went wrong')
    } finally {
      setLoading(false)
    }
  }

  const handleClear = async () => {
    if (!confirm('Clear all custom overrides and return to calculated values?')) return

    setLoading(true)
    try {
      const response = await fetch(`/api/nutrition/override`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      })

      if (!response.ok) throw new Error('Failed to clear overrides')

      setOpen(false)
      onSaved()
    } catch (err: any) {
      setError(err.message || 'Something went wrong')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-3">
      {hasOverrides && (
        <div className="bg-brand-gold/10 border border-brand-gold/30 rounded-control p-3">
          <p className="text-label font-display uppercase tracking-[0.1em] text-brand-gold font-semibold">
            Coach Override Active
          </p>
          <p className="text-label text-ink-2 mt-1">
            Custom targets: {overrides.calories} cal | {overrides.protein}g P | {overrides.carbs}g C |{' '}
            {overrides.fats}g F
          </p>
        </div>
      )}

      <button
        onClick={() => setOpen(!open)}
        className="min-h-tap flex items-center justify-center w-full py-2.5 bg-brand-bluefill hover:bg-brand-blue text-white font-display font-semibold text-label uppercase tracking-[0.1em] rounded-control transition-all"
      >
        {open ? 'Close Override' : hasOverrides ? 'Edit Override' : 'Set Custom Targets'}
      </button>

      {open && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-surface-raised border border-white/[0.06] rounded-control p-5 space-y-4"
        >
          <p className="text-label text-ink-3 font-body">
            Calculated values: {currentTargets.calories} cal | {currentTargets.protein}g P |{' '}
            {currentTargets.carbs}g C | {currentTargets.fats}g F
          </p>

          <div className="grid grid-cols-2 gap-3">
            {/* Calories */}
            <div>
              <label className="block text-label font-display uppercase tracking-[0.1em] text-ink-2 mb-1">
                Calories
              </label>
              <input
                type="number"
                value={overrides.calories}
                onChange={(e) => setOverrides((prev) => ({ ...prev, calories: parseInt(e.target.value) }))}
                className="min-h-tap w-full px-3 py-2 bg-surface-overlay border border-white/[0.10] rounded font-body text-body text-ink focus:outline-none focus:border-brand-blueink"
              />
            </div>

            {/* Protein */}
            <div>
              <label className="block text-label font-display uppercase tracking-[0.1em] text-ink-2 mb-1">
                Protein (g)
              </label>
              <input
                type="number"
                value={overrides.protein}
                onChange={(e) => setOverrides((prev) => ({ ...prev, protein: parseInt(e.target.value) }))}
                className="min-h-tap w-full px-3 py-2 bg-surface-overlay border border-white/[0.10] rounded font-body text-body text-ink focus:outline-none focus:border-brand-blueink"
              />
            </div>

            {/* Carbs */}
            <div>
              <label className="block text-label font-display uppercase tracking-[0.1em] text-ink-2 mb-1">
                Carbs (g)
              </label>
              <input
                type="number"
                value={overrides.carbs}
                onChange={(e) => setOverrides((prev) => ({ ...prev, carbs: parseInt(e.target.value) }))}
                className="min-h-tap w-full px-3 py-2 bg-surface-overlay border border-white/[0.10] rounded font-body text-body text-ink focus:outline-none focus:border-brand-blueink"
              />
            </div>

            {/* Fats */}
            <div>
              <label className="block text-label font-display uppercase tracking-[0.1em] text-ink-2 mb-1">
                Fats (g)
              </label>
              <input
                type="number"
                value={overrides.fats}
                onChange={(e) => setOverrides((prev) => ({ ...prev, fats: parseInt(e.target.value) }))}
                className="min-h-tap w-full px-3 py-2 bg-surface-overlay border border-white/[0.10] rounded font-body text-body text-ink focus:outline-none focus:border-brand-blueink"
              />
            </div>
          </div>

          {error && <p className="text-label text-state-dangerlight">{error}</p>}

          <div className="flex gap-2">
            <button
              onClick={() => setOpen(false)}
              className="min-h-tap flex-1 py-2 bg-surface-overlay hover:bg-white/[0.08] text-ink font-display font-semibold text-label uppercase tracking-[0.1em] rounded transition-colors"
            >
              Cancel
            </button>
            {hasOverrides && (
              <button
                onClick={handleClear}
                disabled={loading}
                className="min-h-tap flex-1 py-2 bg-state-danger/10 hover:bg-state-danger/20 disabled:opacity-60 text-state-dangerlight font-display font-semibold text-label uppercase tracking-[0.1em] rounded transition-colors"
              >
                Clear
              </button>
            )}
            <button
              onClick={handleSubmit}
              disabled={loading}
              className="min-h-tap flex-1 py-2 bg-brand-bluefill hover:bg-brand-blue disabled:opacity-60 text-white font-display font-semibold text-label uppercase tracking-[0.1em] rounded transition-colors"
            >
              {loading ? 'Saving...' : 'Apply'}
            </button>
          </div>
        </motion.div>
      )}
    </div>
  )
}
