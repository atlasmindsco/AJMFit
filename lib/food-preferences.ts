/**
 * The Supabase client is imported lazily inside the two functions that need
 * it, so that importing the vocabulary below -- which the meal library and its
 * filters depend on -- does not drag a database client into the bundle, or
 * into a test that only exercises pure filtering logic.
 */
async function client() {
  const { supabase } = await import('@/lib/supabase')
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return supabase as any
}

/**
 * Structured food preferences.
 *
 * Onboarding asked for allergies as one free-text box and nothing read it. The
 * vocabulary below exists so the answer can actually filter a meal library:
 * prose cannot be matched against a tag, and guessing at prose is how someone
 * ends up being shown a dish they cannot eat.
 */

export type EatingPattern = 'none' | 'vegetarian' | 'vegan' | 'pescatarian' | 'halal' | 'kosher'

export type Allergen =
  | 'dairy'
  | 'eggs'
  | 'fish'
  | 'shellfish'
  | 'tree_nuts'
  | 'peanuts'
  | 'wheat_gluten'
  | 'soy'
  | 'sesame'

export const EATING_PATTERNS: Array<{ value: EatingPattern; label: string }> = [
  { value: 'none', label: 'No restrictions' },
  { value: 'vegetarian', label: 'Vegetarian' },
  { value: 'vegan', label: 'Vegan' },
  { value: 'pescatarian', label: 'Pescatarian' },
  { value: 'halal', label: 'Halal' },
  { value: 'kosher', label: 'Kosher' },
]

export const ALLERGENS: Array<{ value: Allergen; label: string }> = [
  { value: 'dairy', label: 'Dairy' },
  { value: 'eggs', label: 'Eggs' },
  { value: 'fish', label: 'Fish' },
  { value: 'shellfish', label: 'Shellfish' },
  { value: 'tree_nuts', label: 'Tree nuts' },
  { value: 'peanuts', label: 'Peanuts' },
  { value: 'wheat_gluten', label: 'Wheat or gluten' },
  { value: 'soy', label: 'Soy' },
  { value: 'sesame', label: 'Sesame' },
]

export interface FoodPreferences {
  eatingPattern: EatingPattern
  allergens: Allergen[]
  allergenNotes: string
  dislikes: string
  /**
   * Foods they want to see. Optional because it arrived after every other
   * field and a caller that does not know about it should keep working with
   * no boost rather than fail to compile. A ranking bonus only -- see the
   * migration and the enforcement in lib/meal-plan.ts.
   */
  likes?: string
  /** Null means never asked, which is different from "no restrictions". */
  setAt: string | null
}

/**
 * What an unanswered form looks like. setAt null is the marker: it is the only
 * thing that distinguishes "has told us nothing" from "has told us there are
 * no restrictions", which look identical in every other field.
 *
 * This value is for a client with nothing on record. It is NOT a fallback for
 * a failed read — see fetchPreferences.
 */
export const DEFAULT_PREFERENCES: FoodPreferences = {
  eatingPattern: 'none',
  allergens: [],
  allergenNotes: '',
  likes: '',
  dislikes: '',
  setAt: null,
}

/**
 * Read a client's recorded preferences.
 *
 * THROWS ON A FAILED READ, deliberately, and that is the point of this
 * function's shape. It used to end `if (error || !data) return
 * DEFAULT_PREFERENCES`, which turned a database error into a value that is
 * indistinguishable from "never asked" — and the caller acts on exactly that
 * distinction. A client with a peanut allergy on record whose read failed
 * would have been shown the whole 44-meal library unfiltered, with no
 * allergy note, under the first-time heading "First, what do you eat?", and
 * pressing Save on that blank form would have written allergens: [] and
 * allergen_notes: null over their real answers. Silently, through the normal
 * UI, with the erased record being the one that keeps them safe.
 *
 * Nobody can be hurt by it today: on 6 Dec 2026 one client has
 * food_prefs_set_at and none has a single allergen recorded, so there is
 * nothing to erase and nothing to mis-filter. It is fixed now because the
 * cost of it appearing arrives with the first client who answers the form.
 *
 * A missing row still returns DEFAULT_PREFERENCES: that is a genuine "nothing
 * recorded", not a failure to find out.
 */
export async function fetchPreferences(userId: string): Promise<FoodPreferences> {
  const db = await client()
  const { data, error } = await db
    .from('users')
    .select('eating_pattern, allergens, allergen_notes, food_dislikes, food_likes, food_prefs_set_at')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw error
  if (!data) return DEFAULT_PREFERENCES
  return {
    eatingPattern: (data.eating_pattern as EatingPattern) ?? 'none',
    allergens: (data.allergens as Allergen[]) ?? [],
    allergenNotes: data.allergen_notes ?? '',
    dislikes: data.food_dislikes ?? '',
    likes: data.food_likes ?? '',
    setAt: data.food_prefs_set_at ?? null,
  }
}

export async function savePreferences(userId: string, prefs: FoodPreferences): Promise<void> {
  const db = await client()
  const { error } = await db
    .from('users')
    .update({
      eating_pattern: prefs.eatingPattern,
      allergens: prefs.allergens,
      allergen_notes: prefs.allergenNotes.trim() || null,
      food_dislikes: prefs.dislikes.trim() || null,
      food_likes: (prefs.likes ?? '').trim() || null,
      food_prefs_set_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', userId)
  if (error) throw error
}

/**
 * True when this client has an unparsed free-text allergy note.
 *
 * Such a note cannot be matched against meal tags, so the library must say so
 * rather than quietly filtering on the structured fields alone and presenting
 * the result as safe.
 */
export function hasUncheckableNote(prefs: FoodPreferences): boolean {
  return prefs.allergenNotes.trim().length > 0
}
