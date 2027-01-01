'use client'

import { motion, AnimatePresence } from 'framer-motion'
import { useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { getCurrentUserId } from '@/lib/current-user'
import {
  needsEstimateMark,
  sourceLabel,
  reviewFoodLog,
  type FoodLogSource,
} from '@/lib/food-log-quality'
import { provenanceShortLabel, type FoodProvenance } from '@/lib/food-provenance'
import { CALORIES_PER_POUND } from '@/lib/nutrition-goals'
import { weeklyIntake, onTargetDays } from '@/lib/log-completeness'
import ResumeSession from '@/components/studio/ResumeSession'
import MacroRing from '@/components/ui/MacroRing'
import { remaining, eatenLine } from '@/lib/remaining'
/* The same refusal the My plan tab shows. Imported rather than reworded: a
   card on Today that invites a client to build a plan the builder will then
   refuse is worse than no card, and two copies of the reason drift. */
import { blockersFor } from '@/lib/meal-plan'
import type { Allergen, FoodPreferences } from '@/lib/food-preferences'
import UnitPickerSheet from '@/components/studio/UnitPickerSheet'
import { fadeIn } from '@/lib/animations'

const BarcodeScanner = dynamic(() => import('@/components/studio/BarcodeScanner'), { ssr: false })
const FoodSearchSheet = dynamic(() => import('@/components/studio/FoodSearchSheet'), { ssr: false })
import {
  fetchTargets,
  fetchNutritionSetup,
  fetchMeals,
  fetchTodaysLogs,
  fetchDailyLog,
  fetchWeeklyCalories,
  fetchLatestTargetChange,
  fetchRecentFoods,
  ensureDefaultMeals,
  addFoodLogSafely,
  addFoodLog as addFoodLogSafelyRaw,
  updateFoodLog,
  deleteFoodLog,
  setWater,
  sumTotals,
  type MacroTargets,
  type MealRow,
  type FoodLogRow,
  type DailyCalories,
  type TargetChangeNote,
  type RecentFood,
} from '@/lib/nutrition'
import { flushFoodQueue, pendingFoodCount, dropPendingFood } from '@/lib/food-queue'
import FoodGuide, { type FoodGuideTab } from '@/components/studio/nutrition/FoodGuide'
import MyPlan from '@/components/studio/nutrition/MyPlan'
import Recommends from '@/components/studio/nutrition/Recommends'
import {
  calculateBMR,
  calculateMaintenanceCalories,
  type ActivityLevel,
  type Sex,
  WATER_GOAL_OZ,
} from '@/lib/nutrition-goals'
import {
  UNITS,
  defaultUnitFor,
  formatServing,
  parseServing,
  unitsFor,
  type UnitKey,
} from '@/lib/servings'
import { macrosForAmount, VOLUME_UNIT_KEYS, type LabelBasis } from '@/lib/label-scaling'
import { useRouter } from 'next/navigation'

/** Per-viewer display preference. Never anything the coach needs to read. */
const MACRO_PREF_KEY = 'ajmfit_show_all_macros'

const DEFAULT_TARGETS: MacroTargets = { calories: 2000, protein: 150, carbs: 250, fats: 70 }


function formatTime(time: string | null) {
  if (!time) return ''
  const [h, m] = time.split(':')
  const hour = parseInt(h)
  const ampm = hour >= 12 ? 'PM' : 'AM'
  const displayHour = hour % 12 === 0 ? 12 : hour % 12
  return `${displayHour}:${m} ${ampm}`
}


type NutritionSection = 'today' | 'myplan' | FoodGuideTab | 'recommends'

/**
 * One row of tabs for the whole of nutrition.
 *
 * There were three destinations: the tracker at /studio/nutrition, the food
 * guide at /studio/food, and the target wizard. Worse, the nav item called
 * "Food" opened the tracker while the one called "Meals" opened the guide —
 * two labels pointing at each other's screens. Setting targets is a wizard and
 * stays its own route; these two are browsing and belong together.
 */
function NutritionTabs({
  section,
  onSection,
}: {
  section: NutritionSection
  onSection: (s: NutritionSection) => void
}) {
  const tabs: Array<[NutritionSection, string]> = [
    ['today', 'Today'],
    // Second, because it is the thing a client comes here to be told. The
    // meal library is browsing; this is an answer.
    ['myplan', 'My plan'],
    ['meals', 'Meal ideas'],
    ['portions', 'Portions'],
    ['situations', 'Eating out'],
    // Last, and named for the person rather than the product category. A tab
    // called "Supplements" reads as inventory; a shortlist reads as advice.
    ['recommends', 'AJM recommends'],
  ]
  return (
    <div className="flex gap-2 mb-5 overflow-x-auto pb-1 -mx-1 px-1">
      {tabs.map(([value, label]) => (
        <button
          key={value}
          onClick={() => onSection(value)}
          aria-pressed={section === value}
          className={`min-h-tap inline-flex items-center justify-center shrink-0 px-4 py-2.5 rounded-control text-label font-display font-bold uppercase tracking-wide border transition-colors ${
            section === value
              ? 'bg-brand-orangefill border-brand-orangefill text-white shadow-sm'
              : 'bg-surface-raised border-white/[0.14] text-ink hover:border-white/[0.22] hover:bg-white/[0.06]'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export default function NutritionPage() {
  const router = useRouter()
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [targets, setTargets] = useState<MacroTargets>(DEFAULT_TARGETS)
  const [meals, setMeals] = useState<MealRow[]>([])
  const [logs, setLogs] = useState<FoodLogRow[]>([])
  const [waterOz, setWaterOz] = useState(0)
  const [weekly, setWeekly] = useState<DailyCalories[]>([])
  const [expandedMeal, setExpandedMeal] = useState<string | null>(null)
  const [addingToMeal, setAddingToMeal] = useState<string | null>(null)
  const [searchMealId, setSearchMealId] = useState<string | null>(null)
  const [addForm, setAddForm] = useState({ name: '', calories: '', protein: '', carbs: '', fats: '', serving: '', quantity: '1' })
  const [submitting, setSubmitting] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState({ quantity: '1', calories: '', protein: '', carbs: '', fats: '' })
  const [analyzing, setAnalyzing] = useState<string | null>(null)
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const [analysisSource, setAnalysisSource] = useState<'usda' | 'mixed' | 'gpt' | 'off' | null>(null)
  /*
   * Which USDA dataset answered, when one did. Null means the app cannot say,
   * and the badge falls back to the unspecific-but-true "USDA data" rather
   * than the old "USDA verified" -- see lib/food-provenance.ts for why that
   * word was wrong on a manufacturer's label submission.
   */
  const [analysisProvenance, setAnalysisProvenance] = useState<FoodProvenance | null>(null)
  const [analysisComponents, setAnalysisComponents] = useState<Array<{ name: string; grams: number; source: 'usda' | 'gpt' | 'off' }>>([])
  const [analysisConfidence, setAnalysisConfidence] = useState<'high' | 'medium' | 'low' | null>(null)
  /* What is wrong with a scanned record, in plain words, or null when nothing
     is. Set on the barcode path only; see lib/food-quality.ts. */
  const [analysisQualityNote, setAnalysisQualityNote] = useState<string | null>(null)
  const [typedLookupActive, setTypedLookupActive] = useState(false)
  /** Amount and unit are chosen separately; the stored serving string is built from them. */
  const [servingAmount, setServingAmount] = useState('1')
  const [servingUnit, setServingUnit] = useState<UnitKey>('g')
  const [unitSheetOpen, setUnitSheetOpen] = useState(false)
  const [section, setSection] = useState<NutritionSection>('today')
  const [scanningMealId, setScanningMealId] = useState<string | null>(null)
  const lookupAbortRef = useRef<AbortController | null>(null)
  const lookupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const macroFieldsTouchedRef = useRef(false)
  /** Once the client picks a unit, stop re-guessing it from the food name. */
  const unitTouchedRef = useRef(false)
  /**
   * The scanned label, kept so changing the amount can MULTIPLY it.
   *
   * Without this the screen had no memory that its numbers came off a packet,
   * so typing a new amount re-asked a text lookup and overwrote them with an
   * estimate of a phrase. See lib/label-scaling.ts for the Kirkwood ground
   * chicken this was reported from.
   *
   * ONLY A SCANNED BARCODE SETS THIS. A photo and a typed description are both
   * estimates; multiplying an estimate would dress a guess as a measurement.
   */
  const [labelBasis, setLabelBasis] = useState<LabelBasis | null>(null)
  /*
   * A drink's label states a volume and nothing on it says what that volume
   * weighs, so grams are not on offer for one. Offering them would invite a
   * client to type 355 g against a 355 ml serving and call it a coincidence.
   */
  const volumeBasis = labelBasis?.basisUnit === 'ml'
  const unitChoices: readonly UnitKey[] = volumeBasis
    ? VOLUME_UNIT_KEYS
    : unitsFor(addForm.name)
  /*
   * On a drink, "oz" means FLUID ounces -- the bottle says "16 FL OZ" and the
   * client types 16. lib/label-scaling.ts reads it that way, so the label the
   * client reads has to say the same thing.
   */
  const unitLabel = (u: UnitKey) =>
    volumeBasis && u === 'oz' ? 'fluid ounces (fl oz)' : UNITS[u].label

  // Calories and protein are what decide the result for almost everyone.
  // Carbs and fat stay available but are off by default, because three rings
  // a client was never asked to hit mostly manufacture a feeling of failure.
  const [showAllMacros, setShowAllMacros] = useState(false)
  /* Recalculate, edit and delete used to sit on the screen itself: a gradient
     button above everything and, beside the heading, an Edit and a red Delete
     that wipes every nutrition goal. Three admin controls in front of the one
     number a client opens this screen to read, one of them destructive and a
     thumb's width from it. */
  const [settingsOpen, setSettingsOpen] = useState(false)
  /* Null means nobody has ever asked this client what they cannot eat, which
     is what the meal planner refuses on. 14 of 16 active clients on 24 Dec
     2026. */
  const [prefs, setPrefs] = useState<FoodPreferences | null>(null)
  const [maintenance, setMaintenance] = useState<number | null>(null)
  const [lastChange, setLastChange] = useState<TargetChangeNote | null>(null)
  // The foods this client actually eats, ranked by how often. Shown inline on
  // each meal so re-logging a staple is one tap, with no sheet and no keyboard.
  const [usualFoods, setUsualFoods] = useState<RecentFood[]>([])
  const [loggingUsual, setLoggingUsual] = useState<string | null>(null)
  /**
   * A food write that did not land, named so the client can see it.
   *
   * Found 24 December 2026. The workout screen queues a failed set, retries it
   * and shows a pending count. The food screen, used by the same person on the
   * same phone in the same gym, caught the error, wrote it to the console and
   * stopped the spinner. Nothing appeared and nothing was said, so a tap that
   * silently did nothing looked exactly like a tap that worked.
   *
   * Deliberately NOT a second retry queue. Saying so plainly is most of the
   * value and all of the honesty; a queue for food is a bigger piece of work
   * and it should not be bolted on while the screen is still lying about the
   * failure. This at least stops the lie.
   */
  const [logError, setLogError] = useState<string | null>(null)
  /**
   * Food logged on this phone that has not reached the server yet.
   *
   * The count drives the line at the top of the day; the id set marks the
   * individual rows, because "three waiting" with no way to tell which three
   * is a worry rather than information.
   */
  const [pendingCount, setPendingCount] = useState(0)
  const [queuedIds, setQueuedIds] = useState<Set<string>>(new Set())

  /** Record the outcome of one write. Called for successes too, deliberately:
   *  a row that lands immediately must be able to shed a pending mark it
   *  picked up on an earlier attempt. */
  const noteQueued = useCallback((id: string, queued: boolean) => {
    setQueuedIds((prev) => {
      const next = new Set(prev)
      if (queued) next.add(id)
      else next.delete(id)
      return next
    })
    setPendingCount(pendingFoodCount())
  }, [])

  /**
   * Push whatever is waiting, and say what is left.
   *
   * Runs on mount, when the browser says the connection is back, and after
   * any successful write -- a write that lands is the best evidence there is
   * that the queue is worth trying again.
   */
  const flushPending = useCallback(async () => {
    if (pendingFoodCount() === 0) return
    const { sentIds, remaining } = await flushFoodQueue((p) =>
      addFoodLogSafelyRaw(p as Parameters<typeof addFoodLogSafelyRaw>[0]),
    )
    if (sentIds.length) {
      setQueuedIds((prev) => {
        const next = new Set(prev)
        for (const id of sentIds) next.delete(id)
        return next
      })
    }
    setPendingCount(remaining)
  }, [])

  useEffect(() => {
    void flushPending()
    const onOnline = () => void flushPending()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [flushPending])

  useEffect(() => {
    try {
      setShowAllMacros(localStorage.getItem(MACRO_PREF_KEY) === '1')
    } catch {
      // Private browsing or blocked storage. The default stands.
    }
  }, [])

  const toggleMacros = () => {
    setShowAllMacros((prev) => {
      const next = !prev
      try {
        localStorage.setItem(MACRO_PREF_KEY, next ? '1' : '0')
      } catch {
        // Preference just will not persist. Not worth telling anyone about.
      }
      return next
    })
  }

  useEffect(() => {
    ;(async () => {
      const id = await getCurrentUserId()
      setUserId(id)
      if (!id) {
        setLoading(false)
        return
      }
      try {
        /* Reads only, started beside the setup check rather than after it.
           ensureDefaultMeals writes, so it still waits to know they stay. */
        const reads = Promise.all([
          fetchTargets(id),
          fetchTodaysLogs(id),
          fetchDailyLog(id),
          fetchWeeklyCalories(id),
          fetchLatestTargetChange(id),
          fetchRecentFoods(id, 10),
        ])
        reads.catch(() => undefined) // Reported where it is awaited, below.
        const setup = await fetchNutritionSetup(id)
        setPrefs({
          eatingPattern: (setup.eating_pattern ?? 'none') as FoodPreferences['eatingPattern'],
          allergens: (setup.allergens ?? []) as Allergen[],
          allergenNotes: setup.allergen_notes ?? '',
          dislikes: setup.food_dislikes ?? '',
          setAt: setup.food_prefs_set_at ?? null,
        })
        if (!setup.nutrition_goal_setup_complete) {
          router.push('/studio/setup-nutrition')
          return
        }

        const [m, [t, l, dl, w, change, usual]] = await Promise.all([ensureDefaultMeals(id), reads])
        setTargets(t)
        setMeals(m)
        setLogs(l)
        setWaterOz(dl.water_oz)
        setWeekly(w)
        setLastChange(change)
        setUsualFoods(usual)

        // Maintenance is recomputed here rather than stored, so it always
        // reflects the client's current weight. The deficit shown below is
        // measured against the target actually in force, which means it stays
        // honest when Anthony has set targets by hand.
        if (setup.current_weight && setup.height && setup.age && setup.sex && setup.activity_level) {
          const bmrValue = calculateBMR(
            Number(setup.current_weight),
            Number(setup.height),
            Number(setup.age),
            setup.sex as Sex
          )
          setMaintenance(calculateMaintenanceCalories(bmrValue, setup.activity_level as ActivityLevel))
        }
      } catch (err) {
        console.error('[Nutrition] Failed to load:', err)
      } finally {
        setLoading(false)
      }
    })()
  }, [router])

  const totals = sumTotals(logs)
  const calPct = (totals.calories / targets.calories) * 100
  const waterPct = Math.min((waterOz / WATER_GOAL_OZ) * 100, 100)

  const logsByMeal = (mealId: string) => logs.filter((l) => l.meal_id === mealId)
  /* Counted once. The headline caveat and the meal list header both say how
     many meals are in, and two counts written separately drift. */
  const mealsLogged = meals.filter((m) => logsByMeal(m.id).length > 0).length

  const resetAddState = () => {
    setAddForm({ name: '', calories: '', protein: '', carbs: '', fats: '', serving: '', quantity: '1' })
    setAddingToMeal(null)
    setAnalysisSource(null)
    setAnalysisProvenance(null)
    setAnalysisConfidence(null)
    setAnalysisQualityNote(null)
    setAnalysisError(null)
    setAnalysisComponents([])
    setLabelBasis(null)
    macroFieldsTouchedRef.current = false
    unitTouchedRef.current = false
    if (lookupTimerRef.current) clearTimeout(lookupTimerRef.current)
    lookupAbortRef.current?.abort()
    lookupAbortRef.current = null
    setTypedLookupActive(false)
    setServingAmount('1')
    setServingUnit('g')
  }

  /**
   * Picking a serving re-prices the food for that amount.
   *
   * The macro fields are marked untouched first: choosing a serving is an
   * explicit request for the right numbers, so it should override an earlier
   * manual edit rather than be blocked by it.
   */
  const applyServing = (amount: number, unit: UnitKey) => {
    const serving = formatServing(amount, unit)

    /* SCANNED A LABEL? THEN THIS IS ARITHMETIC. The packet already states what
       one serving holds and what it weighs, so every other amount is a
       multiplication: the same answer every time, no network call, nothing
       estimated. Re-reading a phrase with a model here is what turned a 16 oz
       packet of 4 x 160 into a number nowhere near 640. */
    const scaled = macrosForAmount(amount, unit, labelBasis)
    if (scaled) {
      macroFieldsTouchedRef.current = false
      setAddForm((prev) => ({
        ...prev,
        serving,
        calories: String(scaled.calories),
        protein: String(scaled.protein),
        carbs: String(scaled.carbs),
        fats: String(scaled.fats),
      }))
      /* A lookup already in flight would land after this and overwrite it. */
      if (lookupTimerRef.current) clearTimeout(lookupTimerRef.current)
      lookupAbortRef.current?.abort()
      setTypedLookupActive(false)
      return
    }

    /* No label, or a unit whose weight nobody can know (a cup of ground
       chicken). Fall back to the lookup, exactly as before. */
    setAddForm((prev) => ({ ...prev, serving }))
    const name = addForm.name.trim()
    if (serving && name.length >= 3) {
      macroFieldsTouchedRef.current = false
      runTypedLookup(`${serving} ${name}`)
    }
  }

  /**
   * What to record as the provenance of a hand-submitted row.
   *
   * Three cases, and the middle one is the one worth having. If a lookup
   * filled the fields and the client then changed them, the row's numbers are
   * no longer the lookup's, so recording 'usda' would be false. The ref that
   * tells us this already exists — runTypedLookup refuses to overwrite
   * hand-edited fields — so the distinction costs nothing to capture.
   */
  const resolveAddSource = (): FoodLogSource => {
    if (!analysisSource) return 'manual'
    return macroFieldsTouchedRef.current ? 'edited' : analysisSource
  }

  const handleAddFood = async (mealId: string) => {
    if (!userId) return
    if (!addForm.name.trim()) return

    // A BLANK CALORIE FIELD IS NOT ZERO CALORIES. This used to read
    // `parseInt(addForm.calories) || 0`, so submitting the form with the
    // macro fields empty wrote a row of four zeros that is indistinguishable
    // from a genuine zero-calorie food. Nine live rows look like that, and at
    // least one of them — a vanilla syrup at 0 calories — certainly is not.
    // A real zero-calorie food still logs fine: type 0.
    const calories = addForm.calories.trim() === '' ? NaN : Number(addForm.calories)
    if (!Number.isFinite(calories) || calories < 0) {
      setAnalysisError('Add a calorie number for this food, or 0 if it really has none.')
      return
    }

    setSubmitting(true)
    try {
      const { row: newLog, queued } = await addFoodLogSafely({
        userId,
        mealId,
        foodName: addForm.name.trim(),
        calories: Math.round(calories),
        protein: parseFloat(addForm.protein) || 0,
        carbs: parseFloat(addForm.carbs) || 0,
        fats: parseFloat(addForm.fats) || 0,
        servingSize: addForm.serving.trim() || undefined,
        source: resolveAddSource(),
        confidence: analysisConfidence,
      })
      setLogs((prev) => [...prev, newLog])
      noteQueued(newLog.id, queued)
      resetAddState()
    } catch (err) {
      console.error('[Add food] Failed:', err)
      setLogError("That didn't save. Check your signal and try again.")
    } finally {
      setSubmitting(false)
    }
  }

  /**
   * Re-log a food the client already eats, in one tap.
   *
   * Uses the macros stored on the most recent logging of that food, so it
   * needs no lookup, no network round trip to the food database, and works
   * offline-ish. The usual list is refreshed afterwards because this logging
   * changes the ranking -- eating something again should push it up.
   */
  const handleLogUsual = async (mealId: string, food: RecentFood) => {
    if (!userId) return
    const key = `${mealId}-${food.food_name}`
    setLogError(null)
    setLoggingUsual(key)
    try {
      const { row: newLog, queued } = await addFoodLogSafely({
        userId,
        mealId,
        foodName: food.food_name,
        calories: food.calories,
        protein: Number(food.protein),
        carbs: Number(food.carbs),
        fats: Number(food.fats),
        servingSize: food.serving_size ?? undefined,
        // Copied from the client's own earlier logging of this food, so the
        // numbers were not looked up again. The earlier row carries whatever
        // provenance it had; this one records how it got here.
        source: 'repeat',
      })
      setLogs((prev) => [...prev, newLog])
      noteQueued(newLog.id, queued)
      fetchRecentFoods(userId, 10).then(setUsualFoods).catch(() => {})
    } catch (err) {
      // addFoodLogSafely does not throw for a failed write -- it queues. So
      // this is something else entirely, and it really did not land.
      console.error('[Usual food] Failed to log:', err)
      setLogError(`"${food.food_name}" didn't save. Check your signal and tap it again.`)
    } finally {
      setLoggingUsual(null)
    }
  }

  const handleUpdateFood = async (id: string) => {
    setSubmitting(true)
    try {
      const updated = await updateFoodLog({
        id,
        calories: parseInt(editForm.calories) || 0,
        protein: parseFloat(editForm.protein) || 0,
        carbs: parseFloat(editForm.carbs) || 0,
        fats: parseFloat(editForm.fats) || 0,
        servingSize: editForm.quantity.trim() || undefined,
      })
      setLogs((prev) => prev.map((log) => (log.id === id ? updated : log)))
      setEditingId(null)
    } catch (err) {
      console.error('[Update food] Failed:', err)
    } finally {
      setSubmitting(false)
    }
  }

  const applyQuantityMultiplier = (log: FoodLogRow, multiplier: number) => {
    const updated = {
      ...log,
      calories: Math.round(log.calories * multiplier),
      protein: Math.round(log.protein * multiplier * 10) / 10,
      carbs: Math.round(log.carbs * multiplier * 10) / 10,
      fats: Math.round(log.fats * multiplier * 10) / 10,
    }
    setEditForm({
      quantity: log.serving_size || '',
      calories: updated.calories.toString(),
      protein: updated.protein.toString(),
      carbs: updated.carbs.toString(),
      fats: updated.fats.toString(),
    })
  }

  const handleDeleteFood = async (id: string) => {
    const prevLogs = logs
    setLogs(logs.filter((l) => l.id !== id))
    /* If it never reached the server, deleting it is just dropping it from
       the queue. Without this the next flush would upload a row the client
       had already deleted -- the worst kind of resurrection: silent, and
       counted in their day. */
    if (queuedIds.has(id)) {
      setPendingCount(dropPendingFood(id))
      setQueuedIds((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
      return
    }
    try {
      await deleteFoodLog(id)
    } catch (err) {
      console.error('[Delete food] Failed:', err)
      // The row reappears. Without a word that reads as the app undoing the
      // client's tap for no reason, which is worse than the failure itself.
      setLogs(prevLogs)
      setLogError("That didn't delete. Check your signal and try again.")
    }
  }

  const handlePhotoAnalyze = async (mealId: string, file: File) => {
    setAnalyzing(mealId)
    setAnalysisError(null)
    setAnalysisSource(null)
    setAddingToMeal(mealId)
    try {
      const formData = new FormData()
      formData.append('image', file)
      const res = await fetch('/api/analyze-food', { method: 'POST', body: formData })
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        throw new Error(errJson.error ?? `Analysis failed (${res.status})`)
      }
      const data = await res.json()
      setAddForm((prev) => ({
        ...prev,
        name: data.foodName,
        serving: data.servingSize,
        calories: String(data.calories),
        protein: String(data.protein),
        carbs: String(data.carbs),
        fats: String(data.fats),
      }))
      setAnalysisSource(data.source)
      setAnalysisProvenance(data.provenance ?? null)
      setAnalysisConfidence(data.confidence ?? null)
      setAnalysisQualityNote(data.qualityNote ?? null)
      setAnalysisComponents(data.components ?? [])
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not analyze photo'
      setAnalysisError(message)
    } finally {
      setAnalyzing(null)
    }
  }

  const runTypedLookup = (query: string) => {
    if (lookupTimerRef.current) clearTimeout(lookupTimerRef.current)
    lookupAbortRef.current?.abort()

    if (query.trim().length < 3) {
      setTypedLookupActive(false)
      return
    }
    if (macroFieldsTouchedRef.current) return

    lookupTimerRef.current = setTimeout(async () => {
      const controller = new AbortController()
      lookupAbortRef.current = controller
      setTypedLookupActive(true)
      setAnalysisError(null)
      try {
        const res = await fetch('/api/lookup-food', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: query.trim() }),
          signal: controller.signal,
        })
        if (!res.ok) {
          const errJson = await res.json().catch(() => ({}))
          throw new Error(errJson.error ?? `Lookup failed (${res.status})`)
        }
        const data = await res.json()
        if (controller.signal.aborted) return
        if (macroFieldsTouchedRef.current) return
        /* A TYPED LOOKUP IS NOT A LABEL. Its numbers are an estimate of a
           phrase, so they must not become a basis that later amounts are
           multiplied from. */
        setLabelBasis(null)
        setAddForm((prev) => ({
          ...prev,
          serving: prev.serving || data.servingSize,
          calories: String(data.calories),
          protein: String(data.protein),
          carbs: String(data.carbs),
          fats: String(data.fats),
        }))
        // Show the lookup's own serving on the controls, so what the client
        // sees matches the macros that came back with it.
        const parsed = parseServing(String(data.servingSize ?? ''))
        if (parsed && !unitTouchedRef.current) {
          setServingAmount(String(parsed.amount))
          setServingUnit(parsed.unit)
        }
        setAnalysisSource(data.source)
        setAnalysisProvenance(data.provenance ?? null)
        setAnalysisConfidence(data.confidence ?? null)
        setAnalysisQualityNote(data.qualityNote ?? null)
        setAnalysisComponents(data.components ?? [])
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
        console.error('[Typed lookup] Failed:', err)
      } finally {
        if (lookupAbortRef.current === controller) {
          setTypedLookupActive(false)
          lookupAbortRef.current = null
        }
      }
    }, 600)
  }

  const handleBarcodeDetected = async (barcode: string) => {
    const mealId = scanningMealId
    setScanningMealId(null)
    if (!mealId) return
    setAddingToMeal(mealId)
    setAnalyzing(mealId)
    setAnalysisError(null)
    setAnalysisSource(null)
    setAnalysisComponents([])
    macroFieldsTouchedRef.current = false
    try {
      const res = await fetch('/api/lookup-barcode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ barcode }),
      })
      if (res.status === 404) {
        setAnalysisError(`Barcode ${barcode} not found, try the photo or type the product name.`)
        return
      }
      // Product identified, nutrition missing. Prefill the name so only the
      // numbers off the packet have to be typed — this used to come back as
      // zeros and get logged as a food with no calories in it.
      if (res.status === 422) {
        const info = await res.json().catch(() => ({}))
        if (info.foodName) {
          setAddForm((prev) => ({ ...prev, name: info.foodName }))
        }
        setAnalysisError(
          `Found ${info.foodName ?? 'the product'}, but there's no nutrition on file for it. Type the numbers off the packet.`
        )
        return
      }
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}))
        throw new Error(errJson.error ?? `Lookup failed (${res.status})`)
      }
      const data = await res.json()
      setAddForm((prev) => ({
        ...prev,
        name: data.foodName,
        serving: data.servingSize,
        calories: String(data.calories),
        protein: String(data.protein),
        carbs: String(data.carbs),
        fats: String(data.fats),
      }))
      setAnalysisSource(data.source)
      setAnalysisProvenance(data.provenance ?? null)
      setAnalysisConfidence(data.confidence ?? null)
      setAnalysisQualityNote(data.qualityNote ?? null)
      setAnalysisComponents(data.components ?? [])
      /* THE GRAM WEIGHT IS WHAT MAKES THE LABEL SCALABLE. The lookup already
         returns it on the component; it was simply never kept. Without a
         weight there is nothing to multiply, so the basis stays null and the
         old lookup behaviour applies unchanged. */
      const scannedGrams = Number(data.components?.[0]?.grams)
      /*
       * SHOW WHAT THE MACROS ARE FOR.
       *
       * The scan filled the macro boxes with the label's per-serving figures
       * and left the controls reading "1 g" -- one gram, beside numbers for a
       * 112 g serving. Typing 16 then meant 16 GRAMS: about 23 calories of a
       * 640 calorie packet, with nothing on screen to say so.
       *
       * THE LABEL TEXT IS NOT RELIABLE ENOUGH TO READ THE UNIT OFF. Checked
       * against the real serving strings this app receives, parseServing gives
       * null for "112g", "110g" and "36g" -- a bare number and g, which is the
       * commonest shape of all -- and worse, reads "1 bagel (95 g)" as ONE
       * GRAM, because it finds the g in the bracket. So the gram weight, which
       * the lookup has already worked out and which the macros are actually
       * for, is what the controls are set from.
       *
       * A unit the client would recognise off the packet wins when the text
       * does give one: "4 oz" shows as 4 oz, not 112 g.
       */
      const scannedServing = parseServing(String(data.servingSize ?? ''))
      if (!unitTouchedRef.current) {
        if (scannedServing && scannedServing.unit !== 'g') {
          setServingAmount(String(scannedServing.amount))
          setServingUnit(scannedServing.unit)
        } else if (Number.isFinite(scannedGrams) && scannedGrams > 0) {
          setServingAmount(String(scannedGrams))
          setServingUnit('g')
        }
      }
      setLabelBasis(
        Number.isFinite(scannedGrams) && scannedGrams > 0
          ? {
              calories: Number(data.calories),
              protein: Number(data.protein),
              carbs: Number(data.carbs),
              fats: Number(data.fats),
              perServing: scannedGrams,
              basisUnit: data.servingUnit === 'ml' ? 'ml' : 'g',
            }
          : null
      )
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not look up barcode'
      setAnalysisError(message)
    } finally {
      setAnalyzing(null)
    }
  }

  const adjustWater = async (ozDelta: number) => {
    if (!userId) return
    const next = Math.max(0, waterOz + ozDelta)
    setWaterOz(next)
    try {
      await setWater(userId, next)
    } catch (err) {
      console.error('[Water] Failed:', err)
    }
  }

  if (!userId && !loading) {
    return <ResumeSession title="Sign in to track your nutrition" />
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="w-8 h-8 border-2 border-white/[0.10] border-t-brand-blue rounded-full animate-spin" />
      </div>
    )
  }

  const weekMax = Math.max(targets.calories * 1.2, ...weekly.map((d) => d.calories))

  // The "what to eat" half. One row of tabs across the whole nutrition area,
  // rather than a second destination with a name that pointed at this one.
  if (section !== 'today') {
    return (
      <div className="max-w-5xl mx-auto">
        <NutritionTabs section={section} onSection={setSection} />
        {section === 'myplan' ? (
          <MyPlan targets={targets} />
        ) : section === 'recommends' ? (
          <Recommends />
        ) : (
          <FoodGuide tab={section} onTab={(t) => setSection(t)} />
        )}
      </div>
    )
  }

  /* Asked once and read twice: above the meals when it refuses, below them
     when it does not. */
  const refusal = prefs ? blockersFor(targets, prefs, 'client') : null

  return (
    <div>
      {scanningMealId && (
        <BarcodeScanner
          onDetect={handleBarcodeDetected}
          onClose={() => setScanningMealId(null)}
        />
      )}
      <AnimatePresence>
        {unitSheetOpen && (
          <UnitPickerSheet
            title="Measure in"
            selectedKey={servingUnit}
            options={unitChoices.map((u) => ({
              key: u,
              label: unitLabel(u),
              detail: null,
              calories: null,
            }))}
            onPick={(key) => {
              const u = key as UnitKey
              unitTouchedRef.current = true
              setServingUnit(u)
              const n = Number(servingAmount)
              if (Number.isFinite(n) && n > 0) applyServing(n, u)
              setUnitSheetOpen(false)
            }}
            onClose={() => setUnitSheetOpen(false)}
          />
        )}
      </AnimatePresence>
      {searchMealId && userId && (() => {
        const searchMeal = meals.find((m) => m.id === searchMealId)
        if (!searchMeal) return null
        return (
          <FoodSearchSheet
            meal={searchMeal}
            userId={userId}
            onClose={() => setSearchMealId(null)}
            onAdded={(log) => setLogs((prev) => [...prev, log])}
          />
        )
      })()}

      <NutritionTabs section={section} onSection={setSection} />

      {/* Food logged on this phone that has not reached the server yet.
          Written to reassure rather than alarm: the data is safe, the totals
          below already count it, and there is nothing for them to do. The
          failure this replaces was silence; the overcorrection would be an
          alarm about something working exactly as designed. */}
      {pendingCount > 0 && (
        <div className="mb-4 flex items-start gap-2.5 px-card py-3 rounded-card bg-surface-raised border border-white/[0.10]">
          <svg className="w-4 h-4 shrink-0 mt-0.5 text-ink-3" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
          </svg>
          <p className="text-ink-2 text-caption font-body">
            <span className="text-ink font-semibold">
              {pendingCount === 1 ? '1 food is saved on this phone' : `${pendingCount} foods are saved on this phone`}
            </span>{' '}
            and will upload on their own when you have signal. Your totals already
            count {pendingCount === 1 ? 'it' : 'them'}.
          </p>
        </div>
      )}

      <motion.div
        custom={0}
        variants={fadeIn}
        initial="hidden"
        animate="visible"
        className="relative bg-surface-raised rounded-card border border-white/[0.06] p-6 mb-6"
      >
        {settingsOpen && (
          <>
            {/* Tapping anywhere else closes it. Without this the menu can only
                be dismissed by hitting the same small gear again, which on a
                phone means aiming at a 20px target twice. */}
            <button
              className="min-h-tap inline-flex items-center justify-center fixed inset-0 z-40 cursor-default"
              aria-label="Close settings"
              onClick={() => setSettingsOpen(false)}
            />
            <div
              role="menu"
              className="absolute right-4 top-14 z-50 w-60 rounded-card bg-surface-overlay border border-white/[0.12] shadow-[0_8px_30px_rgba(0,0,0,0.5)] overflow-hidden"
            >
              <a
                href="/studio/setup-nutrition"
                role="menuitem"
                className="flex items-center min-h-tap px-4 text-ink text-label font-body hover:bg-white/[0.06] transition-colors"
              >
                Recalculate my macros
              </a>
              <a
                href="/studio/setup-nutrition?edit=true"
                role="menuitem"
                className="flex items-center min-h-tap px-4 text-ink text-label font-body border-t border-white/[0.06] hover:bg-white/[0.06] transition-colors"
              >
                Edit my numbers by hand
              </a>
              <button
                role="menuitem"
                onClick={async () => {
                  setSettingsOpen(false)
                  if (!confirm('Delete all nutrition goals and start over? This cannot be undone.')) return
                  try {
                    const res = await fetch('/api/nutrition/delete-setup', { method: 'POST' })
                    if (res.ok) {
                      router.push('/studio/setup-nutrition')
                    } else {
                      alert('Failed to delete nutrition setup')
                    }
                  } catch {
                    alert('Error deleting nutrition setup')
                  }
                }}
                className="w-full flex items-center min-h-tap px-4 text-state-dangerlight text-label font-body text-left border-t border-white/[0.06] hover:bg-state-danger/[0.10] transition-colors"
              >
                Delete and start over
              </button>
            </div>
          </>
        )}
        <div className="flex flex-col lg:flex-row lg:items-center gap-6">
          <div className="flex-1">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <h1 className="font-display font-extrabold text-xl text-ink tracking-tight">Today&apos;s Nutrition</h1>
                {/* One control instead of three. Everything that was here is
                    still here, one tap further away, which is the right depth
                    for things done once or twice a year. */}
                <button
                  onClick={() => setSettingsOpen((o) => !o)}
                  aria-expanded={settingsOpen}
                  aria-haspopup="menu"
                  aria-label="Nutrition target settings"
                  className="w-tap h-tap -m-2.5 rounded-control flex items-center justify-center text-ink-3 hover:text-ink hover:bg-white/[0.06] transition-colors"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.431l-1.003.827c-.293.241-.438.613-.43.992a7.03 7.03 0 0 1 0 .255c-.008.378.137.75.43.991l1.004.827c.424.35.534.955.26 1.43l-1.298 2.247a1.125 1.125 0 0 1-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.47 6.47 0 0 1-.22.128c-.331.183-.581.495-.644.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.431l1.004-.827c.292-.24.437-.613.43-.991a6.93 6.93 0 0 1 0-.256c.007-.378-.138-.75-.43-.991l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.248a1.125 1.125 0 0 1 1.37-.49l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.086.22-.128.332-.183.582-.495.644-.869l.214-1.28Z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                  </svg>
                </button>
              </div>
              {/* "1,320 / 2,500 kcal" used to be the headline, and the
                  remainder was printed under the bar in 12px grey. Standing in
                  a kitchen holding something, a client wants to know whether
                  they can eat it — and to find that out they were subtracting
                  1,320 from 2,500 in their head. The app did the harder
                  calculation and left them the easy one.
                  Both numbers are still here. They swapped sizes. */}
              {(() => {
                const left = remaining(totals.calories, targets.calories)
                if (!left) {
                  return (
                    <span className="text-ink text-body font-body font-semibold">
                      {totals.calories.toLocaleString()} kcal eaten
                    </span>
                  )
                }
                return (
                  <span className="text-right">
                    <span
                      className={`block font-display font-extrabold text-2xl leading-none ${
                        left.isOver ? 'text-brand-orange' : 'text-ink'
                      }`}
                    >
                      {left.label}
                    </span>
                    <span className="block text-ink-3 text-caption font-body mt-1">
                      {eatenLine(totals.calories, targets.calories)} kcal
                    </span>
                  </span>
                )
              })()}
            </div>
            <div className="w-full h-4 bg-white/[0.10] rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${calPct > 100 ? 'bg-brand-orange' : 'bg-brand-blue'}`}
                style={{ width: `${Math.min(calPct, 100)}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-3 mt-2">
              <span className="text-ink-3 text-label font-body">{Math.round(calPct)}% of daily goal</span>
              {/* The remainder moved up to be the headline. Repeating it
                  here would be the same number twice on one card. */}
              {meals.length > 0 && (
                <span className="text-ink-3 text-label font-body tabular-nums shrink-0">
                  {mealsLogged} of {meals.length} meals logged
                </span>
              )}
            </div>
            {/* An empty log is not a small appetite.
                "1,180 left" reads as a fact, and for a client who has logged
                breakfast and nothing else it is not one -- it is what is left
                of what they remembered to type in. The app cannot tell the
                difference between a light day and an unrecorded one, so it
                says which of the two it is looking at rather than quietly
                treating silence as a deficit. */}
            {mealsLogged < meals.length && (
              <p className="text-ink-3 text-body font-body mt-1.5 leading-relaxed">
                This counts only what you have logged so far today.
              </p>
            )}

            {/* Why this number is this number. A target a client does not
                understand is a target they stop following. */}
            {/* "Estimated" is not padding. The setup screen already says these
                numbers are "a starting estimate ... not a measurement of you";
                this line restated the same figure as fact, on the screen
                clients actually live on. RES-025 is explicit that the equation
                carries "noteworthy errors ... when it is applied to
                individuals", which is this exact use. */}
            {maintenance !== null && (
              <p className="text-ink-3 text-label font-body mt-3 leading-relaxed">
                You burn an estimated{' '}
                <span className="text-ink font-semibold">{maintenance.toLocaleString()}</span> kcal a
                day.{' '}
                {(() => {
                  const delta = targets.calories - maintenance
                  const lbs = Math.abs((delta * 7) / CALORIES_PER_POUND).toFixed(1)
                  if (Math.abs(delta) < 60) return 'Your target holds you roughly level.'
                  return delta < 0
                    ? `Eating ${Math.abs(delta)} under that is about ${lbs} lbs of loss a week.`
                    : `Eating ${delta} over that is about ${lbs} lbs of gain a week.`
                })()}
              </p>
            )}
          </div>

          <div className="flex flex-col items-center lg:items-end gap-3">
          <div className="flex items-center justify-around lg:justify-end gap-6 lg:gap-8">
            {[
              { label: 'Protein', current: totals.protein, goal: targets.protein, unit: 'g', color: '#3478F6' },
              ...(showAllMacros
                ? [
                    { label: 'Carbs', current: totals.carbs, goal: targets.carbs, unit: 'g', color: '#FF7825' },
                    { label: 'Fats', current: totals.fats, goal: targets.fats, unit: 'g', color: '#64748B' },
                  ]
                : []),
            ].map((macro) => (
              <div key={macro.label} className="flex flex-col items-center">
                <div className="relative">
                  {/* The bgStroke override was #E5E7EB, from when this page
                      had a white background. On a near-black card it drew a
                      bright grey circle behind every ring. The component's own
                      default is the dark-theme track. */}
                  <MacroRing current={macro.current} goal={macro.goal} color={macro.color} size={80} />
                  <div className="absolute inset-0 flex items-center justify-center">
                    {/* The ring fills as you eat; the number in the middle
                        says what is left to eat. Eaten and target are both
                        still printed underneath it. */}
                    {(() => {
                      const left = remaining(macro.current, macro.goal)
                      if (!left) {
                        return (
                          <span className="font-display font-bold text-ink text-label">
                            {Math.round(macro.current)}{macro.unit}
                          </span>
                        )
                      }
                      return (
                        <span
                          className={`font-display font-bold text-label ${
                            left.isOver ? 'text-brand-orange' : 'text-ink'
                          }`}
                        >
                          {left.isOver ? `+${left.over}` : left.left}{macro.unit}
                        </span>
                      )
                    })()}
                  </div>
                </div>
                <span className="font-body font-semibold text-ink text-label mt-1.5">{macro.label}</span>
                <span className="text-ink-3 text-caption font-body">
                  {Math.round(macro.current)} / {macro.goal}{macro.unit}
                </span>
              </div>
            ))}
          </div>
            <button
              onClick={toggleMacros}
              className="min-h-tap inline-flex items-center justify-center text-ink-3 hover:text-ink text-label font-body underline underline-offset-2 transition-colors"
            >
              {showAllMacros ? 'Hide carbs and fat' : 'Show carbs and fat'}
            </button>
          </div>
        </div>

        {/* Hydration was the LAST block on a 1,650-line screen, below the
            weekly chart, and it has never been used once -- 0 days of water
            logged by anyone, ever. Section 6 puts it at the top with calories
            and macros, which is also the only honest explanation anyone has
            for the zero.

            The buttons were 32px. They are a full tap target now. */}
        <div className="mt-5 pt-5 border-t border-white/[0.06]">
          <div className="flex items-center justify-between gap-3 mb-2">
            <div className="flex items-baseline gap-1.5 min-w-0">
              <span className="text-ink-3 text-label font-body">Water</span>
              <span className="font-display font-extrabold text-xl text-brand-blueink tabular-nums">{waterOz}</span>
              <span className="text-ink-3 text-label font-body tabular-nums">/ {WATER_GOAL_OZ} oz</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => adjustWater(-8)}
                className="w-tap h-tap rounded-control bg-white/[0.05] border border-white/[0.10] text-ink font-display font-bold text-lg hover:bg-white/[0.08] active:scale-95 transition-all duration-150"
                aria-label="Subtract 8 oz of water"
              >
                &minus;
              </button>
              <button
                onClick={() => adjustWater(8)}
                className="w-tap h-tap rounded-control bg-brand-bluefill text-white font-display font-bold text-lg hover:bg-brand-bluefillhover active:scale-95 transition-all duration-150"
                aria-label="Add 8 oz of water"
              >
                +
              </button>
            </div>
          </div>
          <div className="w-full h-2 bg-white/[0.10] rounded-full overflow-hidden">
            <div
              className="h-full bg-brand-blue rounded-full transition-all duration-300"
              style={{ width: `${waterPct}%` }}
            />
          </div>
          <p className="text-ink-3 text-caption font-body mt-1.5">Each + is 8 oz, one cup.</p>
        </div>
      </motion.div>

      {/* Why the number moved. Shown only for a real adjustment, not for the
          setup row every client has: a permanent "here is your starting
          target" banner is noise, but a silent change is worse than noise. */}
      {lastChange?.reason && lastChange.source !== 'setup' && (
        <div className="mb-6 p-4 rounded-card bg-brand-orange/[0.05] border border-brand-orange/20">
          <div className="flex items-baseline justify-between gap-3 mb-1">
            <p className="font-display font-bold text-ink text-label">Your targets changed</p>
            <span className="shrink-0 text-ink-3 text-caption font-body">
              {new Date(lastChange.created_at).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
              })}
            </span>
          </div>
          <p className="text-ink-3 text-label font-body leading-relaxed">{lastChange.reason}</p>
        </div>
      )}

      {/* THE MEAL PLANNER, ON THE SCREEN PEOPLE ACTUALLY OPEN.
          It has produced zero plans since it shipped. It was never broken --
          it is a tab you have to know to press, and for most clients it then
          refuses, because nobody has asked them what they cannot eat. On
          24 Dec 2026 that was 14 of 16 active clients.

          So this card says which of the two situations the client is in, in
          the refusal's own words, and offers the one thing that would move
          them forward. Inviting somebody to build a plan the builder will
          turn down is worse than not mentioning it. */}
      {(() => {
        if (refusal) {
          return (
            <button
              onClick={() => setSection(refusal.blocked === 'placeholder_targets' ? 'myplan' : 'meals')}
              className="min-h-tap w-full text-left flex items-center justify-between gap-4 mb-4 p-4 rounded-card bg-brand-orange/[0.05] border border-brand-orange/20 hover:bg-brand-orange/[0.08] transition-colors"
            >
              <div className="min-w-0">
                <p className="font-display font-bold text-ink text-label">{refusal.headline}</p>
                <p className="text-ink-2 text-label font-body mt-0.5 leading-relaxed">{refusal.whatToDo}</p>
              </div>
              <span className="shrink-0 text-brand-orange font-display font-bold text-label uppercase tracking-wide">
                Fix it
              </span>
            </button>
          )
        }
        return null
      })()}

      {/* Hydration used to be the second column here. With it moved up beside
          calories and macros, the meal list and the week take the full width
          rather than sitting in two thirds of it. */}
      <div className="grid grid-cols-1 gap-4">
        <div className="space-y-4">
          <motion.div custom={1} variants={fadeIn} initial="hidden" animate="visible" className="bg-surface-raised rounded-card border border-white/[0.06]">
            <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
              <h2 className="font-display font-bold text-heading text-ink">Today&rsquo;s meals</h2>
              <span className="text-ink-3 text-label font-body">
                {mealsLogged} / {meals.length} logged
              </span>
            </div>
            <div className="divide-y divide-white/[0.06]">
              {meals.map((meal) => {
                const mealLogs = logsByMeal(meal.id)
                const mealCalories = mealLogs.reduce((sum, l) => sum + l.calories, 0)
                const isLogged = mealLogs.length > 0
                const isExpanded = expandedMeal === meal.id
                const isAdding = addingToMeal === meal.id
                return (
                  <div key={meal.id}>
                    <button
                      onClick={() => setExpandedMeal(isExpanded ? null : meal.id)}
                      className="min-h-tap w-full px-5 py-4 flex items-center justify-between hover:bg-white/[0.04] transition-colors duration-200"
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-8 h-8 rounded-control flex items-center justify-center shrink-0 ${isLogged ? 'bg-state-success/10' : 'bg-white/[0.06]'}`}>
                          {isLogged ? (
                            <svg className="w-4 h-4 text-state-success" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                            </svg>
                          ) : (
                            <svg className="w-4 h-4 text-ink-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                            </svg>
                          )}
                        </div>
                        <div className="text-left">
                          <p className="font-body font-semibold text-ink text-label">{meal.name}</p>
                          <p className="text-ink-3 text-label font-body">{formatTime(meal.scheduled_time)}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-ink text-label font-display font-bold">{mealCalories} kcal</span>
                        <svg className={`w-4 h-4 text-ink-3 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                        </svg>
                      </div>
                    </button>

                    <AnimatePresence>
                      {isExpanded && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="overflow-hidden"
                        >
                          <div className="px-5 pb-4">
                            {mealLogs.length > 0 ? (
                              <div className="bg-white/[0.04] rounded-control border border-white/[0.06] overflow-hidden">
                                <table className="w-full text-label font-body">
                                  <thead>
                                    <tr className="text-ink-3 uppercase tracking-wide">
                                      <th className="text-left px-3 py-2 font-semibold">Food</th>
                                      <th className="text-right px-3 py-2 font-semibold">Cal</th>
                                      <th className="text-right px-3 py-2 font-semibold hidden sm:table-cell">P</th>
                                      <th className="text-right px-3 py-2 font-semibold hidden sm:table-cell">C</th>
                                      <th className="text-right px-3 py-2 font-semibold hidden sm:table-cell">F</th>
                                      <th className="w-12" />
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-white/[0.06]">
                                    {mealLogs.map((item) => (
                                      <tr key={item.id} className="group">
                                        <td className="px-3 py-2 text-ink font-medium">
                                          {editingId === item.id ? (
                                            <div className="space-y-2">
                                              <input
                                                type="text"
                                                value={editForm.quantity}
                                                onChange={(e) => setEditForm({ ...editForm, quantity: e.target.value })}
                                                placeholder="Portion size (e.g. 10 oz)"
                                                className="min-h-tap text-ink px-2 py-1 border border-brand-blue/30 rounded text-body bg-surface-raised w-full"
                                              />
                                              <div className="flex gap-1">
                                                <button
                                                  onClick={() => applyQuantityMultiplier(item, 0.5)}
                                                  className="min-h-tap inline-flex items-center justify-center px-2 py-1 text-label bg-brand-blue/10 text-brand-blueink rounded hover:bg-brand-blue/20 font-semibold"
                                                >
                                                  0.5x
                                                </button>
                                                <button
                                                  onClick={() => applyQuantityMultiplier(item, 1)}
                                                  className="min-h-tap inline-flex items-center justify-center px-2 py-1 text-label bg-brand-blue/10 text-brand-blueink rounded hover:bg-brand-blue/20 font-semibold"
                                                >
                                                  1x
                                                </button>
                                                <button
                                                  onClick={() => applyQuantityMultiplier(item, 1.5)}
                                                  className="min-h-tap inline-flex items-center justify-center px-2 py-1 text-label bg-brand-blue/10 text-brand-blueink rounded hover:bg-brand-blue/20 font-semibold"
                                                >
                                                  1.5x
                                                </button>
                                                <button
                                                  onClick={() => applyQuantityMultiplier(item, 2)}
                                                  className="min-h-tap inline-flex items-center justify-center px-2 py-1 text-label bg-brand-blue/10 text-brand-blueink rounded hover:bg-brand-blue/20 font-semibold"
                                                >
                                                  2x
                                                </button>
                                              </div>
                                            </div>
                                          ) : (
                                            <>
                                              {item.food_name}
                                              {item.serving_size && (
                                                <span className="text-ink-3 text-caption ml-1">({item.serving_size})</span>
                                              )}
                                              {queuedIds.has(item.id) && (
                                                <span
                                                  className="text-ink-4 text-caption ml-1.5"
                                                  title="Saved on this phone, not uploaded yet"
                                                >
                                                  · on this phone
                                                </span>
                                              )}
                                              {/*
                                                Say so when a number is an estimate.
                                                The add form has always shown a badge
                                                at the moment of entry; once the row
                                                was saved it looked exactly like a
                                                looked-up one. A single dot, titled,
                                                not a second badge — a logged day
                                                should stay readable at a glance.
                                              */}
                                              {needsEstimateMark(item.source) && (
                                                <span
                                                  className="text-ink-3 text-caption ml-1 cursor-help"
                                                  title={sourceLabel(item.source)}
                                                  aria-label={sourceLabel(item.source)}
                                                >
                                                  ·&nbsp;est.
                                                </span>
                                              )}
                                              {/*
                                                WHEN THE TWO NUMBERS DISAGREE.

                                                32 live rows state calories
                                                that their own macros cannot
                                                make -- one says 110 and its
                                                macros come to 227. Both
                                                numbers are then counted: the
                                                calories against the day's
                                                target, the protein against the
                                                protein goal. One of them is
                                                simply wrong.

                                                reviewFoodLog has been able to
                                                spot these since the food
                                                quality work, is tested, and
                                                had ZERO callers -- the
                                                detection existed and ran
                                                nowhere, which is why nobody
                                                ever saw one. This is the
                                                caller.

                                                A dot rather than a banner, and
                                                only for the 'warn' level, so a
                                                day's log stays readable. The
                                                row is already tappable to
                                                edit, which is the fix, so this
                                                points at it rather than
                                                explaining it.
                                              */}
                                              {reviewFoodLog({
                                                foodName: item.food_name,
                                                calories: Number(item.calories),
                                                protein: Number(item.protein),
                                                carbs: Number(item.carbs),
                                                fats: Number(item.fats),
                                                source: item.source,
                                                servingSize: item.serving_size,
                                              }).some(
                                                (f) =>
                                                  f.code === 'macros_disagree' &&
                                                  f.severity === 'warn'
                                              ) && (
                                                <span
                                                  className="text-state-dangerlight text-caption ml-1 cursor-help"
                                                  title="The calories and the macros on this entry don't match. Tap to check it."
                                                  aria-label="The calories and the macros on this entry don't match. Tap to check it."
                                                >
                                                  ·&nbsp;check
                                                </span>
                                              )}
                                            </>
                                          )}
                                        </td>
                                        <td className="px-3 py-2 text-right text-ink">
                                          {editingId === item.id ? (
                                            <input
                                              type="number"
                                              value={editForm.calories}
                                              onChange={(e) => setEditForm({ ...editForm, calories: e.target.value })}
                                              placeholder="0"
                                              className="text-ink px-2 min-h-tap border border-brand-blue/30 rounded text-body bg-surface-raised w-20 text-right"
                                            />
                                          ) : (
                                            item.calories
                                          )}
                                        </td>
                                        <td className="px-3 py-2 text-right text-brand-blueink hidden sm:table-cell">
                                          {editingId === item.id ? (
                                            <input
                                              type="number"
                                              value={editForm.protein}
                                              onChange={(e) => setEditForm({ ...editForm, protein: e.target.value })}
                                              placeholder="0"
                                              className="text-ink px-2 min-h-tap border border-brand-blue/30 rounded text-body bg-surface-raised w-16 text-right"
                                            />
                                          ) : (
                                            `${item.protein}g`
                                          )}
                                        </td>
                                        <td className="px-3 py-2 text-right text-brand-orange hidden sm:table-cell">
                                          {editingId === item.id ? (
                                            <input
                                              type="number"
                                              value={editForm.carbs}
                                              onChange={(e) => setEditForm({ ...editForm, carbs: e.target.value })}
                                              placeholder="0"
                                              className="text-ink px-2 min-h-tap border border-brand-blue/30 rounded text-body bg-surface-raised w-16 text-right"
                                            />
                                          ) : (
                                            `${item.carbs}g`
                                          )}
                                        </td>
                                        <td className="px-3 py-2 text-right text-ink-3 hidden sm:table-cell">
                                          {editingId === item.id ? (
                                            <input
                                              type="number"
                                              value={editForm.fats}
                                              onChange={(e) => setEditForm({ ...editForm, fats: e.target.value })}
                                              placeholder="0"
                                              className="text-ink px-2 min-h-tap border border-brand-blue/30 rounded text-body bg-surface-raised w-16 text-right"
                                            />
                                          ) : (
                                            `${item.fats}g`
                                          )}
                                        </td>
                                        <td className="px-2 py-2 text-right">
                                          {editingId === item.id ? (
                                            <div className="flex gap-1 justify-end">
                                              <button
                                                onClick={() => handleUpdateFood(item.id)}
                                                disabled={submitting}
                                                className="min-h-tap inline-flex items-center justify-center text-state-success hover:text-state-success disabled:opacity-50 font-semibold text-label"
                                              >
                                                Save
                                              </button>
                                              <button
                                                onClick={() => setEditingId(null)}
                                                className="min-h-tap inline-flex items-center justify-center text-ink-3 hover:text-ink font-semibold text-label"
                                              >
                                                Cancel
                                              </button>
                                            </div>
                                          ) : (
                                            <div className="flex gap-2 justify-end opacity-0 group-hover:opacity-100 transition-opacity duration-150">
                                              <button
                                                onClick={() => {
                                                  setEditingId(item.id)
                                                  setEditForm({
                                                    quantity: item.serving_size || '',
                                                    calories: item.calories.toString(),
                                                    protein: item.protein.toString(),
                                                    carbs: item.carbs.toString(),
                                                    fats: item.fats.toString(),
                                                  })
                                                }}
                                                className="min-h-tap inline-flex items-center justify-center text-brand-blueink hover:text-brand-bluedark text-label font-semibold"
                                              >
                                                Edit
                                              </button>
                                              <button
                                                onClick={() => handleDeleteFood(item.id)}
                                                className="min-h-tap inline-flex items-center justify-center text-state-danger hover:text-state-danger text-label font-semibold"
                                              >
                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                                                </svg>
                                              </button>
                                            </div>
                                          )}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            ) : (
                              <p className="text-ink-3 text-label font-body italic py-2">No food logged yet.</p>
                            )}

                            {isAdding ? (
                              <div className="mt-3 bg-white/[0.04] rounded-control border border-brand-blue/20 p-3">
                                {analysisSource && (
                                  <div className="mb-3 rounded border border-state-success/25 bg-state-success/[0.10] p-2">
                                    <div className="flex items-center gap-2 text-caption font-display font-bold uppercase tracking-wide text-state-success">
                                      <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                                      </svg>
                                      Auto-filled
                                      <span className={`ml-1 px-1.5 py-0.5 rounded ${
                                        /* 'off' used to sit in the green branch beside
                                           'usda' and read "Product label". Open Food Facts
                                           is neither: it is a volunteer's transcription of
                                           a label, and their own pages claim no checking of
                                           it. Green is for USDA's own measured data. */
                                        analysisSource === 'usda'
                                          ? 'bg-state-success/[0.16] text-state-success'
                                          : analysisSource === 'off'
                                          ? 'bg-white/[0.10] text-ink-2'
                                          : analysisSource === 'mixed'
                                          ? 'bg-state-warning/[0.16] text-state-warning'
                                          : 'bg-white/[0.10] text-ink'
                                      }`}>
                                        {analysisSource === 'usda'
                                          ? analysisProvenance
                                            ? provenanceShortLabel(analysisProvenance)
                                            : 'USDA data'
                                          : analysisSource === 'off'
                                          ? provenanceShortLabel(analysisProvenance ?? 'crowdsourced')
                                          : analysisSource === 'mixed'
                                          ? 'part database'
                                          : 'AI estimate'}
                                      </span>
                                    </div>
                                  </div>
                                )}
                                {/* A caveat about the RECORD, not about the client. It sits
                                    above the numbers because reading it after typing the
                                    amount is reading it too late. text-body because it is a
                                    sentence, which verify-readable-mobile enforces. */}
                                {analysisQualityNote && (
                                  <div className="mb-2 rounded-control border border-white/[0.10] bg-white/[0.04] px-3 py-2">
                                    <p className="text-body font-body text-ink-2 leading-relaxed">
                                      {analysisQualityNote}
                                    </p>
                                  </div>
                                )}
                                {analysisError && (
                                  <div className="text-state-dangerlight text-caption font-body mb-2">{analysisError}</div>
                                )}
                                <div className="grid grid-cols-1 sm:grid-cols-[2fr_1fr_1fr] gap-2 mb-2">
                                  <label className="block">
                                    <span className="block text-caption font-display font-bold uppercase tracking-wide text-ink-3 mb-1">Food</span>
                                    {/* The lookup lands ~600ms after you stop typing and fills
                                        the macros. Every setAddForm here updates from prev
                                        rather than a captured addForm: spreading the captured
                                        copy meant the next keystroke wrote back a version from
                                        before the lookup, wiping the calories that had just
                                        appeared. */}
                                    <div className="relative">
                                      <input
                                        type="text"
                                        placeholder="e.g. teriyaki chicken bowl"
                                        value={addForm.name}
                                        onChange={(e) => {
                                          const next = e.target.value
                                          setAddForm((prev) => ({ ...prev, name: next }))
                                          // Move to a unit that suits the food, but
                                          // only while the client has not picked one
                                          // themselves — overriding a deliberate
                                          // choice mid-typing would be maddening.
                                          const allowed: readonly UnitKey[] = volumeBasis
                                            ? VOLUME_UNIT_KEYS
                                            : unitsFor(next)
                                          if (!unitTouchedRef.current && !allowed.includes(servingUnit)) {
                                            setServingUnit(defaultUnitFor(next))
                                          }
                                          runTypedLookup(next)
                                        }}
                                        className="min-h-tap text-ink w-full px-3 py-2 pr-9 text-body bg-surface-raised border border-white/[0.10] rounded-control font-body focus:outline-none focus:border-brand-blueink"
                                      />
                                      {typedLookupActive && (
                                        <span className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 border-2 border-brand-blue/20 border-t-brand-blue rounded-full animate-spin" />
                                      )}
                                    </div>
                                  </label>
                                  {/* Amount and unit, separately.
                                      One flat list used to mix them together —
                                      "1 slice", "1/4 cup", "100 g" — which left
                                      exactly one gram option, so a 20g spoonful
                                      of jelly could not be entered at all, and
                                      offered slices for foods nobody slices.
                                      The unit list is now filtered to what could
                                      plausibly measure this particular food. */}
                                  <label className="block">
                                    <span className="block text-caption font-display font-bold uppercase tracking-wide text-ink-3 mb-1">
                                      How much
                                    </span>
                                    <div className="flex gap-1.5">
                                      <input
                                        type="number"
                                        inputMode="decimal"
                                        step="any"
                                        min="0"
                                        placeholder="1"
                                        value={servingAmount}
                                        onChange={(e) => {
                                          setServingAmount(e.target.value)
                                          const n = Number(e.target.value)
                                          if (Number.isFinite(n) && n > 0) {
                                            applyServing(n, servingUnit)
                                          }
                                        }}
                                        className="min-h-tap text-ink w-20 shrink-0 px-2.5 py-2 text-body bg-surface-raised border border-white/[0.10] rounded-control font-body text-center focus:outline-none focus:border-brand-blueink [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                      />
                                      {/* Opens a readable list rather than the
                                          phone's scrolling wheel of truncated
                                          labels. */}
                                      <button
                                        type="button"
                                        onClick={() => setUnitSheetOpen(true)}
                                        className="min-h-tap flex-1 min-w-0 flex items-center justify-between gap-2 px-2.5 py-2 text-body bg-surface-raised border border-white/[0.10] rounded-control font-body text-left hover:border-white/[0.22] focus:outline-none focus:border-brand-blueink transition-colors duration-150"
                                      >
                                        <span className="truncate text-ink">{unitLabel(servingUnit)}</span>
                                        <svg className="w-3.5 h-3.5 text-ink-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                          <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                                        </svg>
                                      </button>
                                    </div>
                                    {/* One-tap amounts, sized to the unit: grams
                                        offer 10/20/30, cups offer quarters. */}
                                    <div className="flex flex-wrap gap-1 mt-1.5">
                                      {UNITS[servingUnit].quick.map((q) => (
                                        <button
                                          key={q}
                                          type="button"
                                          onClick={() => {
                                            setServingAmount(String(q))
                                            applyServing(q, servingUnit)
                                          }}
                                          className={`min-h-tap inline-flex items-center justify-center px-2 py-0.5 rounded text-caption font-body transition-colors duration-150 ${
                                            Number(servingAmount) === q
                                              ? 'bg-brand-bluefill text-white'
                                              : 'bg-white/[0.06] text-ink-3 hover:bg-white/[0.10]'
                                          }`}
                                        >
                                          {formatServing(q, servingUnit)}
                                        </button>
                                      ))}
                                    </div>
                                  </label>
                                  <label className="block">
                                    <span className="block text-caption font-display font-bold uppercase tracking-wide text-ink-3 mb-1">Calories</span>
                                    <input
                                      type="number"
                                      inputMode="numeric"
                                      placeholder="kcal"
                                      value={addForm.calories}
                                      onChange={(e) => {
                                        macroFieldsTouchedRef.current = true
                                        setAddForm((prev) => ({ ...prev, calories: e.target.value }))
                                      }}
                                      className="min-h-tap text-ink w-full px-3 py-2 text-body bg-surface-raised border border-white/[0.10] rounded-control font-body focus:outline-none focus:border-brand-blueink"
                                    />
                                  </label>
                                </div>
                                <div className="grid grid-cols-3 gap-2 mb-2">
                                  <label className="block">
                                    <span className="block text-caption font-display font-bold uppercase tracking-wide text-brand-blueink mb-1">Protein (g)</span>
                                    <input
                                      type="number"
                                      inputMode="decimal"
                                      placeholder="0"
                                      value={addForm.protein}
                                      onChange={(e) => {
                                        macroFieldsTouchedRef.current = true
                                        setAddForm((prev) => ({ ...prev, protein: e.target.value }))
                                      }}
                                      className="min-h-tap text-ink w-full px-3 py-2 text-body bg-surface-raised border border-white/[0.10] rounded-control font-body focus:outline-none focus:border-brand-blueink"
                                    />
                                  </label>
                                  <label className="block">
                                    <span className="block text-caption font-display font-bold uppercase tracking-wide text-brand-orange mb-1">Carbs (g)</span>
                                    <input
                                      type="number"
                                      inputMode="decimal"
                                      placeholder="0"
                                      value={addForm.carbs}
                                      onChange={(e) => {
                                        macroFieldsTouchedRef.current = true
                                        setAddForm((prev) => ({ ...prev, carbs: e.target.value }))
                                      }}
                                      className="min-h-tap text-ink w-full px-3 py-2 text-body bg-surface-raised border border-white/[0.10] rounded-control font-body focus:outline-none focus:border-brand-blueink"
                                    />
                                  </label>
                                  <label className="block">
                                    <span className="block text-caption font-display font-bold uppercase tracking-wide text-ink-3 mb-1">Fats (g)</span>
                                    <input
                                      type="number"
                                      inputMode="decimal"
                                      placeholder="0"
                                      value={addForm.fats}
                                      onChange={(e) => {
                                        macroFieldsTouchedRef.current = true
                                        setAddForm((prev) => ({ ...prev, fats: e.target.value }))
                                      }}
                                      className="min-h-tap text-ink w-full px-3 py-2 text-body bg-surface-raised border border-white/[0.10] rounded-control font-body focus:outline-none focus:border-brand-blueink"
                                    />
                                  </label>
                                </div>
                                <div className="flex gap-2">
                                  <button
                                    onClick={() => handleAddFood(meal.id)}
                                    disabled={submitting || !addForm.name.trim()}
                                    className="min-h-tap inline-flex items-center justify-center px-4 py-2 bg-brand-bluefill text-white text-label font-display font-bold uppercase tracking-wide rounded-control hover:bg-brand-bluefillhover disabled:opacity-50 transition-colors duration-200"
                                  >
                                    {submitting ? 'Adding...' : 'Add Food'}
                                  </button>
                                  <button
                                    onClick={resetAddState}
                                    className="min-h-tap inline-flex items-center justify-center px-4 py-2 bg-surface-raised border border-white/[0.10] text-ink-3 text-label font-display font-bold uppercase tracking-wide rounded-control hover:bg-white/[0.04] transition-colors duration-200"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                              {/* What this client actually eats, ranked by how
                                  often. One tap logs it with the same portion
                                  as last time -- no sheet, no keyboard, no
                                  second trip to the barcode scanner. */}
                              {logError && (
                                <div className="mt-3 flex items-start gap-2 px-3 py-2 rounded-control bg-state-danger/10 border border-state-danger/30">
                                  <svg className="w-4 h-4 shrink-0 mt-0.5 text-state-dangerlight" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" aria-hidden="true">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" />
                                  </svg>
                                  <p className="text-state-dangerlight text-caption font-body">{logError}</p>
                                </div>
                              )}
                              {usualFoods.length > 0 && (
                                <div className="mt-3">
                                  <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-wide mb-1.5">
                                    Your usual
                                  </p>
                                  <div className="flex gap-2 overflow-x-auto pb-1.5 -mx-1 px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                                    {usualFoods.map((f) => {
                                      const key = `${meal.id}-${f.food_name}`
                                      const busy = loggingUsual === key
                                      return (
                                        <button
                                          key={f.food_name}
                                          onClick={() => handleLogUsual(meal.id, f)}
                                          disabled={loggingUsual !== null}
                                          title={`${f.food_name} · ${f.serving_size ?? '1 serving'} · eaten ${f.times}x`}
                                          className="min-h-tap inline-flex items-center justify-start shrink-0 max-w-[168px] text-left px-3 py-2 rounded-control border border-white/[0.10] bg-surface-raised hover:border-brand-blue/40 hover:bg-brand-blue/[0.03] active:scale-[0.97] disabled:opacity-50 transition-all duration-150"
                                        >
                                          <span className="block text-ink text-label font-body font-semibold truncate">
                                            {busy ? 'Adding…' : f.food_name}
                                          </span>
                                          <span className="block text-ink-3 text-caption font-body truncate">
                                            {Math.round(f.calories)} cal
                                            {f.serving_size ? ` · ${f.serving_size}` : ''}
                                            {f.times >= 3 ? ` · ${f.times}x` : ''}
                                          </span>
                                        </button>
                                      )
                                    })}
                                  </div>
                                </div>
                              )}

                              <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                                <button
                                  onClick={() => setSearchMealId(meal.id)}
                                  disabled={analyzing !== null}
                                  className="min-h-tap py-2 bg-brand-bluefill rounded-control text-white text-label font-display font-bold uppercase tracking-wide hover:bg-brand-bluefillhover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue active:scale-[0.98] transition-colors duration-200 flex items-center justify-center gap-1.5 disabled:opacity-50"
                                >
                                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                                  </svg>
                                  Search
                                </button>
                                <label className="cursor-pointer py-2 border border-dashed border-brand-orange/30 rounded-control text-brand-orange text-label font-display font-bold uppercase tracking-wide hover:bg-brand-orange/[0.04] transition-colors duration-200 flex items-center justify-center gap-1.5">
                                  {analyzing === meal.id ? (
                                    <>
                                      <span className="w-3 h-3 border-2 border-brand-orange/30 border-t-brand-orange rounded-full animate-spin" />
                                      Analyzing...
                                    </>
                                  ) : (
                                    <>
                                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 0 1 5.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 0 0-1.134-.175 2.31 2.31 0 0 1-1.64-1.055l-.823-1.316a2.192 2.192 0 0 0-1.736-1.039 48.774 48.774 0 0 0-5.232 0 2.192 2.192 0 0 0-1.736 1.039l-.821 1.316Z" />
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM18.75 10.5h.008v.008h-.008V10.5Z" />
                                      </svg>
                                      Photo
                                    </>
                                  )}
                                  <input
                                    type="file"
                                    accept="image/*"
                                    capture="environment"
                                    className="hidden"
                                    disabled={analyzing !== null}
                                    onChange={(e) => {
                                      const f = e.target.files?.[0]
                                      if (f) handlePhotoAnalyze(meal.id, f)
                                      e.target.value = ''
                                    }}
                                  />
                                </label>
                                <button
                                  onClick={() => {
                                    macroFieldsTouchedRef.current = false
                                    setScanningMealId(meal.id)
                                  }}
                                  disabled={analyzing !== null}
                                  className="min-h-tap py-2 border border-dashed border-brand-blue/30 rounded-control text-brand-blueink text-label font-display font-bold uppercase tracking-wide hover:bg-brand-blue/[0.04] transition-colors duration-200 flex items-center justify-center gap-1.5 disabled:opacity-50"
                                >
                                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 4.5v15m3-15v15m3-15v15m3-15v15m3-15v15m3-15v15M21 4.5v15" />
                                  </svg>
                                  Barcode
                                </button>
                                <button
                                  onClick={() => {
                                    macroFieldsTouchedRef.current = false
                                    setAddingToMeal(meal.id)
                                  }}
                                  className="min-h-tap inline-flex items-center justify-center py-2 border border-dashed border-white/[0.14] rounded-control text-ink-3 text-label font-display font-bold uppercase tracking-wide hover:border-brand-blue/30 hover:text-brand-blueink transition-colors duration-200"
                                >
                                  + Manual
                                </button>
                              </div>
                              </>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )
              })}
            </div>
          </motion.div>

          {/* Below the meals, not above them. These two invitations stood between
              the calories left and the place food is logged, which put the
              one daily job on this screen off the bottom of a phone. */}
          {prefs && !refusal && (
            <button
              onClick={() => setSection('myplan')}
              className="min-h-tap w-full text-left flex items-center justify-between gap-4 p-4 rounded-card bg-brand-blue/[0.05] border border-brand-blue/20 hover:bg-brand-blue/[0.08] transition-colors"
            >
              <div className="min-w-0">
                <p className="font-display font-bold text-ink text-body">Build me a day of food</p>
                <p className="text-ink-2 text-body font-body mt-0.5 leading-relaxed">
                  A full day built to your own numbers, from food you said you eat. Swap anything you
                  do not fancy and log the lot in one tap.
                </p>
              </div>
              <span className="shrink-0 text-brand-blueink font-display font-bold text-label uppercase tracking-wide">
                Open
              </span>
            </button>
          )}

          {/* The tracker answers "how much". This is the way through to "what". */}
          <button
            onClick={() => setSection('meals')}
            className="min-h-tap w-full text-left flex items-center justify-between gap-4 p-4 rounded-card bg-brand-blue/[0.05] border border-brand-blue/20 hover:bg-brand-blue/[0.08] transition-colors"
          >
            <div className="min-w-0">
              <p className="font-display font-bold text-ink text-label">Not sure what to eat?</p>
              <p className="text-ink-2 text-body font-body mt-0.5">
                Meal ideas that fit your targets, portion sizes you can judge by eye, and what to order when you
                are out.
              </p>
            </div>
            <span className="shrink-0 text-brand-blueink font-display font-bold text-label uppercase tracking-wide">
              Open
            </span>
          </button>

          <motion.div custom={2} variants={fadeIn} initial="hidden" animate="visible" className="bg-surface-raised rounded-card border border-white/[0.06]">
            <div className="px-5 py-4 border-b border-white/[0.06]">
              <h2 className="font-display font-bold text-heading text-ink">Weekly Calorie Trend</h2>
            </div>
            <div className="p-5">
              <div className="flex items-end gap-2 h-36">
                {weekly.map((day) => {
                  const heightPct = day.calories > 0 ? (day.calories / weekMax) * 100 : 0
                  const onTarget = Math.abs(day.calories - targets.calories) < targets.calories * 0.15
                  const dateObj = new Date(day.date + 'T00:00:00')
                  const label = dateObj.toLocaleDateString('en-US', { weekday: 'short' })
                  return (
                    <div key={day.date} className="flex-1 flex flex-col items-center gap-1">
                      <span className="text-caption font-display font-bold text-ink">
                        {day.calories > 0 ? day.calories : '--'}
                      </span>
                      <div className="w-full rounded-t-md overflow-hidden" style={{ height: `${Math.max(heightPct, 4)}%` }}>
                        <div
                          className={`w-full h-full rounded-t-md ${
                            day.calories === 0 ? 'bg-white/[0.10]' : onTarget ? 'bg-brand-blue' : 'bg-brand-orange'
                          }`}
                        />
                      </div>
                      <span className="text-caption font-body text-ink-3">{label}</span>
                    </div>
                  )
                })}
              </div>

              {/* The average is the headline, not any single day.
                  Consistency is a percentage rather than a streak on purpose:
                  a streak resets to zero after one bad Saturday, which is
                  exactly the all-or-nothing thinking that makes people quit.
                  "Five of the last seven" survives a bad Saturday. */}
              {/* THIS USED TO AVERAGE ANY DAY WITH A SINGLE CALORIE IN IT.
                  `weekly.filter((d) => d.calories > 0)` counted a logged apple
                  as a logged day, and three of five clients were shown an
                  average hundreds of calories below what their properly
                  logged days actually said. lib/log-completeness.ts carries
                  the rule and the measurements behind it. */}
              {(() => {
                const week = weeklyIntake(weekly)
                const target = onTargetDays(weekly, targets.calories)
                if (week.average === null && week.partialDays === 0) return null
                return (
                  <div className="mt-4 pt-4 border-t border-white/[0.06] flex flex-wrap items-baseline gap-x-6 gap-y-1.5">
                    {week.average !== null && (
                      <>
                        <p className="text-ink-3 text-label font-body">
                          Average{' '}
                          <span className="text-ink font-semibold">
                            {week.average.toLocaleString()}
                          </span>{' '}
                          cal across {week.countedDays} fully logged{' '}
                          {week.countedDays === 1 ? 'day' : 'days'}
                        </p>
                        <p className="text-ink-3 text-label font-body">
                          On target{' '}
                          <span className="text-ink font-semibold">
                            {target.onTarget} of {target.outOf}
                          </span>
                        </p>
                      </>
                    )}
                    {/* Why days are missing from the figure. A filtered average
                        shown without its exclusions is its own kind of lie. */}
                    {week.note && (
                      <p className="text-ink-3 text-body font-body w-full leading-relaxed">
                        {week.note}
                      </p>
                    )}
                    {week.average !== null && (
                      <p className="text-ink-3 text-body font-body w-full leading-relaxed">
                        The average is what moves the scale. One day either way barely registers.
                      </p>
                    )}
                  </div>
                )
              })()}
            </div>
          </motion.div>
        </div>

      </div>

      <p className="mt-8 text-ink-3 text-body font-body italic text-center max-w-2xl mx-auto leading-relaxed">
        Macro values are estimates. Photo recognition uses AI and the USDA FoodData Central database; portion sizes may be off. Always review and adjust entries to match what you actually ate.
      </p>
    </div>
  )
}
