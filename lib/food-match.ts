/**
 * Is this database record actually the food the client typed?
 *
 * WHY THIS FILE EXISTS. lookupUsda asked USDA FoodData Central for the
 * client's words and took foods[0], whatever it was. Measured on 28 Dec 2026:
 *
 *   "spinach"        -> Spinach, creamed          (90 kcal/100 g, mostly fat)
 *   "rice"           -> Dirty rice
 *   "rolled oats"    -> Rolls, dinner, oat bran
 *   "chicken breast" -> Lunchmeat, chicken breast, sliced
 *   "broccoli"       -> Fried broccoli
 *   "banana"         -> Bananas, dehydrated, or banana powder
 *
 * In every one of those cases the right record was in the same response, two
 * or three places down. Relevance ranking is not a judgment about whether the
 * food is the same food, and nothing was making that judgment.
 *
 * WHAT THIS DOES. Three disqualifying rules, then a ranking among whatever
 * survives. A record that survives nothing returns null, and the caller falls
 * back to an estimate that is LABELLED an estimate -- which is the point. The
 * failure this replaces was not "no answer", it was a wrong answer wearing the
 * database's name.
 *
 * THE WORD LISTS BELOW ARE OURS. They are a judgment about which words change
 * what a food is, not a fact from any source, and they are written out rather
 * than hidden so they can be argued with. They are deliberately short. The
 * ranking, not the lists, does most of the work: among records that are
 * plausibly the same food, the least-qualified one wins.
 *
 * Pure, imports nothing, so a verifier can load it.
 */

/** Grammar, not content. */
const STOPWORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on',
  'or', 'the', 'to', 'with', 'without', 'not', 'no', 'ns', 'nfs', 'other',
])

/**
 * Words that NARROW a food without changing what it is.
 *
 * A raw spinach and a steamed spinach are both spinach. These cost a fraction
 * of a point in the ranking rather than a whole one, so a record carrying only
 * these loses to an unqualified one but beats a transformed one.
 */
const NEUTRAL_WORDS = new Set([
  'raw', 'fresh', 'cooked', 'boiled', 'steamed', 'baked', 'roasted', 'grilled',
  'broiled', 'frozen', 'chilled', 'drained', 'salt', 'salted', 'unsalted',
  'added', 'form', 'variety', 'varieties', 'all', 'mature', 'enriched',
  'unenriched', 'bleached', 'unbleached', 'regular', 'plain', 'prepared',
])

/**
 * 'raw' is the base form of a food, so it costs nothing at all.
 *
 * Without this, "Spinach, raw" and "Spinach, baked" tie, and the tie breaks on
 * whichever the database happened to return first -- which is the problem this
 * file exists to fix.
 */
const BASE_FORM = new Set(['raw'])

/**
 * Words that make it A DIFFERENT FOOD.
 *
 * Present in the record and absent from what the client typed, any one of
 * these disqualifies. Creamed spinach is not spinach; a rice cake is not rice.
 */
const TRANSFORMING_WORDS = new Set([
  // Something was added
  'creamed', 'cream', 'breaded', 'battered', 'candied', 'sweetened', 'glazed',
  'buttered', 'fried', 'flavored', 'flavoured', 'chocolate', 'strawberry',
  'vanilla', 'syrup', 'sauce', 'gravy', 'dressing', 'seasoned', 'marinated',
  // Water was taken out, which multiplies everything per gram
  'dehydrated', 'dried', 'powder', 'powdered', 'concentrate', 'condensed',
  'evaporated',
  // It is a dish or a product rather than the ingredient
  'souffle', 'pudding', 'pie', 'cake', 'cakes', 'cookie', 'cookies', 'bar',
  'bars', 'soup', 'stew', 'casserole', 'salad', 'sandwich', 'smoothie',
  'shake', 'pilaf', 'risotto', 'paper', 'cracker', 'crackers', 'chip', 'chips',
  'crisps', 'juice', 'nectar', 'drink', 'lunchmeat', 'luncheon', 'sausage',
  'patty', 'patties', 'nugget', 'nuggets', 'tender', 'tenders', 'loaf',
  'roll', 'rolls', 'bread', 'split', 'dumpling', 'fritter', 'pancake',
  'puffed', 'popped', 'flake', 'flakes', 'granola', 'cereal', 'curry',
])

/** Lower-case words, punctuation gone, stopwords gone. */
export function tokenise(text: string): string[] {
  return String(text ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 0 && !STOPWORDS.has(w))
}

/**
 * Crude singular form. "oats" -> "oat", "berries" -> "berri", "rolls" -> "roll".
 *
 * Crude on purpose. A real stemmer would be a dependency, and the only job
 * here is that a plural in the query matches a singular in the record. It must
 * NOT collapse different words: "rolled" and "rolls" have to stay apart, which
 * is what caught "Rolls, dinner, oat bran" for a query of "rolled oats".
 */
export function stem(word: string): string {
  if (word.length <= 3) return word
  if (word.endsWith('ies')) return `${word.slice(0, -3)}i`
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2)
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
  return word
}

const stems = (words: string[]) => new Set(words.map(stem))

/** The part before the first comma: USDA puts the food itself there. */
export function headSegment(description: string): string {
  return String(description ?? '').split(',')[0] ?? ''
}

export interface MatchCandidate {
  description: string
  /**
   * Whether this record carries macros the app can actually use. Several
   * Foundation records -- "Oats, whole grain, rolled, old fashioned" among
   * them -- have no energy figure at all, and a record with no numbers is not
   * a match however well its words read.
   */
  hasNutrients: boolean
  /** How many portion weights it carries. Breaks an exact tie, nothing more. */
  portionCount?: number
}

export interface MatchResult<T extends MatchCandidate> {
  candidate: T
  /** Lower is a closer match. 0 means the record says nothing the query did not. */
  cost: number
}

export type RejectReason =
  | 'no_nutrients'
  | 'query_word_missing'
  | 'head_is_another_food'
  | 'variety_not_asked_for'
  | 'transformed'

/** The first word after the head: "Egg, BENEDICT", "Oats, WHOLE grain". */
export function firstQualifier(description: string): string | null {
  const segments = String(description ?? '').split(',')
  if (segments.length < 2) return null
  const words = tokenise(segments[1])
  return words.length > 0 ? words[0] : null
}

/**
 * Why this record is not the food, or null if it might be.
 *
 * Exported so a verifier can assert the REASON and not merely the refusal: a
 * rule that rejects everything would otherwise look like a rule that works.
 */
export function rejectReason(query: string, candidate: MatchCandidate): RejectReason | null {
  if (!candidate.hasNutrients) return 'no_nutrients'

  const queryTokens = tokenise(query)
  const descTokens = tokenise(candidate.description)
  if (queryTokens.length === 0 || descTokens.length === 0) return 'query_word_missing'

  const queryStems = stems(queryTokens)
  const descStems = stems(descTokens)

  // R1. Everything the client said must appear. "rolled oats" against
  // "Rolls, dinner, oat bran": "oat" is there, "rolled" is not.
  for (const s of queryStems) {
    if (!descStems.has(s)) return 'query_word_missing'
  }

  // R2. The head of the description is the food. Every word in it must be
  // one the client used, or a word that only narrows. "Dirty rice" and
  // "Lunchmeat, chicken breast, sliced" both fail here.
  for (const word of tokenise(headSegment(candidate.description))) {
    if (queryStems.has(stem(word))) continue
    if (NEUTRAL_WORDS.has(word)) continue
    return 'head_is_another_food'
  }

  // R3. A transforming word the client did not ask for. "Spinach, creamed".
  for (const word of descTokens) {
    if (queryStems.has(stem(word))) continue
    if (TRANSFORMING_WORDS.has(word)) return 'transformed'
  }

  /*
   * R4. USDA names a variety or a dish in the slot straight after the head:
   * "Egg, Benedict", "Rice, white, puffed", "Eggs, Grade A, Large". A word
   * there that the client did not use and that does not merely narrow means
   * the record is a particular something rather than the thing asked for.
   *
   * This is the rule that stops "eggs" becoming eggs Benedict -- and when no
   * record survives it, refusing is the right answer, because none of the ten
   * the database returned for "eggs" was a plain egg.
   */
  const qualifier = firstQualifier(candidate.description)
  if (
    qualifier !== null &&
    !queryStems.has(stem(qualifier)) &&
    !NEUTRAL_WORDS.has(qualifier)
  ) {
    return 'variety_not_asked_for'
  }

  /*
   * R5. "with" means something was added: "Yogurt, Greek, with oats",
   * "Beef, ground, with egg and onion". Anything named after it that the
   * client did not ask for is an ingredient they did not eat.
   *
   * 'with' is a stopword, so this reads the raw description rather than the
   * tokens.
   */
  const withAt = String(candidate.description).toLowerCase().indexOf(' with ')
  if (withAt !== -1) {
    for (const word of tokenise(candidate.description.slice(withAt))) {
      if (!queryStems.has(stem(word))) return 'transformed'
    }
  }

  return null
}

/**
 * What this record costs: how much it says that the client did not.
 *
 * 0 is a record that adds nothing. A narrowing word costs half a point and the
 * base form costs none, so "Spinach, raw" beats "Spinach, baked" beats
 * "Beef, ground, with egg and onion".
 */
export function matchCost(query: string, description: string): number {
  const queryStems = stems(tokenise(query))
  let cost = 0
  for (const word of tokenise(description)) {
    if (queryStems.has(stem(word))) continue
    if (BASE_FORM.has(word)) continue
    cost += NEUTRAL_WORDS.has(word) ? 0.5 : 1
  }
  return cost
}

/**
 * The best record for this query, or null if none of them is the food.
 *
 * Null is a real answer. It means every candidate was a different food, and
 * the caller must say so rather than log one of them.
 */
export function pickBestMatch<T extends MatchCandidate>(
  query: string,
  candidates: readonly T[]
): MatchResult<T> | null {
  if (!Array.isArray(candidates) || candidates.length === 0) return null

  let best: MatchResult<T> | null = null
  for (const candidate of candidates) {
    if (!candidate || typeof candidate.description !== 'string') continue
    if (rejectReason(query, candidate) !== null) continue

    const cost = matchCost(query, candidate.description)
    if (best === null || cost < best.cost) {
      best = { candidate, cost }
      continue
    }
    // An exact tie goes to the record with portion weights, which can answer
    // "1 cup" where the other cannot. Equal on that too: the earlier one, so
    // the database's own relevance still breaks a genuine tie.
    if (cost === best.cost && (candidate.portionCount ?? 0) > (best.candidate.portionCount ?? 0)) {
      best = { candidate, cost }
    }
  }
  return best
}
