/**
 * Assemble one day of meals that hits a client's own numbers.
 *
 * WHY THIS EXISTS. A client asked Anthony for a customised meal plan. Every
 * part needed to answer that already existed -- 56 meals with macros,
 * ingredients in grams, allergen tags and pattern tags, plus per-client macro
 * targets -- and nothing put them together. The coach was left doing by hand
 * what the data could do in a second.
 *
 * AND WHY IT IS A DAY, NOT A SEVEN-DAY PRESCRIPTION. lib/meal-library.ts opens
 * by saying it is "deliberately not a meal plan", and the reasoning is good:
 * "Fixed seven-day plans assume a client will eat what they are told, for
 * weeks, including the parts they dislike and the meals they cannot make on a
 * Tuesday; adherence collapses and the client concludes they failed." That
 * argument is not overturned here, it is honoured:
 *
 *   - one day, regenerable, not a locked month
 *   - every meal ships WITH its swaps attached, so choice survives contact
 *     with the page rather than requiring the client to ask for an alternative
 *   - the summary calls it a starting point, because that is what it is
 *
 * WHAT IT REFUSES TO DO. Two of the sixteen active clients' situations make an
 * auto-generated plan a lie rather than a service, and this module returns a
 * refusal instead of a plan in both:
 *
 *   - Seven of sixteen clients sit on 2000/150/250/70, the exact column
 *     defaults from 0000_base_tables.sql. Nobody worked those out for them. A
 *     plan built on a placeholder looks personal and is not, which is the
 *     thing the brief means by never reporting what was not collected.
 *   - Nought of sixteen have recorded an allergen and only two have ever
 *     opened the form. Generating somebody's food without having asked what
 *     they cannot eat is the one version of this feature that can hurt them.
 *
 * Both refusals name the fix. Neither is a dead end.
 */

import { hasUncheckableNote, type FoodPreferences } from '@/lib/food-preferences'
import {
  MEALS,
  filterMeals,
  fitsPattern,
  isSafe,
  swapsFor,
  type Meal,
  type MealSlot,
} from '@/lib/meal-library'
import { feedbackShift, type FeedbackMap } from '@/lib/meal-feedback'
import { ingredientsFor, rescalePortions, type Portion } from '@/lib/meal-portions'
import type { MacroTargets } from '@/lib/nutrition'

/**
 * The column defaults in 0000_base_tables.sql, which is what a client who has
 * never been through nutrition setup is sitting on. Kept here as data rather
 * than inline numbers so the check and the explanation cannot drift apart.
 */
export const FACTORY_TARGETS: MacroTargets = {
  calories: 2000,
  protein: 150,
  carbs: 250,
  fats: 70,
}

export type BlockerKind = 'placeholder_targets' | 'allergies_never_asked'

export interface Refusal {
  blocked: BlockerKind
  /** One sentence, for a coach, in plain words. */
  headline: string
  /** The specific next action that clears it. */
  whatToDo: string
}

export function isRefusal(x: DayPlan | Refusal): x is Refusal {
  return 'blocked' in x
}

/**
 * Sitting on every single factory default at once.
 *
 * All four, not any one. A real calculation landing on 2000 calories is
 * plausible; landing on 2000 AND 150 AND 250 AND 70 is the database speaking,
 * not a dietitian.
 */
export function onPlaceholderTargets(t: MacroTargets): boolean {
  return (
    Math.round(t.calories) === FACTORY_TARGETS.calories &&
    Math.round(t.protein) === FACTORY_TARGETS.protein &&
    Math.round(t.carbs) === FACTORY_TARGETS.carbs &&
    Math.round(t.fats) === FACTORY_TARGETS.fats
  )
}

/**
 * Never been asked about allergies.
 *
 * An empty allergen list means one of two very different things -- "I have no
 * allergies" or "nobody ever asked me" -- and only setAt tells them apart. A
 * client who answered the form and ticked nothing is safe to cook for. A
 * client who never opened it is not, and the difference is the whole reason
 * food_prefs_set_at exists.
 */
export function allergiesNeverAsked(prefs: FoodPreferences): boolean {
  return prefs.setAt === null
}

/**
 * Who is reading the refusal.
 *
 * The same two facts need two different sentences. A coach is told about a
 * client and can act on their behalf; a client is told about themselves and can
 * answer the question directly. Writing one and showing it to both produced the
 * bug this exists to fix: a client opening their own plan was told "this client
 * has never been asked what they cannot eat" -- spoken about in the third
 * person, and instructed to go and get a form answered as though they were the
 * coach.
 *
 * Default 'coach', because the coach portal's wording has been correct since it
 * shipped and nothing about it should move.
 */
export type RefusalAudience = 'coach' | 'client'

export function blockersFor(
  targets: MacroTargets,
  prefs: FoodPreferences,
  audience: RefusalAudience = 'coach',
): Refusal | null {
  if (onPlaceholderTargets(targets)) {
    return audience === 'client'
      ? {
          blocked: 'placeholder_targets',
          headline: 'Your calorie and protein numbers have not been set yet.',
          whatToDo:
            'These are the numbers every new account starts on, not yours. Finish the nutrition setup, or ask your coach to set them, and your plan will be built on your own figures.',
        }
      : {
          blocked: 'placeholder_targets',
          headline:
            'These are the app’s placeholder numbers, not this client’s — 2,000 calories with 150/250/70 is what every account starts on.',
          whatToDo:
            'Work out their actual targets first (nutrition setup, or set them yourself on their page). A plan built on these would have their name on somebody else’s numbers.',
        }
  }
  if (allergiesNeverAsked(prefs)) {
    return audience === 'client'
      ? {
          blocked: 'allergies_never_asked',
          headline: 'We have not asked what you cannot eat yet.',
          whatToDo:
            'Answer the food preferences form — it is on the Meal ideas tab and takes under a minute. We will not guess: an empty allergy list here means nobody asked, not that there is nothing to avoid.',
        }
      : {
          blocked: 'allergies_never_asked',
          headline: 'This client has never been asked what they cannot eat.',
          whatToDo:
            'Get the food preferences form answered first — it takes under a minute. An empty allergy list here means nobody asked, not that there is nothing to avoid.',
        }
  }
  return null
}

/**
 * Something true about this day that the day itself cannot show.
 *
 * Not warnings in the "are you sure?" sense -- these are facts about how much
 * the safety of the plan can be trusted, and both of them exist because the
 * filtering underneath is only as good as what it was given.
 */
export interface Caveat {
  kind: 'coach_recorded_allergies' | 'unmatched_allergy_note'
  text: string
}

export interface PlannedMeal {
  meal: Meal
  ingredients: Portion[]
  /** Alternatives at a similar calorie and protein cost, attached up front. */
  swaps: Meal[]
  /**
   * How much of this meal the client asked for. 1 is the library's own portion.
   *
   * Always present rather than optional, so nothing downstream has to guess
   * what a missing value meant. Every path that predates serving sizes sets 1
   * and therefore behaves exactly as it did.
   */
  servingFactor: number
}

export interface DayPlan {
  meals: PlannedMeal[]
  totals: MacroTargets
  /** Signed difference from target: positive means the day is over. */
  gap: MacroTargets
  /** Calories and protein both inside TOLERANCE. */
  withinTolerance: boolean
  /** How many meals the library could offer for this client at all. */
  choicesConsidered: number
  /**
   * Why the day stopped short, when it did.
   *
   * 'nothing' — it landed, or it is close enough to fix with a portion.
   * 'library' — every remaining meal would make the day WORSE, so no amount
   * of picking fixes it. This happens for real: a client on 3,200 calories and
   * 134g protein cannot be fed from a library of protein-dense meals without
   * blowing past the protein, and the answer is bigger meals or hand-raised
   * portions, not another shuffle. Saying "adjust a portion" there would send
   * a coach looking for a fix that does not exist.
   */
  limitedBy: 'nothing' | 'shape' | 'library'
  /** What the coach has to know before this goes to the client. */
  caveats: Caveat[]
}

/** A day is close enough when calories and protein are both inside a tenth. */
export const TOLERANCE = 0.1

/**
 * The two macros the band is judged on. CARBS AND FATS ARE NOT AMONG THEM, and
 * that is deliberate: calories set the direction of travel and protein protects
 * lean mass, so those are what the generator optimises. Carbs and fats fall
 * where they fall once those two are met.
 *
 * It is left that way because changing it would change which plans the
 * generator accepts, which is a change to what clients are served and not
 * something to slip into an audit. What is fixed instead is the CLAIM: see
 * driftedMacros and plainSummary below. Measured across 108 plans, 92 reported
 * being inside the band, and 9 of those 92 had carbs or fats more than a tenth
 * out, worst 15%. The arithmetic was right; the sentence was not.
 */
export const BAND_MACROS = ['calories', 'protein'] as const

/** Calories AND protein both inside tolerance. The definition of an acceptable day. */
export function withinBand(totals: MacroTargets, targets: MacroTargets): boolean {
  const off = (k: keyof MacroTargets) =>
    Math.abs(totals[k] - targets[k]) <= Math.max(1, targets[k]) * TOLERANCE
  return off('calories') && off('protein')
}

/** Up to three main meals plus this many snacks. */
export const MAX_SNACKS = 3

/**
 * How many times a day they eat.
 *
 * The library has four slots and the generator has always used all of them
 * opportunistically: three mains, then up to MAX_SNACKS snacks for as long as
 * each one moved the day CLOSER to target. That stays the default, because it
 * is what every existing caller gets and changing it silently would change
 * every day the coach screen has ever produced.
 *
 * A client who picks a shape gets exactly that shape. The two four-and-five
 * options draw their extra meals from the lunch and dinner pools rather than
 * inventing a fifth slot -- which is also the only route the library has to a
 * client on 3,200 calories, since three mains and two snacks top out around
 * 2,700. A second lunch-sized meal is a normal way to eat that much.
 */
export type MealShape = '3' | '3+1' | '3+2' | '4' | '5'

export const MEAL_SHAPES: ReadonlyArray<{
  value: MealShape
  label: string
  mains: number
  snacks: number
}> = [
  { value: '3', label: '3 meals', mains: 3, snacks: 0 },
  { value: '3+1', label: '3 meals + 1 snack', mains: 3, snacks: 1 },
  { value: '3+2', label: '3 meals + 2 snacks', mains: 3, snacks: 2 },
  { value: '4', label: '4 meals', mains: 4, snacks: 0 },
  { value: '5', label: '5 meals', mains: 5, snacks: 0 },
]

export function shapeOf(value: MealShape | null | undefined) {
  return MEAL_SHAPES.find((s) => s.value === value) ?? null
}

/**
 * The most a liking can be worth, and why it is this small.
 *
 * A like is a reason to choose between days that are ALREADY acceptable. It is
 * never a reason to feed somebody the wrong amount of food, so the bonus is
 * only applied to days inside tolerance and is capped well below the
 * OUT_OF_BAND penalty a missed target carries. A day that misses the client's
 * calories cannot be promoted over one that hits them because it contains the
 * chicken they mentioned -- and there is a check that fails if that stops
 * being arithmetically impossible.
 */
export const LIKE_BONUS_PER_MEAL = 0.05
export const MAX_LIKE_BONUS = 0.15

/* The cap is what makes the guarantee, not the band gate below it. A day that
   misses calories or protein carries OUT_OF_BAND on its distance, and the most
   a client can earn for liking the food is MAX_LIKE_BONUS -- so as long as the
   second is smaller than the first, no amount of liking can promote a day that
   feeds somebody the wrong amount. The band gate is belt and braces: removing
   it changes no outcome today, which is exactly why a check cannot prove it
   does anything. The check pins the ARITHMETIC instead. */

/** Terms a client wrote, split the same way dislikes are. */
export function likedTerms(likes: string | undefined): string[] {
  return (likes ?? '')
    .toLowerCase()
    .split(/[,;\n]/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3)
}

/**
 * How many meals in a day the client said they like.
 *
 * Matched against the meal name AND what is in it, because "chicken" should
 * find the chicken in a meal called something else. Dislikes deliberately
 * still match the name only: widening a SOFT preference is safe, widening a
 * filter that hides food could empty a client's pool without telling anyone.
 */
export function likedCount(meals: readonly Meal[], likes: string | undefined): number {
  const terms = likedTerms(likes)
  if (terms.length === 0) return 0
  return meals.filter((m) => {
    const haystack = (
      m.name +
      ' ' +
      ingredientsFor(m.id)
        .map((p) => p.food)
        .join(' ')
    ).toLowerCase()
    return terms.some((t) => haystack.includes(t))
  }).length
}

const SLOTS: MealSlot[] = ['breakfast', 'lunch', 'dinner']

const totalsOf = (meals: Meal[]): MacroTargets => ({
  calories: meals.reduce((n, m) => n + m.calories, 0),
  protein: meals.reduce((n, m) => n + m.protein, 0),
  carbs: meals.reduce((n, m) => n + m.carbs, 0),
  fats: meals.reduce((n, m) => n + m.fats, 0),
})

/**
 * Distance from target, with protein weighted heaviest.
 *
 * Protein first because it is the macro a plan is actually judged on and the
 * one a client cannot easily fix by eating a bit more of something. Calories
 * next. Carbs and fats follow the other two closely enough that chasing them
 * directly mostly produces worse food.
 */
const WEIGHTS = { calories: 1, protein: 1.5, carbs: 0.4, fats: 0.4 } as const

/**
 * Being outside the tenth that matters is a different kind of wrong.
 *
 * Without this, the weighted sum happily trades protein out of band to pull
 * calories closer: the first draft produced 2,169 calories against 2,200 --
 * excellent -- with 179g of protein against 160g, which is a day the coach
 * would have had to fix by hand. The penalty is large enough that any day
 * holding both inside the band beats any day that does not, and small enough
 * that when nothing fits the band the ranking still orders sensibly.
 */
export const OUT_OF_BAND = 1

export function distance(totals: MacroTargets, target: MacroTargets): number {
  let d = 0
  for (const k of ['calories', 'protein', 'carbs', 'fats'] as const) {
    const denom = Math.max(1, target[k])
    const off = Math.abs(totals[k] - target[k]) / denom
    d += off * WEIGHTS[k]
    if ((k === 'calories' || k === 'protein') && off > TOLERANCE) d += OUT_OF_BAND
  }
  return d
}

/**
 * Build one day for this client.
 *
 * Exhaustive over the main meals -- at a dozen or two per slot that is a few
 * thousand combinations, which is nothing -- with snacks filled in for each
 * candidate before anything is ranked. Ranking complete days rather than main
 * meals matters: the second-best breakfast-lunch-dinner can finish closer once
 * snacks land, and an earlier draft that ranked the mains alone could hand
 * back a worse day than the one behind it in the list.
 *
 * Deterministic. The same client gets the same day until somebody asks for
 * another, which is what `variant` is for, and "another" means next best
 * rather than a reshuffle.
 */
export function buildDay(
  targets: MacroTargets,
  prefs: FoodPreferences,
  opts: {
    variant?: number
    maxPrep?: number
    recordedBy?: 'coach' | null
    /** Null or absent keeps the original three-mains-plus-opportunistic-snacks day. */
    shape?: MealShape | null
  /**
   * What this client has pressed about particular meals.
   *
   * Optional, and absent means no nudge at all -- every caller that predates
   * this, the coach portal included, ranks exactly as it did.
   */
  feedback?: FeedbackMap
  /**
   * Who will read a refusal this produces. Defaults to the coach, so the coach
   * portal keeps the wording it has always had.
   */
  audience?: RefusalAudience
  } = {}
): DayPlan | Refusal {
  const refusal = blockersFor(targets, prefs, opts.audience)
  if (refusal) return refusal

  /* Two things the meal filtering cannot know about itself.
     
     The first: a coach ticking "no allergies" on a client's behalf is weaker
     evidence than the client ticking it, and once food_prefs_set_at is written
     the two are indistinguishable without this. A day built on a secondhand
     answer should look different to the person about to send it.
     
     The second: lib/food-preferences.ts has hasUncheckableNote precisely
     because a free-text note cannot be matched against meal tags. isSafe
     filters the nine structured allergens and nothing else, so "allergic to
     kiwi" in the notes field filters nothing at all. Quoting it back is the
     only honest thing this module can do with it. */
  const caveats: Caveat[] = []
  if (opts.recordedBy === 'coach') {
    caveats.push({
      kind: 'coach_recorded_allergies',
      text: 'You recorded these allergies on their behalf, not them. Worth a second check before this becomes their food.',
    })
  }
  if (hasUncheckableNote(prefs)) {
    caveats.push({
      kind: 'unmatched_allergy_note',
      text: `They wrote a note the meal tags cannot check: "${prefs.allergenNotes.trim()}". Nothing below was filtered on it -- read the meals against it yourself.`,
    })
  }

  const pool: Record<MealSlot, Meal[]> = {
    breakfast: filterMeals(prefs, { slot: 'breakfast', maxPrep: opts.maxPrep }),
    lunch: filterMeals(prefs, { slot: 'lunch', maxPrep: opts.maxPrep }),
    dinner: filterMeals(prefs, { slot: 'dinner', maxPrep: opts.maxPrep }),
    snack: filterMeals(prefs, { slot: 'snack', maxPrep: opts.maxPrep }),
  }
  const choicesConsidered = SLOTS.reduce((n, s) => n + pool[s].length, 0) + pool.snack.length

  const shape = shapeOf(opts.shape)
  /* Null shape keeps the original behaviour exactly: up to MAX_SNACKS snacks,
     each added only while it moves the day closer. Every caller that predates
     this option is in that branch. */
  const snackCap = shape ? shape.snacks : MAX_SNACKS
  const extraMains = shape ? Math.max(0, shape.mains - 3) : 0

  /* Snacks close the gap, and only while they close it. A snack that takes
     the day further from target is not added just to fill a slot. */
  const fillSnacks = (mains: Meal[]): Meal[] => {
    const chosen = [...mains]
    const used = new Set(chosen.map((m) => m.id))
    for (let i = 0; i < snackCap; i++) {
      let best: { meal: Meal; d: number } | null = null
      const current = distance(totalsOf(chosen), targets)
      for (const s of pool.snack) {
        if (used.has(s.id)) continue
        const d = distance(totalsOf([...chosen, s]), targets)
        if (d < current && (best === null || d < best.d)) best = { meal: s, d }
      }
      if (!best) break
      chosen.push(best.meal)
      used.add(best.meal.id)
    }
    return chosen
  }

  /**
   * Extra main meals, for a client who eats four or five times a day.
   *
   * Drawn from the lunch and dinner pools because those are the meal-sized
   * ones. Unlike snacks these are added even when they overshoot: the client
   * asked for five meals, and silently giving them three because the fourth
   * made the arithmetic worse would be answering a different question. The
   * overshoot then shows up honestly in the totals and the gap.
   */
  const fillExtras = (mains: Meal[]): Meal[] => {
    const chosen = [...mains]
    const used = new Set(chosen.map((m) => m.id))
    const candidates = [...pool.lunch, ...pool.dinner]
    for (let i = 0; i < extraMains; i++) {
      let best: { meal: Meal; d: number } | null = null
      for (const c of candidates) {
        if (used.has(c.id)) continue
        const d = distance(totalsOf([...chosen, c]), targets)
        if (best === null || d < best.d) best = { meal: c, d }
      }
      if (!best) break
      chosen.push(best.meal)
      used.add(best.meal.id)
    }
    return chosen
  }


  const ranked: Array<{ meals: Meal[]; d: number; score: number }> = []
  for (const b of pool.breakfast) {
    for (const l of pool.lunch) {
      for (const dn of pool.dinner) {
        const meals = fillSnacks(fillExtras([b, l, dn]))
        const d = distance(totalsOf(meals), targets)
        /* The like bonus applies ONLY to a day that already hits calories and
           protein. OUT_OF_BAND adds a whole point to a day that misses either,
           and MAX_LIKE_BONUS is 0.15, so a day the client would enjoy can
           never outrank a day that feeds them the right amount. */
        const acceptable = withinBand(totalsOf(meals), targets)
        const bonus = acceptable
          ? Math.min(MAX_LIKE_BONUS, LIKE_BONUS_PER_MEAL * likedCount(meals, prefs.likes))
          : 0
        /* What the client has actually pressed, under the same gate and for
           the same reason. A day they have asked for ranks higher and a day
           full of meals they rejected ranks lower, but neither can promote a
           day that misses calories or protein -- MAX_FEEDBACK_SHIFT is 0.3
           against OUT_OF_BAND's whole point.

           It is a NUDGE on the ordering, never a filter on the pool: every
           meal is still eligible, and a client who rejected every vegan
           breakfast gets one of them rather than a refusal. */
        const shift = acceptable && opts.feedback ? feedbackShift(meals, opts.feedback) : 0
        ranked.push({ meals, d, score: d - bonus - shift })
      }
    }
  }


  if (ranked.length === 0) {
    return {
      meals: [],
      totals: { calories: 0, protein: 0, carbs: 0, fats: 0 },
      gap: {
        calories: -targets.calories,
        protein: -targets.protein,
        carbs: -targets.carbs,
        fats: -targets.fats,
      },
      withinTolerance: false,
      choicesConsidered,
      limitedBy: 'library',
      caveats,
    }
  }

  /* Tie-break on meal ids so the order is total and the same every run, not
     whatever the sort happened to do with equal scores. */
  ranked.sort(
    (x, y) =>
      x.score - y.score ||
      x.meals
        .map((m) => m.id)
        .join()
        .localeCompare(y.meals.map((m) => m.id).join())
  )
  const chosen = ranked[Math.min(Math.max(0, opts.variant ?? 0), ranked.length - 1)].meals

  return finaliseDay(
    chosen,
    targets,
    prefs,
    caveats,
    choicesConsidered,
    pool.snack,
    shape !== null && chosen.length >= shape.mains + shape.snacks
  )
}

/**
 * Turn a set of chosen meals into a day, with its totals, gap and verdict.
 *
 * Shared by buildDay and applySwaps on purpose: a swapped day has to be
 * costed, judged and reported by exactly the same code as a generated one, or
 * the two drift and a client's screen starts showing a verdict that depends on
 * how the day was arrived at rather than what is in it.
 */
function finaliseDay(
  chosen: Meal[],
  targets: MacroTargets,
  prefs: FoodPreferences,
  caveats: Caveat[],
  choicesConsidered: number,
  snackPool: Meal[],
  /** True when the client picked a shape and the day is already full to it. */
  shapeCapped: boolean
): DayPlan {
  const totals = totalsOf(chosen)
  const gap: MacroTargets = {
    calories: totals.calories - targets.calories,
    protein: totals.protein - targets.protein,
    carbs: totals.carbs - targets.carbs,
    fats: totals.fats - targets.fats,
  }
  const within = (k: keyof MacroTargets) =>
    Math.abs(gap[k]) <= Math.max(1, targets[k]) * TOLERANCE

  /* Why it stopped short, when it did. Three different answers, because they
     call for three different things from the person reading them.

     'nothing'  — it landed, or a portion will close it.
     'shape'    — the day is short because of how many meals they asked for,
                  and another meal would fix it. Saying "the library is at its
                  wall" here would be false and would send somebody looking for
                  a fix in the wrong place; the fix is one more meal.
     'library'  — every remaining meal makes the day worse. No amount of
                  shuffling or adding helps, and the answer is bigger portions
                  or a word with the coach. */
  const used = new Set(chosen.map((m) => m.id))
  const aSnackWouldHelp = (() => {
    const current = distance(totals, targets)
    for (const s of snackPool) {
      if (used.has(s.id)) continue
      if (distance(totalsOf([...chosen, s]), targets) < current) return true
    }
    return false
  })()
  const limitedBy: DayPlan['limitedBy'] = within('calories')
    ? 'nothing'
    : aSnackWouldHelp
      ? shapeCapped
        ? 'shape'
        : 'nothing'
      : 'library'

  return {
    meals: chosen.map((meal) => ({
      meal,
      ingredients: ingredientsFor(meal.id),
      swaps: swapsFor(meal, prefs),
      servingFactor: 1,
    })),
    totals,
    gap,
    withinTolerance: withinBand(totals, targets),
    choicesConsidered,
    limitedBy,
    caveats,
  }
}

export type SwapError = 'bad_index' | 'not_offered' | 'unsafe'

export interface SwapRefusal {
  swapRefused: SwapError
  message: string
}

export function isSwapRefusal(x: DayPlan | SwapRefusal): x is SwapRefusal {
  return 'swapRefused' in x
}

/**
 * Swap one meal for another and recost the whole day.
 *
 * WHAT A CALLER IS TRUSTED WITH. A meal id, and nothing else. Every swap is
 * checked against the alternatives this day actually offered for that slot,
 * and then checked AGAIN directly against the client's allergies and diet.
 * The second check is redundant today, because swapsFor filters on both -- it
 * is there because the day swapsFor returns is the thing most likely to change
 * later, and a swap route is the one place in this feature where a caller
 * names the food. If that ever stops being filtered, this still refuses.
 *
 * Swaps apply in order and each is judged against the day AS IT STANDS, so a
 * second swap is offered the alternatives for whatever the first one put
 * there, not for the meal that is no longer in the day.
 *
 * The day is then recosted from the library by finaliseDay. Nothing carries
 * over from before the swap, so a stale total is not arithmetically possible.
 */
export function applySwaps(
  targets: MacroTargets,
  prefs: FoodPreferences,
  day: DayPlan,
  swaps: ReadonlyArray<{ index: number; mealId: string }>,
  caveats: Caveat[] = day.caveats
): DayPlan | SwapRefusal {
  const chosen = day.meals.map((m) => m.meal)

  for (const swap of swaps) {
    if (
      !Number.isInteger(swap.index) ||
      swap.index < 0 ||
      swap.index >= chosen.length
    ) {
      return { swapRefused: 'bad_index', message: 'That meal is not in this plan.' }
    }
    const current = chosen[swap.index]
    const offered = swapsFor(current, prefs)
    const replacement = MEALS.find((m) => m.id === swap.mealId)
    if (!replacement || !offered.some((o) => o.id === replacement.id)) {
      return {
        swapRefused: 'not_offered',
        message: 'That is not one of the alternatives for this meal.',
      }
    }
    /* Belt and braces. See the note above. */
    if (!isSafe(replacement, prefs.allergens) || !fitsPattern(replacement, prefs.eatingPattern)) {
      return {
        swapRefused: 'unsafe',
        message: 'That meal does not match what you can eat.',
      }
    }
    chosen[swap.index] = replacement
  }

  const snackPool = filterMeals(prefs, { slot: 'snack' })
  /* A swap never changes how many meals there are, so whatever capped the
     day before still caps it. */
  return finaliseDay(
    chosen,
    targets,
    prefs,
    caveats,
    day.choicesConsidered,
    snackPool,
    day.limitedBy === 'shape'
  )
}

export interface ShoppingItem {
  food: string
  amounts: string[]
}

/**
 * Everything the day needs, grouped by food.
 *
 * Amounts are listed rather than summed. "200g chicken breast · 150g chicken
 * breast" is true and checkable; "350g" silently assumes the two meals use the
 * same cut the same way, and a wrong total on a shopping list is worse than a
 * longer one.
 */
export function shoppingList(plan: DayPlan): ShoppingItem[] {
  const byFood = new Map<string, string[]>()
  for (const pm of plan.meals) {
    for (const ing of pm.ingredients) {
      const list = byFood.get(ing.food) ?? []
      list.push(ing.amount)
      byFood.set(ing.food, list)
    }
  }
  return Array.from(byFood.entries())
    .map(([food, amounts]) => ({ food, amounts }))
    .sort((a, b) => a.food.localeCompare(b.food))
}

/**
 * The macros OUTSIDE the band that are nonetheless more than a tenth out.
 *
 * withinBand judges calories and protein. A plan can satisfy it while carbs or
 * fats sit well wide, and "Both inside a tenth of target" then reads to a coach
 * as though the plan matches the client's macros. Measured: 9 of 92 accepted
 * plans, worst 15%. This returns what those are so the sentence can say so.
 *
 * Returns an empty array when there is nothing to report, which is the common
 * case -- carbs and fats land a median 1.1% and 1.6% out respectively, so this
 * must not turn an ordinary good plan into a page of warnings.
 */
export function driftedMacros(
  totals: MacroTargets,
  targets: MacroTargets
): Array<{ macro: 'carbs' | 'fats'; offBy: number }> {
  const out: Array<{ macro: 'carbs' | 'fats'; offBy: number }> = []
  for (const macro of ['carbs', 'fats'] as const) {
    const target = Math.max(1, targets[macro])
    const offBy = ((totals[macro] - targets[macro]) / target) * 100
    if (Math.abs(offBy) > TOLERANCE * 100) out.push({ macro, offBy })
  }
  return out
}

/** One sentence a coach can read without decoding anything. */
export function plainSummary(plan: DayPlan, targets: MacroTargets): string {
  if (plan.meals.length === 0) {
    return 'Nothing in the library fits this client’s allergies and diet together. That is a gap in the meal list, not in the client.'
  }
  const meals = `${plan.meals.length} meal${plan.meals.length === 1 ? '' : 's'}`
  const cal = `${Math.round(plan.totals.calories)} cal against a target of ${Math.round(targets.calories)}`
  const pro = `${Math.round(plan.totals.protein)}g protein against ${Math.round(targets.protein)}g`
  /*
   * "Both" named the two figures in the sentence before it -- calories and
   * protein -- which is accurate and still easy to read as "this plan matches
   * their macros". So it now says which two, and any macro sitting wide is
   * named rather than left out. The generator is unchanged; only the claim is.
   */
  const drifted = driftedMacros(plan.totals, targets)
  const driftNote =
    drifted.length === 0
      ? ''
      : ` ${drifted
          .map(
            (d, i) =>
              // Only the first is capitalised: the second is mid-sentence,
              // and "and Fats are 11% under" reads as a proper noun.
              `${i === 0 ? (d.macro === 'carbs' ? 'Carbs' : 'Fats') : d.macro === 'carbs' ? 'carbs' : 'fats'} are ${Math.abs(
                Math.round(d.offBy)
              )}% ${d.offBy > 0 ? 'over' : 'under'}`
          )
          .join(' and ')}, which the band does not check.`
  const verdict = plan.withinTolerance
    ? `Calories and protein are both inside a tenth of target.${driftNote}`
    : plan.limitedBy === 'library'
      ? `${Math.round(-plan.gap.calories)} calories short, and no other meal in the library gets closer without overshooting the protein — this target needs bigger meals or portions raised by hand, not another shuffle.${driftNote}`
      : `Outside a tenth of target on calories or protein — worth adjusting a portion or swapping a meal before sending it.${driftNote}`
  return `${meals}: ${cal}, ${pro}. ${verdict} Every meal has swaps attached, so this is a starting point rather than a prescription.`
}


/* ── Serving sizes ──────────────────────────────────────────────────────── */

/**
 * The sizes a client can ask for.
 *
 * Six presets rather than a free slider, because 1.37x of a meal is not a
 * portion anybody serves and a slider invites exactly that. Every value is
 * inside the clamp lib/meal-portions.ts applies, so none of them is silently
 * adjusted on the way through.
 */
export const SERVING_CHOICES: readonly number[] = [0.5, 0.75, 1, 1.25, 1.5, 2]

export function isOfferedServing(factor: unknown): factor is number {
  return typeof factor === 'number' && SERVING_CHOICES.some((f) => f === factor)
}

/**
 * What a meal actually provides at the size the client asked for.
 *
 * Rounded once, here, so the screen, the saved plan and the food log cannot
 * each round differently and show three figures for one meal. A factor of 1 --
 * every meal on every path that predates this -- returns the library's own
 * numbers untouched, which is what keeps the existing days byte-identical.
 */
export function servedMacros(pm: PlannedMeal): MacroTargets {
  if (pm.servingFactor === 1) {
    return {
      calories: pm.meal.calories,
      protein: pm.meal.protein,
      carbs: pm.meal.carbs,
      fats: pm.meal.fats,
    }
  }
  return {
    calories: Math.round(pm.meal.calories * pm.servingFactor),
    protein: Math.round(pm.meal.protein * pm.servingFactor),
    carbs: Math.round(pm.meal.carbs * pm.servingFactor),
    fats: Math.round(pm.meal.fats * pm.servingFactor),
  }
}

/** The portion list at that size: real grams, not a multiplier for the client to apply. */
export function servedPortions(pm: PlannedMeal): Portion[] {
  return pm.servingFactor === 1 ? pm.ingredients : rescalePortions(pm.ingredients, pm.servingFactor)
}

export type ServingError = 'bad_index' | 'bad_factor'

export interface ServingRefusal {
  servingRefused: ServingError
  message: string
}

export function isServingRefusal(x: unknown): x is ServingRefusal {
  return typeof x === 'object' && x !== null && 'servingRefused' in x
}

/**
 * Resize some meals in a day, then recost the whole day.
 *
 * NEVER SHOW STALE MACRO TOTALS, in the brief's words, is the whole reason
 * this recomputes rather than adjusting the stored total by a ratio: the
 * totals, the gap and whether the day lands are all derived again from what
 * the meals now provide.
 *
 * Resizing cannot introduce an allergen or break a diet, because it changes no
 * ingredient -- the same food in a different amount. That is the difference
 * between this and swapping an INGREDIENT, which the library cannot yet do
 * safely. See docs/MEAL_PLANNER_AUDIT.md.
 */
export function applyServings(
  targets: MacroTargets,
  prefs: FoodPreferences,
  day: DayPlan,
  servings: ReadonlyArray<{ index: number; factor: number }>,
): DayPlan | ServingRefusal {
  const meals = day.meals.map((m) => ({ ...m }))
  for (const s of servings) {
    if (!Number.isInteger(s.index) || s.index < 0 || s.index >= meals.length) {
      return {
        servingRefused: 'bad_index',
        message: 'That meal is not in this plan.',
      }
    }
    if (!isOfferedServing(s.factor)) {
      return {
        servingRefused: 'bad_factor',
        message: 'That is not a serving size this plan offers.',
      }
    }
    meals[s.index] = { ...meals[s.index], servingFactor: s.factor }
  }

  const totals = meals.reduce<MacroTargets>(
    (acc, m) => {
      const got = servedMacros(m)
      return {
        calories: acc.calories + got.calories,
        protein: acc.protein + got.protein,
        carbs: acc.carbs + got.carbs,
        fats: acc.fats + got.fats,
      }
    },
    { calories: 0, protein: 0, carbs: 0, fats: 0 },
  )

  const gap = {
    calories: totals.calories - targets.calories,
    protein: totals.protein - targets.protein,
    carbs: totals.carbs - targets.carbs,
    fats: totals.fats - targets.fats,
  }
  const within = (k: keyof MacroTargets) =>
    targets[k] > 0 && Math.abs(gap[k]) / targets[k] <= TOLERANCE

  return {
    ...day,
    meals,
    totals,
    gap,
    withinTolerance: within('calories') && within('protein'),
    /* 'shape' and 'library' both mean ONE thing: there is not enough food
       available to reach the target. Neither can be true of a day that is
       OVER it.

       Measured while building this: the 3,200-calorie client at five meals and
       half again lands on 3,993 -- 793 over -- and this field still read
       'shape', so the screen would have told them another meal would close the
       gap. Resizing is the one change that can cross from under to over, which
       is why the bug appears here and not in phases 4 or 5.

       Over target needs no reason code. The gap says it and the bar turns
       orange; nothing is limiting a day with too much food in it. */
    limitedBy: within('calories') || totals.calories > targets.calories ? 'nothing' : day.limitedBy,
  }
}
