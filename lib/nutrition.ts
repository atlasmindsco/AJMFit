import { supabase } from '@/lib/supabase'
import { resolveTargets } from '@/lib/macro-targets'
import { enqueueFood } from '@/lib/food-queue'
import { localDate, localDateDaysAgo } from '@/lib/dates'
import { trustOf, type FoodLogSource } from '@/lib/food-log-quality'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

export interface MacroTargets {
  calories: number
  protein: number
  carbs: number
  fats: number
}

export interface MealRow {
  id: string
  name: string
  scheduled_time: string | null
  meal_order: number
}

export interface FoodLogRow {
  id: string
  meal_id: string | null
  food_name: string
  calories: number
  protein: number
  carbs: number
  fats: number
  serving_size: string | null
  /**
   * Null on the 214 rows written before 6 Dec 2026, and on nothing written
   * since. Carried on the row rather than looked up separately so that any
   * surface showing a logged food can say where its numbers came from.
   */
  source: string | null
  confidence: string | null
}

/** Every food_logs read uses this, so provenance can never be dropped by one caller. */
const FOOD_LOG_COLUMNS =
  'id, meal_id, food_name, calories, protein, carbs, fats, serving_size, source, confidence'

export interface NutritionTotals {
  calories: number
  protein: number
  carbs: number
  fats: number
}

export interface DailyLogRow {
  water_oz: number
  notes: string | null
}

/** Default meals for new users, we seed these on first load. */
const DEFAULT_MEALS: Array<{ name: string; time: string; order: number }> = [
  { name: 'Breakfast', time: '07:00:00', order: 1 },
  { name: 'Snack', time: '10:00:00', order: 2 },
  { name: 'Lunch', time: '12:30:00', order: 3 },
  { name: 'Dinner', time: '19:00:00', order: 4 },
]

export interface NutritionSetupData {
  nutrition_goal_setup_complete: boolean
  current_weight: number | null
  goal_weight: number | null
  height: number | null
  age: number | null
  sex: string | null
  activity_level: string | null
  nutrition_goal: string | null
  custom_cal_target: number | null
  custom_protein_target: number | null
  custom_carb_target: number | null
  custom_fat_target: number | null
  /** When the client last answered the food preferences form. Null = never asked. */
  food_prefs_set_at: string | null
  eating_pattern: string | null
  allergens: string[] | null
  allergen_notes: string | null
  food_dislikes: string | null
}

export async function fetchTargets(userId: string): Promise<MacroTargets> {
  const { data, error } = await db
    .from('users')
    .select('daily_cal_target, protein_target, carb_target, fat_target, custom_cal_target, custom_protein_target, custom_carb_target, custom_fat_target')
    .eq('id', userId)
    .single()
  if (error || !data) throw error ?? new Error('Failed to load targets')

  // Coach overrides win over the calculated values when present.
  //
  // There used to be a fallback here that treated exactly 2,000 calories as a
  // sentinel for "the database save failed" and substituted values from
  // localStorage up to 24 hours old. It was papering over a save bug, and it
  // silently replaced the real target of any client whose calculated number
  // happened to be 2,000. A failed save should surface as a failed save.
  return resolveTargets(data)
}

export async function fetchNutritionSetup(userId: string): Promise<NutritionSetupData> {
  const { data, error } = await db
    .from('users')
    /* food_prefs_set_at rides along because it is what decides whether the
       meal planner can build anything for this client, and the Food screen
       needs to say so on the first screen rather than after a tab change.
       Null means NOBODY HAS EVER ASKED -- not "no allergies". That
       distinction is the whole reason the column exists; see
       allergiesNeverAsked in lib/meal-plan.ts. */
    .select('nutrition_goal_setup_complete, current_weight, goal_weight, height, age, sex, activity_level, nutrition_goal, custom_cal_target, custom_protein_target, custom_carb_target, custom_fat_target, food_prefs_set_at, eating_pattern, allergens, allergen_notes, food_dislikes')
    .eq('id', userId)
    .single()
  if (error || !data) throw error ?? new Error('Failed to load nutrition setup')
  return data as NutritionSetupData
}

export async function updateTargets(userId: string, targets: MacroTargets) {
  const { error } = await db
    .from('users')
    .update({
      daily_cal_target: targets.calories,
      protein_target: targets.protein,
      carb_target: targets.carbs,
      fat_target: targets.fats,
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId)
  if (error) throw error
}

export interface TargetChangeNote {
  calories: number | null
  reason: string | null
  source: string
  created_at: string
}

/**
 * The most recent change to this client's targets, so the daily page can say
 * why the number moved. A target that changes without explanation is the
 * fastest way to lose someone's trust in the whole system.
 *
 * Clients can read their own history rows; the table has no insert policy, so
 * this is read-only by construction.
 */
export async function fetchLatestTargetChange(userId: string): Promise<TargetChangeNote | null> {
  const { data, error } = await db
    .from('nutrition_target_history')
    .select('cal_target, reason, source, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
  if (error || !data?.length) return null
  const row = data[0]
  return {
    calories: row.cal_target === null ? null : Number(row.cal_target),
    reason: row.reason,
    source: row.source,
    created_at: row.created_at,
  }
}

export async function fetchMeals(userId: string): Promise<MealRow[]> {
  const { data, error } = await db
    .from('meals')
    .select('id, name, scheduled_time, meal_order')
    .eq('user_id', userId)
    .order('meal_order', { ascending: true })
  if (error) throw error
  return (data ?? []) as MealRow[]
}

/** Creates default meals if the user has none. Returns the meals (new or existing). */
export async function ensureDefaultMeals(userId: string): Promise<MealRow[]> {
  const existing = await fetchMeals(userId)
  if (existing.length > 0) return existing

  const rows = DEFAULT_MEALS.map((m) => ({
    user_id: userId,
    name: m.name,
    scheduled_time: m.time,
    meal_order: m.order,
  }))
  const { error } = await db.from('meals').insert(rows)
  if (error) throw error
  return fetchMeals(userId)
}

export async function fetchTodaysLogs(userId: string): Promise<FoodLogRow[]> {
  const today = localDate()
  const { data, error } = await db
    .from('food_logs')
    .select(FOOD_LOG_COLUMNS)
    .eq('user_id', userId)
    .eq('date', today)
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as FoodLogRow[]
}

export interface AddFoodInput {
  userId: string
  mealId: string | null
  /**
   * The row's id, decided by the caller rather than the database.
   *
   * Added 24 December 2026 so a write can be retried safely. A queued food
   * log replayed after signal returns must not become a second helping, and
   * food has no natural key to upsert on -- eating the same thing twice is a
   * real thing a person does, unlike logging the same set twice. An id the
   * client picked before the first attempt is the only thing that can tell
   * "this is the write that failed" from "this is another banana".
   *
   * Optional, and generated here when absent, so every existing caller is
   * unchanged and every write is replay-safe whether or not it ever needs to
   * be replayed.
   */
  id?: string
  /**
   * The day this was eaten, not the day it reached the server.
   *
   * A log made at 11pm on one bar of signal and flushed at 7am the next
   * morning belongs to the night before. Without this the retry would stamp
   * the morning's date and the entry would vanish from the day it was eaten
   * -- the same class of bug as the UTC default noted below, which this file
   * has already been bitten by once.
   */
  date?: string
  foodName: string
  calories: number
  protein: number
  carbs: number
  fats: number
  servingSize?: string
  /**
   * Where these numbers came from. REQUIRED, and required on purpose.
   *
   * The recognition pipeline has always returned this and the add form has
   * always shown it to the client as a badge, but addFoodLog did not accept
   * it, so all 214 rows written before 6 Dec 2026 are null. Making it a
   * required field rather than an optional one is the whole fix: an optional
   * parameter is one a new logging path forgets, and forgetting is exactly
   * what happened for the first 214 rows.
   *
   * Vocabulary and meaning: lib/food-log-quality.ts FOOD_LOG_SOURCES.
   */
  source: FoodLogSource
  /** high / medium / low from the pipeline. Null for a lookup or a typed entry. */
  confidence?: 'high' | 'medium' | 'low' | null
}

/**
 * Confidence is a report from whatever estimated the numbers.
 *
 * A database or barcode lookup did not estimate anything, so it has nothing to
 * be confident about and the column stays null. Only a source whose trust is
 * 'estimated' or 'partial' -- a model composing a dish, or a half-looked-up
 * entry -- can carry one.
 */
export function confidenceFor(
  source: FoodLogSource,
  confidence: AddFoodInput['confidence']
): 'high' | 'medium' | 'low' | null {
  if (!confidence) return null
  const trust = trustOf(source)
  return trust === 'estimated' || trust === 'partial' ? confidence : null
}

/**
 * A uuid, from the platform where it offers one.
 *
 * crypto.randomUUID needs a secure context and Safari 15.4. The fallback is
 * not cryptographically anything and does not need to be: it only has to be
 * unique enough that two food logs from one phone never collide.
 */
export function newFoodLogId(): string {
  const c = typeof globalThis !== 'undefined' ? (globalThis.crypto as Crypto | undefined) : undefined
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0
    const v = ch === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

export async function addFoodLog(input: AddFoodInput): Promise<FoodLogRow> {
  /* UPSERT, not insert, and always with an id we chose.
   *
   * The id makes a replay land on the same row instead of creating a second
   * one. Every write goes through this path, so a write that turns out to
   * need retrying is already safe to retry -- there is no separate "offline
   * write" that behaves differently from a normal one, which is the kind of
   * difference that rots. */
  const { data, error } = await db
    .from('food_logs')
    .upsert({
      id: input.id ?? newFoodLogId(),
      user_id: input.userId,
      meal_id: input.mealId,
      food_name: input.foodName,
      calories: input.calories,
      protein: input.protein,
      carbs: input.carbs,
      fats: input.fats,
      serving_size: input.servingSize ?? null,
      source: input.source,
      // Only meaningful for an estimate, and now ENFORCED rather than merely
      // asserted in a comment.
      //
      // This read `input.confidence ?? null` with the sentence below sitting
      // above it as a claim about behaviour that nothing checked. On 7 Dec a
      // client scanned a barcode and the row landed as source 'off' with
      // confidence 'high': the barcode handler captures the analyser's
      // confidence alongside every lookup, and a product label has no model
      // confidence to report. 'high' there means nothing and reads as though
      // the pipeline had judged it.
      //
      // Decided here rather than at the three call sites so no future caller
      // can reintroduce it. tools/verify-food-log-quality.ts asserts the
      // invariant against the live table, which is how this was found.
      confidence: confidenceFor(input.source, input.confidence),
      // Must be stamped explicitly. Left out, the column falls back to the
      // database default current_date, which is UTC on Supabase — so an
      // evening entry was filed under tomorrow and vanished from today the
      // moment it was saved.
      date: input.date ?? localDate(),
    }, { onConflict: 'id' })
    .select(FOOD_LOG_COLUMNS)
    .single()
  if (error || !data) throw error ?? new Error('Failed to add food')
  return data as FoodLogRow
}

/**
 * Log food, and keep it if the write does not land.
 *
 * THE ONLY WAY THE APP SHOULD WRITE FOOD. All three call sites -- the add
 * form, the one-tap usual, and the search sheet -- go through here, so there
 * is no "offline path" sitting beside a normal one waiting to drift from it.
 *
 * Never throws for a failed write. It returns the row either way and says
 * whether it is still waiting, because from the client's side a logged
 * banana is a logged banana: it is in their day, the number moved, and the
 * only honest difference is whether it has reached the server yet.
 *
 * The id and the date are decided HERE, before the first attempt, and travel
 * with the queued payload. The id is what makes a replay land on the same row
 * instead of becoming a second banana. The date is what stops an 11pm log
 * flushed at 7am being filed under the wrong day.
 */
export async function addFoodLogSafely(
  input: AddFoodInput
): Promise<{ row: FoodLogRow; queued: boolean }> {
  const id = input.id ?? newFoodLogId()
  const date = input.date ?? localDate()
  const full: AddFoodInput = { ...input, id, date }
  try {
    return { row: await addFoodLog(full), queued: false }
  } catch (err) {
    console.error('[food] write failed, holding it on the phone:', err)
    enqueueFood(id, full)
    /* Built to match what the table will hold once it lands, confidenceFor
       included -- a row that changes its own badge on refresh looks like a
       bug even when the numbers are right. */
    return {
      row: {
        id,
        meal_id: input.mealId,
        food_name: input.foodName,
        calories: input.calories,
        protein: input.protein,
        carbs: input.carbs,
        fats: input.fats,
        serving_size: input.servingSize ?? null,
        source: input.source,
        confidence: confidenceFor(input.source, input.confidence),
      },
      queued: true,
    }
  }
}

export async function deleteFoodLog(id: string) {
  const { error } = await db.from('food_logs').delete().eq('id', id)
  if (error) throw error
}

export interface UpdateFoodInput {
  id: string
  calories: number
  protein: number
  carbs: number
  fats: number
  servingSize?: string
}

export async function updateFoodLog(input: UpdateFoodInput): Promise<FoodLogRow> {
  const { data, error } = await db
    .from('food_logs')
    .update({
      calories: input.calories,
      protein: input.protein,
      carbs: input.carbs,
      fats: input.fats,
      serving_size: input.servingSize ?? null,
      // A hand edit IS a change of provenance, and the most common reason for
      // one is that the looked-up numbers were wrong for what was actually
      // eaten. Leaving the row claiming 'usda' after a client has overwritten
      // the figures would make the provenance a lie, which is worse than the
      // null it replaced. Confidence goes with it: the pipeline's confidence
      // in its own estimate says nothing about a number a person typed.
      source: 'edited' satisfies FoodLogSource,
      confidence: null,
    })
    .eq('id', input.id)
    .select(FOOD_LOG_COLUMNS)
    .single()
  if (error || !data) throw error ?? new Error('Failed to update food')
  return data as FoodLogRow
}

export interface RecentFood {
  food_name: string
  calories: number
  protein: number
  carbs: number
  fats: number
  serving_size: string | null
  /** How many times this food has been logged in the window. */
  times: number
  /** Days since it was last eaten. 0 means today. */
  daysAgo: number
}

/** Half-life of the recency weighting, in days. */
const USUAL_HALF_LIFE = 30
/** How far back to look. Long enough to learn a routine, short enough to forget an old one. */
const USUAL_WINDOW_DAYS = 90

/**
 * The foods this client actually eats, best first, for one-tap re-logging.
 *
 * Ranked by how OFTEN a food is eaten, weighted by how recently. The previous
 * version took the last 60 rows and deduped by name, which is pure recency: at
 * six entries a day that is ten days of history, and a food eaten every single
 * morning ranked no higher than one eaten once yesterday. Someone looking for
 * "the thing I always have" had to scroll past whatever they happened to try
 * last week.
 *
 * Each logging contributes 0.5 ^ (daysAgo / 30), so eating something today is
 * worth twice as much as eating it a month ago and four times as much as two
 * months ago. Frequency accumulates; a daily staple beats a one-off within a
 * few days and keeps its place, while last month's experiment fades out on its
 * own without needing to be pruned.
 *
 * The macros returned are the MOST RECENT ones for that food, not an average:
 * if a client has started having a bigger portion, the number they get back is
 * the portion they are actually eating now.
 */
export async function fetchRecentFoods(userId: string, limit = 12): Promise<RecentFood[]> {
  const since = localDateDaysAgo(USUAL_WINDOW_DAYS)
  const { data, error } = await db
    .from('food_logs')
    .select('food_name, calories, protein, carbs, fats, serving_size, date')
    .eq('user_id', userId)
    .gte('date', since)
    .order('date', { ascending: false })
    .limit(600)
  if (error) throw error

  const today = localDate()
  const dayMs = 86400000
  const daysBetween = (d: string) =>
    Math.max(0, Math.round((Date.parse(today) - Date.parse(d)) / dayMs))

  type Row = Omit<RecentFood, 'times' | 'daysAgo'> & { date: string }
  const groups = new Map<string, { score: number; times: number; newest: Row; daysAgo: number }>()

  for (const row of (data ?? []) as Row[]) {
    const key = row.food_name.trim().toLowerCase()
    if (!key) continue
    const ago = daysBetween(row.date)
    const weight = Math.pow(0.5, ago / USUAL_HALF_LIFE)
    const g = groups.get(key)
    if (!g) {
      // Rows arrive newest first, so the first one seen is the newest.
      groups.set(key, { score: weight, times: 1, newest: row, daysAgo: ago })
    } else {
      g.score += weight
      g.times += 1
    }
  }

  return Array.from(groups.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((g) => ({
      food_name: g.newest.food_name,
      calories: g.newest.calories,
      protein: g.newest.protein,
      carbs: g.newest.carbs,
      fats: g.newest.fats,
      serving_size: g.newest.serving_size,
      times: g.times,
      daysAgo: g.daysAgo,
    }))
}

export async function fetchDailyLog(userId: string): Promise<DailyLogRow> {
  const today = localDate()
  const { data, error } = await db
    .from('daily_logs')
    .select('water_oz, notes')
    .eq('user_id', userId)
    .eq('date', today)
    .maybeSingle()
  if (error) throw error
  return data ? (data as DailyLogRow) : { water_oz: 0, notes: null }
}

export async function setWater(userId: string, waterOz: number) {
  const today = localDate()
  const { error } = await db
    .from('daily_logs')
    .upsert(
      { user_id: userId, date: today, water_oz: Math.max(0, waterOz) },
      { onConflict: 'user_id,date' }
    )
  if (error) throw error
}

export interface DailyCalories {
  date: string
  calories: number
  /**
   * Distinct meal slots with an entry that day, and the number of entries.
   *
   * ADDED 29 Dec 2026, because the screen's weekly average counted any day
   * with a single calorie as a fully logged day. lib/log-completeness.ts
   * holds the rule and the measurements; it needs meal coverage, which this
   * query did not fetch. Both default to 0 for a day with nothing logged.
   */
  mealsCovered: number
  entries: number
}

export async function fetchWeeklyCalories(userId: string): Promise<DailyCalories[]> {
  const today = new Date()
  const startStr = localDateDaysAgo(6, today)
  const endStr = localDate(today)

  const { data, error } = await db
    .from('food_logs')
    .select('date, calories, meal_id')
    .eq('user_id', userId)
    .gte('date', startStr)
    .lte('date', endStr)
  if (error) throw error

  // Sum calories per day, and track which meal slots were touched. meal_id
  // points at the client's own Breakfast/Lunch/Dinner/Snack row, so counting
  // distinct ids counts distinct meals of the day. A null meal_id is counted
  // as an entry but covers no slot: it is food with no meal against it.
  const byDate: Record<string, number> = {}
  const slotsByDate: Record<string, Set<string>> = {}
  const entriesByDate: Record<string, number> = {}
  for (const row of (data ?? []) as { date: string; calories: number; meal_id: string | null }[]) {
    byDate[row.date] = (byDate[row.date] ?? 0) + row.calories
    entriesByDate[row.date] = (entriesByDate[row.date] ?? 0) + 1
    if (row.meal_id) {
      const set = slotsByDate[row.date] ?? new Set<string>()
      set.add(row.meal_id)
      slotsByDate[row.date] = set
    }
  }

  // Build 7-day array, earliest first
  const result: DailyCalories[] = []
  for (let i = 6; i >= 0; i--) {
    const key = localDateDaysAgo(i, today)
    result.push({
      date: key,
      calories: byDate[key] ?? 0,
      mealsCovered: slotsByDate[key]?.size ?? 0,
      entries: entriesByDate[key] ?? 0,
    })
  }
  return result
}

export function sumTotals(logs: FoodLogRow[]): NutritionTotals {
  return logs.reduce<NutritionTotals>(
    (acc, l) => ({
      calories: acc.calories + l.calories,
      protein: acc.protein + Number(l.protein),
      carbs: acc.carbs + Number(l.carbs),
      fats: acc.fats + Number(l.fats),
    }),
    { calories: 0, protein: 0, carbs: 0, fats: 0 }
  )
}
