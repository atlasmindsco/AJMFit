/**
 * Food → macros pipeline. Three input modes share one output shape:
 *   1. Photo  → GPT-4o vision identifies dish + components → USDA lookup per component → sum
 *   2. Typed  → GPT-4o-mini parses text into components → USDA lookup per component → sum
 *              (single-ingredient queries skip GPT and hit USDA directly)
 *   3. Barcode → Open Food Facts product lookup (no GPT, no USDA)
 *
 * If a USDA lookup fails for a component, GPT's per-component estimate is used as a
 * fallback so a single missing ingredient doesn't tank the whole result.
 */

import { gramsFor, unitKind, OZ_IN_G, FL_OZ_IN_ML, type FoodMeasure } from '@/lib/portion-weight'
import type { BasisUnit } from '@/lib/label-scaling'
import { pickBestMatch } from '@/lib/food-match'
import { provenanceOf, isUsdaVerified, type FoodProvenance } from '@/lib/food-provenance'
import { judgeScan, type OffQualitySignals, type QualityJudgment } from '@/lib/food-quality'

export type AnalysisSource = 'usda' | 'mixed' | 'gpt' | 'off'

export interface RecognizedFood {
  foodName: string
  servingSize: string
  calories: number
  protein: number
  carbs: number
  fats: number
  source: AnalysisSource
  confidence: 'high' | 'medium' | 'low'
  /**
   * Plain-words caveat shown beside a scanned product, or null when the
   * record has nothing wrong worth saying. Set on the barcode path only;
   * see lib/food-quality.ts.
   */
  qualityNote?: string | null
  components: Array<{
    name: string
    grams: number
    source: 'usda' | 'gpt' | 'off'
  }>
  /**
   * Who produced these numbers, when one USDA record answered the whole
   * query. Absent where several records did, or where no database answered
   * at all -- in which case nothing may be claimed about provenance.
   */
  provenance?: FoodProvenance
  /**
   * What components[].grams is actually counted in.
   *
   * 'ml' for a label that states only a volume -- a drink says "12 fl oz
   * (355 ml)" and nothing on it says what 355 ml of it weighs. Absent means
   * grams, which is every food with a weight on the packet.
   */
  servingUnit?: BasisUnit
}

interface GPTComponent {
  name: string
  grams: number
  est_calories: number
  est_protein: number
  est_carbs: number
  est_fats: number
}

interface GPTAnalysis {
  dish_name: string
  serving_description: string
  components: GPTComponent[]
  confidence: 'high' | 'medium' | 'low'
}

const SHARED_RULES = `Break dishes into INDIVIDUAL INGREDIENT COMPONENTS so we can look up canonical macros for each one. Return ONE JSON object:

{
  "dish_name": "short overall name (e.g., teriyaki chicken bowl)",
  "serving_description": "human-readable serving for the whole dish (e.g., 1 bowl, 1 plate)",
  "components": [
    {
      "name": "specific ingredient name suitable for a USDA database lookup, e.g., 'chicken thigh, cooked, with skin' or 'rice, white, cooked' or 'olive oil'",
      "grams": <best estimate of grams>,
      "est_calories": <integer>,
      "est_protein": <grams>,
      "est_carbs": <grams>,
      "est_fats": <grams>
    }
  ],
  "confidence": "high" | "medium" | "low"
}

CRITICAL RULES:
- Break dishes into separate ingredients (protein, starch, vegetables, sauces, oils)
- Include cooking oils, marinades, dressings, butter etc., these often dominate fat content
- Use canonical USDA-style names ("chicken breast, cooked, roasted" not "grilled chicken")
- Estimate grams per ingredient, not per dish
- Confidence: "high" for clearly identifiable single dishes, "medium" for typical complexity, "low" for ambiguous
- Reply ONLY with the JSON, no commentary`

const VISION_SYSTEM_PROMPT = `You analyze food photos for a fitness coaching app. ${SHARED_RULES}`

const TEXT_SYSTEM_PROMPT = `You analyze food descriptions typed by users for a fitness coaching app. The user types a meal name or short description (e.g., "teriyaki chicken bowl", "scrambled eggs and toast", "chicken caesar salad"). Use typical restaurant/home portions when grams are not specified. ${SHARED_RULES}`

interface UsdaFood {
  description: string
  /**
   * Which USDA dataset this came from. It arrives in every search response
   * and was being discarded, which is how the app came to tell clients that a
   * manufacturer's own label submission was "USDA verified". See
   * lib/food-provenance.ts.
   */
  dataType?: string
  foodNutrients: Array<{ nutrientName: string; value: number; unitName: string }>
  /**
   * Portion weights, e.g. { disseminationText: '1 cup', gramWeight: 25 }.
   *
   * These arrive in the same search response as the nutrients and were being
   * discarded. They are the only honest way to turn a cup of THIS food into
   * grams. Optional because USDA sends them for some records and not others:
   * measured 28 Dec 2026, present on Survey/FNDDS records and absent on the
   * Foundation and SR Legacy records checked.
   */
  foodMeasures?: FoodMeasure[]
}

const USDA_NUTRIENTS = {
  calories: 'Energy',
  protein: 'Protein',
  carbs: 'Carbohydrate, by difference',
  fats: 'Total lipid (fat)',
}

async function callGptVision(imageBase64: string, mimeType: string): Promise<GPTAnalysis> {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('OPENAI_API_KEY not configured')

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'gpt-4o',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: VISION_SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Analyze this food photo. Break it into ingredient components with grams + est macros for each.' },
            {
              type: 'image_url',
              image_url: { url: `data:${mimeType};base64,${imageBase64}`, detail: 'high' },
            },
          ],
        },
      ],
      max_tokens: 800,
    }),
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`OpenAI error: ${res.status} ${text}`)
  }

  const json = await res.json()
  const content = json.choices?.[0]?.message?.content
  if (!content) throw new Error('OpenAI returned no content')
  return JSON.parse(content) as GPTAnalysis
}

async function callGptText(query: string): Promise<GPTAnalysis> {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('OPENAI_API_KEY not configured')

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: TEXT_SYSTEM_PROMPT },
        { role: 'user', content: `Food description: "${query}"\n\nBreak into ingredient components with grams + est macros for each.` },
      ],
      max_tokens: 600,
    }),
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`OpenAI error: ${res.status} ${text}`)
  }

  const json = await res.json()
  const content = json.choices?.[0]?.message?.content
  if (!content) throw new Error('OpenAI returned no content')
  return JSON.parse(content) as GPTAnalysis
}

/**
 * How many results to judge between.
 *
 * It was 3, and the record the client actually meant was routinely 4th or
 * lower: "Spinach, raw" sat behind "Spinach, creamed", and "Yogurt, Greek,
 * plain, lowfat" behind two dishes. Ten is one request either way.
 */
const USDA_PAGE_SIZE = 10

/**
 * How many times to ask before giving up.
 *
 * USDA refuses requests intermittently with a 400. Measured 28 Dec 2026, four
 * of five queries failed on the first attempt and succeeded on the second or
 * third, with 3,583 of 3,600 requests still left on the key -- so it is not a
 * quota. A single attempt made the app non-deterministic: the same food typed
 * twice returned a database answer once and an estimate the next time.
 */
const USDA_ATTEMPTS = 3

async function usdaSearch(foodName: string, apiKey: string): Promise<UsdaFood[] | null> {
  const url = new URL('https://api.nal.usda.gov/fdc/v1/foods/search')
  url.searchParams.set('api_key', apiKey)
  url.searchParams.set('query', foodName)
  url.searchParams.set('pageSize', String(USDA_PAGE_SIZE))
  url.searchParams.set('dataType', 'Foundation,SR Legacy,Survey (FNDDS)')

  for (let attempt = 1; attempt <= USDA_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url.toString())
      if (res.ok) {
        const json = await res.json()
        return (json.foods as UsdaFood[] | undefined) ?? []
      }
    } catch {
      // Network error. Same treatment as a refusal: try again.
    }
    if (attempt < USDA_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt))
    }
  }
  return null
}

/**
 * The database record for this food, or null if the database has not got it.
 *
 * It used to return foods[0] whatever it was, which is how typing "spinach"
 * logged creamed spinach and "rolled oats" logged dinner rolls. The records
 * are now judged -- see lib/food-match.ts -- and a response with nothing that
 * IS the food returns null, which sends the caller to an estimate that is
 * labelled as one. Refusing is the improvement: the old failure was not a
 * missing answer but a wrong one wearing the database's name.
 */
async function lookupUsda(foodName: string): Promise<UsdaFood | null> {
  const apiKey = process.env.USDA_API_KEY
  if (!apiKey) return null

  const foods = await usdaSearch(foodName, apiKey)
  if (!foods || foods.length === 0) return null

  const candidates = foods.map((food) => ({
    food,
    description: String(food.description ?? ''),
    /*
     * A record with no usable macros is not a match however well its words
     * read. Several Foundation records carry no energy figure at all --
     * "Oats, whole grain, rolled, old fashioned" is one -- and scaling zeros
     * by a serving size produces a food with no calories.
     */
    hasNutrients: usdaCalories(food) > 0,
    portionCount: (food.foodMeasures ?? []).length,
  }))

  const best = pickBestMatch(foodName, candidates)
  return best ? best.candidate.food : null
}

/**
 * Calories per 100 g for a USDA record.
 *
 * SOME RECORDS CARRY NO ENERGY FIGURE AT ALL. "Chicken, breast, boneless,
 * skinless, raw" is a Foundation record with 22.5 g of protein, 1.9 g of fat
 * and no Energy nutrient. Reading energy alone logged that food at ZERO
 * calories with 25 g of protein, which is worse than refusing it outright: a
 * zero reads as a measurement, and the brief is explicit that a missing value
 * is not a confirmed zero.
 *
 * Where energy is absent it is worked out from the macros with the Atwater
 * factors -- 4 per gram of protein and carbohydrate, 9 for fat -- exactly as
 * offMacros already does for a label that gives macros and no energy.
 *
 * It NEVER overrides a stated figure. A record that states its energy keeps
 * it, which is the brief's rule about not recomputing a manufacturer's
 * calories from a simplified sum.
 */
/*
 * Calories for a USDA record, with a narrow fallback.
 *
 * WHY THE FALLBACK EXISTS. Some Foundation records carry no Energy nutrient
 * at all -- "Chicken, breast, boneless, skinless, raw" is one, and it logged
 * as 0 cal with 25.5 g protein until this was added on 28 Dec 2026. For a
 * USDA record, deriving from the macros recovers a real figure.
 *
 * WHY IT MUST NOT APPLY TO A BRANDED RECORD. A Branded record is the
 * manufacturer's own label, and the brief is explicit: "Do not automatically
 * overwrite manufacturer calories using a simplified macro calculation." A
 * 4/4/9 sum is precisely that. Where a label states 0 calories it is usually
 * saying so on purpose, and where it states nothing the honest answer is to
 * return 0, which makes the matcher refuse the record rather than invent a
 * figure for it.
 *
 * MEASURED BEFORE ADDING THE GUARD, 121 branded records across 12 real client
 * queries, 29 Dec 2026: Energy was absent on 0 of them, and the 40 reporting
 * 0 kcal had zero macros too, so the derivation would have returned 0 anyway.
 * Nothing changes today. The guard is here because nothing in the code said
 * this was not allowed to happen, and the next record is not measured.
 */
function usdaCalories(food: UsdaFood): number {
  const stated = extractMacro(food, USDA_NUTRIENTS.calories)
  if (stated > 0) return stated
  if (provenanceOf(food.dataType) === 'manufacturer') return 0
  return (
    extractMacro(food, USDA_NUTRIENTS.protein) * 4 +
    extractMacro(food, USDA_NUTRIENTS.carbs) * 4 +
    extractMacro(food, USDA_NUTRIENTS.fats) * 9
  )
}

function extractMacro(food: UsdaFood, nutrientName: string): number {
  // USDA returns Energy as both kJ and KCAL; we only want KCAL for calories.
  const isEnergy = nutrientName === USDA_NUTRIENTS.calories
  const n = food.foodNutrients.find((x) => {
    if (x.nutrientName !== nutrientName) return false
    if (isEnergy) return x.unitName?.toUpperCase() === 'KCAL'
    return true
  })
  return n ? Number(n.value) : 0
}

interface ComponentMacros {
  name: string
  grams: number
  calories: number
  protein: number
  carbs: number
  fats: number
  source: 'usda' | 'gpt'
}

async function macrosForComponent(comp: GPTComponent): Promise<ComponentMacros> {
  const usda = await lookupUsda(comp.name)
  if (usda && comp.grams > 0) {
    const factor = comp.grams / 100
    const calories = usdaCalories(usda) * factor
    const protein = extractMacro(usda, USDA_NUTRIENTS.protein) * factor
    const carbs = extractMacro(usda, USDA_NUTRIENTS.carbs) * factor
    const fats = extractMacro(usda, USDA_NUTRIENTS.fats) * factor
    if (calories > 0 || protein > 0 || carbs > 0 || fats > 0) {
      return { name: comp.name, grams: comp.grams, calories, protein, carbs, fats, source: 'usda' }
    }
  }
  return {
    name: comp.name,
    grams: comp.grams,
    calories: comp.est_calories,
    protein: comp.est_protein,
    carbs: comp.est_carbs,
    fats: comp.est_fats,
    source: 'gpt',
  }
}

function summarise(gpt: GPTAnalysis, resolved: ComponentMacros[]): RecognizedFood {
  const totals = resolved.reduce(
    (acc, c) => ({
      calories: acc.calories + c.calories,
      protein: acc.protein + c.protein,
      carbs: acc.carbs + c.carbs,
      fats: acc.fats + c.fats,
    }),
    { calories: 0, protein: 0, carbs: 0, fats: 0 }
  )
  const sources = resolved.map((c) => c.source)
  const allUsda = sources.every((s) => s === 'usda')
  const allGpt = sources.every((s) => s === 'gpt')
  const source: AnalysisSource = allUsda ? 'usda' : allGpt ? 'gpt' : 'mixed'

  return {
    foodName: gpt.dish_name,
    servingSize: gpt.serving_description,
    calories: Math.round(totals.calories),
    protein: Number(totals.protein.toFixed(1)),
    carbs: Number(totals.carbs.toFixed(1)),
    fats: Number(totals.fats.toFixed(1)),
    source,
    confidence: gpt.confidence,
    components: resolved.map((c) => ({ name: c.name, grams: Math.round(c.grams), source: c.source })),
  }
}

export async function analyzeFood(imageBase64: string, mimeType: string): Promise<RecognizedFood> {
  const gpt = await callGptVision(imageBase64, mimeType)
  if (!gpt.components || gpt.components.length === 0) {
    throw new Error('No components identified in photo')
  }
  const resolved = await Promise.all(gpt.components.map(macrosForComponent))
  return summarise(gpt, resolved)
}

function looksLikeSingleIngredient(query: string): boolean {
  const trimmed = query.trim().toLowerCase()
  if (trimmed.split(/\s+/).length > 5) return false
  if (/\b(and|with|plus)\b|,|&/.test(trimmed)) return false
  return true
}

interface ParsedQuantity {
  amount: number
  unit: string
  ingredientName: string
}


/**
 * Split "2 cups rice" into the amount, the unit and the food.
 *
 * Deliberately does NOT return grams. What a cup of something weighs depends
 * on the something, so the gram weight is resolved later, once the food has
 * been identified and its own portion weights are in hand. See
 * lib/portion-weight.ts for why this separation is the whole fix.
 *
 * Returns null when the text names no amount, which is the ordinary case for
 * a query like "chicken breast".
 */
function parseQuantity(query: string): ParsedQuantity | null {
  const trimmed = query.trim()
  // "2 cups rice", and also "2 fl oz milk" -- a two-word unit is allowed
  // because "fl oz" is one, and reading it as plain "oz" is exactly the
  // volume-for-weight mistake this change exists to stop.
  const match = trimmed.match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]+(?:\s+oz)?)\s+(.+)$/)
  if (!match) return null
  const amount = parseFloat(match[1])
  const unit = match[2].toLowerCase()
  const name = match[3].trim()
  if (!(amount > 0) || !name) return null
  // A word that is not a unit at all ("2 chicken breasts") is not a quantity:
  // treating "chicken" as a unit would drop it from the food's name.
  if (unitKind(unit) === null) return null
  return { amount, unit, ingredientName: name }
}

export async function lookupTypedFood(query: string): Promise<RecognizedFood> {
  const trimmed = query.trim()
  if (!trimmed) throw new Error('Query is empty')

  if (looksLikeSingleIngredient(trimmed)) {
    const parsed = parseQuantity(trimmed)
    const ingredientName = parsed?.ingredientName ?? trimmed
    const usda = await lookupUsda(ingredientName)
    if (usda) {
      /*
       * THE ORDER HERE IS THE FIX. The food is identified first, then its
       * amount is weighed using that food's own portion list.
       *
       * It used to run the other way round: a flat table turned the unit into
       * grams before anything knew what the food was, so every cup weighed
       * 240 g. "1 cup spinach" came out at 65 calories against a true 7.
       *
       * With no amount in the query at all, USDA's figures are per 100 g and
       * 100 g is what gets logged -- unchanged behaviour, and the serving
       * says so plainly.
       */
      const grams = parsed ? gramsFor(parsed.amount, parsed.unit, usda.foodMeasures) : 100
      /*
       * A null means this food has no portion weight for this unit, so there
       * is no honest gram figure here. Falling through to the estimate path
       * is deliberate: that path labels its numbers as an estimate, where
       * returning a guess from here would label it 'usda' and 'high'.
       */
      if (grams !== null) {
        const factor = grams / 100
        const calories = usdaCalories(usda) * factor
        const protein = extractMacro(usda, USDA_NUTRIENTS.protein) * factor
        const carbs = extractMacro(usda, USDA_NUTRIENTS.carbs) * factor
        const fats = extractMacro(usda, USDA_NUTRIENTS.fats) * factor
        if (calories > 0 || protein > 0 || carbs > 0 || fats > 0) {
          return {
            foodName: ingredientName,
            provenance: provenanceOf(usda.dataType),
          servingSize: parsed ? `${parsed.amount} ${parsed.unit} ${ingredientName}` : '100 g',
            calories: Math.round(calories),
            protein: Number(protein.toFixed(1)),
            carbs: Number(carbs.toFixed(1)),
            fats: Number(fats.toFixed(1)),
            source: 'usda',
            /*
             * This was 'high' as a literal, beside the one removed from the
             * barcode path. For a Foundation or SR Legacy record it is
             * defensible -- USDA's own data, and the match was judged by
             * pickBestMatch. For a BRANDED record it is the manufacturer's
             * label, which USDA states it does not check, so the same claim
             * is not available. Provenance already knows which this is.
             */
            confidence: isUsdaVerified(provenanceOf(usda.dataType)) ? 'high' : 'medium',
            components: [{ name: ingredientName, grams: Math.round(grams), source: 'usda' }],
          }
        }
      }
    }
  }

  const gpt = await callGptText(trimmed)
  if (!gpt.components || gpt.components.length === 0) {
    throw new Error('Could not parse food description')
  }
  const resolved = await Promise.all(gpt.components.map(macrosForComponent))
  return summarise(gpt, resolved)
}

interface OffNutriments {
  'energy-kcal_serving'?: number
  'energy-kcal_100g'?: number
  proteins_serving?: number
  proteins_100g?: number
  carbohydrates_serving?: number
  carbohydrates_100g?: number
  fat_serving?: number
  fat_100g?: number
  serving_quantity?: number
}

interface OffProduct {
  product_name?: string
  product_name_en?: string
  brands?: string
  serving_size?: string
  serving_quantity?: number
  nutriments?: OffNutriments
}

interface OffResponse {
  status: 0 | 1
  product?: OffProduct
  status_verbose?: string
}

/*
 * Open Food Facts' own quality signals, which the app had never asked for.
 * states_tags says whether a contributor has reviewed the product and whether
 * its nutrition facts are finished; the data_quality_* tags include OFF's own
 * check that the stated calories match the stated nutrients. See
 * lib/food-quality.ts for what is done with them and for the measurements.
 */
interface OffQualityFields {
  states_tags?: string[]
  data_quality_errors_tags?: string[]
  data_quality_warnings_tags?: string[]
}

export function offQualitySignals(
  product: OffProduct & OffQualityFields
): OffQualitySignals {
  const n = product.nutriments ?? {}
  const states = product.states_tags ?? []
  return {
    humanChecked: states.includes('en:checked'),
    // Absent tags mean OFF has not said the facts are unfinished. Only the
    // explicit to-be-completed state counts as incomplete, so a product
    // whose states are missing is not punished for OFF's own gaps.
    nutritionComplete: !states.includes('en:nutrition-facts-to-be-completed'),
    // num() returns null for an absent value, and that null is carried all
    // the way through. MISSING IS NOT ZERO.
    statedCaloriesPer100: num(n['energy-kcal_100g']),
    proteinPer100: num(n.proteins_100g),
    carbsPer100: num(n.carbohydrates_100g),
    fatsPer100: num(n.fat_100g),
    qualityTags: [
      ...(product.data_quality_errors_tags ?? []),
      ...(product.data_quality_warnings_tags ?? []),
    ],
  }
}

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

/**
 * Pull a gram weight out of Open Food Facts' free-text serving size.
 *
 * `serving_quantity` is the parsed number and it is missing on a good share of
 * products, while `serving_size` still says "1 bagel (95 g)" or "90.0g" in
 * words. Reading it recovers a real serving for those.
 *
 * A bare number with no unit is refused. OFF has entries whose serving_size is
 * just "13", and that could be grams, slices or pieces — guessing grams there
 * would quietly invent a serving weight and scale every macro by it.
 */
export function parseServingMeasure(
  text: string | undefined
): { amount: number; unit: BasisUnit } | null {
  const s = String(text ?? '').toLowerCase()
  if (!s.trim()) return null

  const g = (v: string) => ({ amount: parseFloat(v), unit: 'g' as const })
  const ml = (v: string) => ({ amount: parseFloat(v), unit: 'ml' as const })

  // Prefer a figure in parentheses: "1 bagel (95 g)", "12 fl oz (355 ml)".
  // Grams and millilitres are read SEPARATELY. They used to share one
  // alternation, so a drink's 355 ml was returned as 355 grams.
  const parenG = s.match(/\(\s*(\d+(?:\.\d+)?)\s*(?:g|gram|grams)\b/)
  if (parenG) return g(parenG[1])
  const parenMl = s.match(/\(\s*(\d+(?:\.\d+)?)\s*(?:ml|millilitres?|milliliters?)\b/)
  if (parenMl) return ml(parenMl[1])

  const plainG = s.match(/(\d+(?:\.\d+)?)\s*(?:g|gram|grams)\b/)
  if (plainG) return g(plainG[1])
  const plainMl = s.match(/(\d+(?:\.\d+)?)\s*(?:ml|millilitres?|milliliters?)\b/)
  if (plainMl) return ml(plainMl[1])

  // A FLUID ounce is a volume and must be read before the weight ounce, or
  // "8 fl oz" matches the ounce branch and becomes 227 grams of liquid.
  const flOz = s.match(/(\d+(?:\.\d+)?)\s*fl\.?\s*(?:oz|ounces?)\b/)
  if (flOz) return { amount: Math.round(parseFloat(flOz[1]) * FL_OZ_IN_ML * 10) / 10, unit: 'ml' }

  const oz = s.match(/(\d+(?:\.\d+)?)\s*(?:oz|ounce|ounces)\b/)
  if (oz) return { amount: Math.round(parseFloat(oz[1]) * OZ_IN_G * 10) / 10, unit: 'g' }

  return null
}

export interface OffMacroSet {
  calories: number
  protein: number
  carbs: number
  fats: number
  /** What the numbers describe: one label serving, or 100 g. */
  basis: 'serving' | 'per100'
  /** Grams in that basis, when known. */
  grams: number | null
}

/**
 * Read all four macros on ONE basis, or report that there are none.
 *
 * The old version decided per macro and fell back to 0. Two things went wrong
 * with that, and a client scanning a protein bagel hit both.
 *
 * It returned ZERO for "no data". Across a sample of Open Food Facts, 17.5% of
 * products carry per-100g values and no serving weight — for every one of
 * those the app logged 0 calories and 0 protein, silently, and the client's
 * daily total was wrong by a whole food. A missing number must never arrive as
 * a confident nought.
 *
 * And deciding per macro allowed a product with `energy-kcal_serving` but only
 * `proteins_100g` to report calories for one bagel beside protein for 100
 * grams of bagel. Picking one basis for the whole product makes the four
 * numbers describe the same quantity of food, which is the minimum for them to
 * mean anything together.
 */
export function offMacros(nutriments: OffNutriments, servingGrams: number | null): OffMacroSet | null {
  const perServing = {
    calories: num(nutriments['energy-kcal_serving']),
    protein: num(nutriments.proteins_serving),
    carbs: num(nutriments.carbohydrates_serving),
    fats: num(nutriments.fat_serving),
  }
  const per100 = {
    calories: num(nutriments['energy-kcal_100g']),
    protein: num(nutriments.proteins_100g),
    carbs: num(nutriments.carbohydrates_100g),
    fats: num(nutriments.fat_100g),
  }

  /**
   * Calories from the macros, when the label gives macros but no energy.
   *
   * Atwater factors — 4 per gram of protein and carbohydrate, 9 for fat. Real
   * products do carry per-serving energy alongside per-100g macros, and
   * refusing those outright would have thrown away data we can work out.
   */
  const derive = (m: { protein: number | null; carbs: number | null; fats: number | null }) =>
    (m.protein ?? 0) * 4 + (m.carbs ?? 0) * 4 + (m.fats ?? 0) * 9

  const macroCount = (m: typeof perServing) =>
    [m.protein, m.carbs, m.fats].filter((v) => v != null).length

  // Real data means either stated calories plus a macro, or enough macros to
  // work the calories out.
  const usable = (m: typeof perServing) =>
    (m.calories != null && macroCount(m) >= 1) || macroCount(m) >= 2

  if (usable(perServing)) {
    return {
      calories: perServing.calories ?? derive(perServing),
      protein: perServing.protein ?? 0,
      carbs: perServing.carbs ?? 0,
      fats: perServing.fats ?? 0,
      basis: 'serving',
      grams: servingGrams,
    }
  }

  if (usable(per100)) {
    // A known serving weight lets us scale to the serving the label describes.
    if (servingGrams && servingGrams > 0) {
      const f = servingGrams / 100
      return {
        calories: (per100.calories ?? derive(per100)) * f,
        protein: (per100.protein ?? 0) * f,
        carbs: (per100.carbs ?? 0) * f,
        fats: (per100.fats ?? 0) * f,
        basis: 'serving',
        grams: servingGrams,
      }
    }
    // No serving weight: report per 100 g and SAY so, rather than returning
    // zeros. The client can then pick the amount they actually ate.
    return {
      calories: per100.calories ?? derive(per100),
      protein: per100.protein ?? 0,
      carbs: per100.carbs ?? 0,
      fats: per100.fats ?? 0,
      basis: 'per100',
      grams: 100,
    }
  }

  return null
}

export class BarcodeNotFoundError extends Error {
  constructor(barcode: string) {
    super(`Product not found for barcode ${barcode}`)
    this.name = 'BarcodeNotFoundError'
  }
}

/**
 * The barcode resolved, but the product has no usable nutrition.
 *
 * Distinct from not-found because the answer to the client is different: we
 * know what they scanned and can prefill the name, they just have to read the
 * macros off the packet. Previously this came back as zeros.
 */
export class BarcodeNoNutritionError extends Error {
  readonly foodName: string
  constructor(foodName: string) {
    super(`No nutrition data for ${foodName}`)
    this.name = 'BarcodeNoNutritionError'
    this.foodName = foodName
  }
}

export async function lookupBarcode(barcode: string): Promise<RecognizedFood> {
  const clean = barcode.trim()
  if (!clean) throw new Error('Barcode is empty')

  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(clean)}.json`
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'AJM-FIT/1.0 (https://atlasmindspreview.com)',
    },
  })
  // Open Food Facts answers 404 for a barcode it does not carry, which is an
  // ordinary miss rather than a failure. Throwing a generic error here meant
  // the route returned 500, so the client never reached its "not found, try
  // typing the name" branch and showed the raw upstream message instead.
  // Coverage of US grocery items is patchy, so this is a common path.
  if (res.status === 404) throw new BarcodeNotFoundError(clean)
  if (!res.ok) throw new Error(`Open Food Facts error: ${res.status}`)
  const json = (await res.json()) as OffResponse

  if (json.status !== 1 || !json.product) {
    throw new BarcodeNotFoundError(clean)
  }

  const product = json.product
  const nutriments = product.nutriments ?? {}
  // serving_quantity is the parsed figure and is often absent even when the
  // label text still names a weight, so fall back to reading the text.
  /*
   * serving_quantity is Open Food Facts' parsed figure and carries no unit of
   * its own, so it is taken as grams only when the label text agrees that the
   * serving is a weight. For a drink the text says millilitres and the figure
   * is millilitres, and calling it grams is the bug this guards.
   */
  const fromText = parseServingMeasure(product.serving_size)
  const rawQuantity = num(product.serving_quantity) ?? num(nutriments.serving_quantity)
  const measure =
    rawQuantity !== null
      ? { amount: rawQuantity, unit: fromText?.unit ?? ('g' as const) }
      : fromText
  const servingGrams = measure?.amount ?? null

  const macros = offMacros(nutriments, servingGrams)

  const baseName = product.product_name_en || product.product_name || 'Scanned product'
  const foodName = product.brands ? `${product.brands} ${baseName}`.trim() : baseName

  // Found the product, but nobody has filled in its nutrition. Saying so beats
  // logging a bagel as nothing at all.
  if (!macros) throw new BarcodeNoNutritionError(foodName)

  const servingSize =
    macros.basis === 'per100'
      ? '100 g'
      : product.serving_size || (servingGrams ? `${servingGrams}g` : '1 serving')

  /*
   * THIS USED TO SAY confidence: 'high', AS A LITERAL, ON EVERY SCAN.
   *
   * It is written to food_logs.confidence, so the app was recording a
   * confident judgment it had never made, about contributor-entered data
   * nobody has checked. Measured across 200 US products: 1 had been reviewed
   * by a contributor, and more than a quarter state calories that their own
   * protein, carbs and fat cannot account for.
   *
   * judgeScan answers a narrower question that can actually be answered from
   * the record -- does the label agree with itself -- and who supplied it is
   * carried separately as provenance, which for a scan is always
   * 'crowdsourced'. Conflating those two is what put a green tick on 123 of
   * 300 USDA search results until 28 Dec 2026.
   */
  const judgment = judgeScan(offQualitySignals(product))

  return {
    foodName,
    servingSize,
    calories: Math.round(macros.calories),
    protein: Number(macros.protein.toFixed(1)),
    carbs: Number(macros.carbs.toFixed(1)),
    fats: Number(macros.fats.toFixed(1)),
    source: 'off',
    provenance: 'crowdsourced',
    confidence: judgment.confidence,
    qualityNote: judgment.note,
    components: [
      {
        name: baseName,
        grams: Math.round(macros.grams ?? 0),
        source: 'off',
      },
    ],
    // Only when the label itself said millilitres. A per-100 g fallback is a
    // weight whatever the serving text said, so it is left as grams.
    servingUnit: macros.basis === 'serving' && measure?.unit === 'ml' ? 'ml' : 'g',
  }
}
