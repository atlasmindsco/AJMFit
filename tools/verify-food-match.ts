/**
 * Typing "spinach" must not log creamed spinach.
 *
 * lookupUsda took foods[0] from a relevance search, whatever it was. Measured
 * on 28 Dec 2026 against the live database, the top result for "spinach" was
 * creamed spinach, for "rice" was dirty rice, for "rolled oats" was dinner
 * rolls and for "chicken breast" was sliced lunchmeat. In every case the right
 * record was in the same response, two or three places down.
 *
 * Every candidate list in this file is REAL -- copied from what the database
 * actually returned that day, in the order it returned them. A made-up list
 * would let the rules pass against a world that does not exist.
 *
 * The second half guards the thing that would be easy to get wrong in the
 * other direction: a matcher strict enough to reject everything would look
 * exactly like a matcher that works, so good records must still be accepted.
 */
import { readFileSync } from 'node:fs'
import {
  pickBestMatch,
  rejectReason,
  matchCost,
  tokenise,
  stem,
  headSegment,
  firstQualifier,
  type MatchCandidate,
} from '../lib/food-match.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) {
    passed++
    console.log(`  ✓ ${label}`)
  } else {
    failed++
    console.log(`  ✖ ${label}${extra ? `  [${extra}]` : ''}`)
  }
}

const blankComments = (src: string) =>
  src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^[ \t]*\/\/.*$/gm, (m) => ' '.repeat(m.length))
const read = (p: string) => blankComments(readFileSync(p, 'utf8').replace(/\r\n/g, '\n'))

/** A candidate with macros, which is the ordinary case. */
const c = (description: string, portionCount = 0): MatchCandidate & { description: string } => ({
  description,
  hasNutrients: true,
  portionCount,
})
/** A record the database returns with no usable numbers. */
const empty = (description: string): MatchCandidate => ({
  description,
  hasNutrients: false,
  portionCount: 0,
})

console.log('\nfood matching: is this record actually the food?\n')

// --- 1. The six measured failures ---------------------------------------
console.log('  -- the records the app used to pick --')

// Exactly what the database returned for "spinach", in order.
const spinach = [
  c('Spinach, creamed', 2),
  c('Spinach, raw', 5),
  c('Spinach souffle', 2),
  c('Spinach souffle'),
  empty('Spinach, baby'),
  empty('Spinach, mature'),
  c('Spinach, raw'),
]
ok(pickBestMatch('spinach', spinach)?.candidate.description === 'Spinach, raw',
  '"spinach" picks Spinach, raw and not Spinach, creamed',
  String(pickBestMatch('spinach', spinach)?.candidate.description))
ok(rejectReason('spinach', c('Spinach, creamed')) === 'transformed',
  'creamed spinach is rejected AS a transformed food',
  String(rejectReason('spinach', c('Spinach, creamed'))))
ok(rejectReason('spinach', c('Spinach souffle')) === 'head_is_another_food',
  'and a souffle is rejected as another food entirely',
  String(rejectReason('spinach', c('Spinach souffle'))))
ok(rejectReason('spinach', empty('Spinach, baby')) === 'no_nutrients',
  'a record with no numbers is rejected for having none',
  String(rejectReason('spinach', empty('Spinach, baby'))))

const rice = [
  c('Dirty rice', 2), c('Rice dressing', 2), c('Crackers, rice', 3),
  c('Rice paper', 4), c('Rice pilaf', 2), c('Rice cake', 5), c('Chips, rice', 6),
]
ok(pickBestMatch('rice', rice) === null,
  '"rice" refuses all ten results rather than logging dirty rice',
  String(pickBestMatch('rice', rice)?.candidate.description))
ok(rejectReason('rice', c('Dirty rice')) === 'head_is_another_food', 'dirty rice is another food')
ok(rejectReason('rice', c('Rice cake')) === 'head_is_another_food', 'and so is a rice cake')
ok(rejectReason('rice', c('Crackers, rice')) === 'head_is_another_food',
  'and a cracker is not rice, whatever it is made of')

const oats = [
  c('Rolls, dinner, oat bran'),
  empty('Oats, whole grain, rolled, old fashioned'),
  c('Roll, multigrain', 8), c('Oat milk', 5), empty('Oats, puffed'),
  c('Oats, raw', 2), c('Oil, oat'),
]
ok(rejectReason('rolled oats', c('Rolls, dinner, oat bran')) === 'query_word_missing',
  '"rolled oats" rejects dinner rolls: nothing in it is rolled',
  String(rejectReason('rolled oats', c('Rolls, dinner, oat bran'))))
ok(pickBestMatch('rolled oats', oats) === null,
  'and refuses the lot, because the one rolled-oats record carries no numbers',
  String(pickBestMatch('rolled oats', oats)?.candidate.description))

ok(rejectReason('chicken breast', empty('Lunchmeat, chicken breast, sliced')) === 'no_nutrients',
  'sliced lunchmeat is rejected -- it has no numbers either')
ok(rejectReason('chicken breast', c('Lunchmeat, chicken breast, sliced')) === 'head_is_another_food',
  'and would still be rejected if it did: lunchmeat is not chicken breast')
ok(rejectReason('chicken breast', c('Chicken breast tenders, breaded, uncooked')) !== null,
  'breaded tenders are not a chicken breast')
/*
 * The whole real candidate list for "chicken breast". Every one of the first
 * seven is a prepared product -- rotisserie, breaded, a roll, sauteed -- and
 * the plain record sits below them. Before this change the app logged the
 * sliced lunchmeat at the top.
 */
const chicken = [
  empty('Lunchmeat, chicken breast, sliced'),
  c('Chicken breast, rotisserie, skin not eaten', 8),
  c('Chicken breast tenders, breaded, uncooked'),
  c('Chicken breast, roll, oven-roasted'),
  c('Chicken breast, rotisserie, skin eaten', 8),
  c('Chicken breast, sauteed, skin eaten', 10),
  c('Chicken breast, sauteed, skin not eaten', 10),
  c('Chicken, breast, boneless, skinless, raw'),
]
ok(pickBestMatch('chicken breast', chicken)?.candidate.description ===
  'Chicken, breast, boneless, skinless, raw',
  '"chicken breast" reaches past seven prepared products to the plain record',
  String(pickBestMatch('chicken breast', chicken)?.candidate.description))
ok(rejectReason('chicken breast', c('Chicken breast, rotisserie, skin not eaten')) ===
  'variety_not_asked_for',
  'a rotisserie breast is a prepared variety, so it loses to the plain record',
  String(rejectReason('chicken breast', c('Chicken breast, rotisserie, skin not eaten'))))

ok(rejectReason('banana', c('Bananas, dehydrated, or banana powder')) === 'transformed',
  'dehydrated banana is rejected: taking the water out multiplies every number')
ok(rejectReason('broccoli', c('Fried broccoli')) === 'head_is_another_food',
  'fried broccoli is rejected')
ok(rejectReason('apple', c('Apple, candied')) === 'transformed', 'and so is a candied apple')
ok(rejectReason('eggs', c('Egg, Benedict')) === 'variety_not_asked_for',
  'eggs Benedict is rejected as a dish nobody asked for',
  String(rejectReason('eggs', c('Egg, Benedict'))))
ok(rejectReason('greek yogurt', c('Yogurt, Greek, with oats')) === 'transformed',
  'and yogurt WITH oats is yogurt plus something',
  String(rejectReason('greek yogurt', c('Yogurt, Greek, with oats'))))
ok(rejectReason('ground beef', c('Beef, ground, with egg and onion')) === 'transformed',
  'as is beef with egg and onion')

// --- 2. ANTI-VACUOUS: good records must still be accepted ---------------
console.log('\n  -- a matcher that rejects everything is not a matcher --')

// Every one of these is what the live database returned AND what the matcher
// picked on 28 Dec 2026. If a rule tightens until one of these fails, the
// lookup has started refusing real food.
const accepted: Array<[string, string]> = [
  ['spinach', 'Spinach, raw'],
  ['banana', 'Banana, raw'],
  ['broccoli', 'Broccoli, raw'],
  ['apple', 'Apple, raw'],
  ['avocado', 'Avocado, raw'],
  ['whole milk', 'Milk, whole'],
  ['ground beef', 'Beef, ground'],
  ['peanut butter', 'Peanut butter'],
  ['cheddar cheese', 'Cheese, Cheddar'],
  ['olive oil', 'Olive oil'],
  ['white bread', 'Bread, white'],
  ['pasta', 'Pasta, cooked'],
  ['quinoa', 'Quinoa, cooked'],
  ['oatmeal', 'Oatmeal, NFS'],
  ['almonds', 'Almonds, NFS'],
  ['sweet potato', 'Sweet potato, NFS'],
  ['lentils', 'Lentils, NFS'],
  ['greek yogurt', 'Yogurt, Greek, plain, lowfat'],
  ['chicken breast', 'Chicken, breast, boneless, skinless, raw'],
]
let acceptedOk = 0
for (const [query, description] of accepted) {
  const why = rejectReason(query, c(description))
  if (why === null) acceptedOk++
  else console.log(`      would now REJECT "${query}" -> ${description}  (${why})`)
}
ok(acceptedOk === accepted.length,
  `all ${accepted.length} records the matcher accepted on live data are still accepted`,
  `${acceptedOk}/${accepted.length}`)
ok(accepted.length >= 15, 'and there are enough of them for that to mean something',
  String(accepted.length))

// --- 3. Ranking: the least-qualified record wins ------------------------
console.log('\n  -- the plainest record wins --')

ok(matchCost('spinach', 'Spinach') === 0, 'a record that adds nothing costs nothing')
ok(matchCost('spinach', 'Spinach, raw') === 0, 'and the raw form is the base form, so also nothing')
ok(matchCost('spinach', 'Spinach, baked') === 0.5, 'a cooking method costs half a point',
  String(matchCost('spinach', 'Spinach, baked')))
ok(matchCost('spinach', 'Spinach, raw') < matchCost('spinach', 'Spinach, baked'),
  'so raw spinach beats baked spinach')
ok(matchCost('banana', 'Banana, pureed') > matchCost('banana', 'Banana, raw'),
  'and raw banana beats anything done to it')

/*
 * THE RANKING MUST REORDER, not merely filter.
 *
 * Found by mutation testing: every earlier case here happened to have the
 * cheapest record first, so replacing the ranking with "take the first one
 * that survives" passed all of them. The database really does return the
 * more-qualified record first -- "Spinach, creamed" came before
 * "Spinach, raw" -- so this is the shape that matters.
 */
const outOfOrder = [c('Spinach, baked'), c('Spinach, mature'), c('Spinach, raw')]
ok(pickBestMatch('spinach', outOfOrder)?.candidate.description === 'Spinach, raw',
  'the plainest record wins even when it is LAST in the list',
  String(pickBestMatch('spinach', outOfOrder)?.candidate.description))
ok(rejectReason('spinach', c('Spinach, baked')) === null,
  'and the ones it beat were not rejected -- they lost on cost, which is the point')

const tie = [c('Beef, ground'), c('Beef, ground, patty', 10)]
ok(pickBestMatch('ground beef', tie)?.candidate.description === 'Beef, ground',
  'a plain record beats one with an extra word, even with more portion weights')

// A genuine tie goes to the record that can answer "1 cup".
const realTie = [c('Spinach, raw', 0), c('Spinach, raw', 5)]
ok(pickBestMatch('spinach', realTie)?.candidate.portionCount === 5,
  'an exact tie goes to the record carrying portion weights',
  String(pickBestMatch('spinach', realTie)?.candidate.portionCount))

// --- 4. The pieces ------------------------------------------------------
console.log('\n  -- tokens, stems and segments --')

ok(JSON.stringify(tokenise('Spinach, creamed')) === JSON.stringify(['spinach', 'creamed']),
  'a description tokenises on punctuation', JSON.stringify(tokenise('Spinach, creamed')))
ok(!tokenise('Beef, ground, with egg').includes('with'), 'and "with" is grammar, not content')
ok(stem('oats') === 'oat', 'a plural stems to its singular')
ok(stem('rolls') === 'roll', 'and so does "rolls"')
// The one that matters: these must NOT collapse together, or "rolled oats"
// matches "Rolls, dinner, oat bran".
ok(stem('rolled') !== stem('rolls'), '"rolled" and "rolls" stay different words',
  `${stem('rolled')} vs ${stem('rolls')}`)
ok(stem('egg') === 'egg', 'a short word is left alone')
ok(headSegment('Chicken breast, rotisserie, skin not eaten') === 'Chicken breast',
  'the head is the part before the first comma',
  headSegment('Chicken breast, rotisserie, skin not eaten'))
ok(headSegment('Dirty rice') === 'Dirty rice', 'and a name with no comma is all head')
ok(firstQualifier('Egg, Benedict') === 'benedict', 'the qualifier is the word after the head',
  String(firstQualifier('Egg, Benedict')))
ok(firstQualifier('Peanut butter') === null, 'and there is none when there is no comma')

// --- 5. Refusals --------------------------------------------------------
console.log('\n  -- refusals --')

ok(pickBestMatch('spinach', []) === null, 'an empty candidate list matches nothing')
ok(pickBestMatch('', [c('Spinach, raw')]) === null, 'and an empty query matches nothing')
ok(rejectReason('spinach', c('')) !== null, 'nor does an empty description match')

// --- 6. The wiring ------------------------------------------------------
console.log('\n  -- the lookup in lib/food-recognition.ts --')

const rec = read('lib/food-recognition.ts')
ok(!/return foods\[0\]/.test(rec), 'nothing takes the first result unjudged')
ok(/pickBestMatch\(foodName, candidates\)/.test(rec), 'the records are judged')
ok(/return best \? best\.candidate\.food : null/.test(rec),
  'and a response with no real match returns null')
ok(/USDA_PAGE_SIZE = 10/.test(rec), 'ten candidates are fetched, not three')
ok(/pageSize', String\(USDA_PAGE_SIZE\)/.test(rec), 'and the request actually uses that number')

// The retry. A loop that runs once is not a retry.
ok(/USDA_ATTEMPTS = 3/.test(rec), 'a refused request is retried')
ok(/attempt <= USDA_ATTEMPTS/.test(rec), 'and the loop runs to that count')
ok(/attempt < USDA_ATTEMPTS/.test(rec), 'with a wait between attempts but not after the last')

// hasNutrients must be computed from all four macros, not just calories:
// several Foundation records carry protein and fat and no energy figure.
/*
 * A record must yield CALORIES to count as a match.
 *
 * Found end-to-end, not by reading: "4 oz chicken breast" matched
 * "Chicken, breast, boneless, skinless, raw" -- a Foundation record with
 * 22.5 g of protein, 1.9 g of fat and no Energy nutrient at all -- and the
 * app logged it as ZERO calories with 25 g of protein. A zero reads as a
 * measurement, so the record is only usable once its energy can be worked out.
 */
ok(/hasNutrients: usdaCalories\(food\) > 0,/.test(rec),
  'a candidate counts as usable only if it yields calories')

// The derivation itself. Pinned to the function body, because an import line
// or a comment mentioning usdaCalories would satisfy a bare substring test.
const calcAt = rec.indexOf('function usdaCalories(food: UsdaFood): number {')
ok(calcAt !== -1, 'the energy derivation exists')
const calcBody = rec.slice(calcAt, calcAt + 420)
ok(/const stated = extractMacro\(food, USDA_NUTRIENTS\.calories\)\n  if \(stated > 0\) return stated/.test(calcBody),
  'a STATED energy figure is returned unchanged, never recomputed')
ok(/USDA_NUTRIENTS\.protein\) \* 4/.test(calcBody) &&
  /USDA_NUTRIENTS\.carbs\) \* 4/.test(calcBody) &&
  /USDA_NUTRIENTS\.fats\) \* 9/.test(calcBody),
  'and only when it is absent are the Atwater factors applied, 4 / 4 / 9')

// Both paths that scale a USDA record must go through it, or one of them
// still logs a zero.
ok(!/extractMacro\(usda, USDA_NUTRIENTS\.calories\)/.test(rec),
  'neither lookup path reads the energy nutrient directly any more')
ok((rec.match(/usdaCalories\(usda\) \* factor/g) ?? []).length === 2,
  'both the typed path and the component path use the derivation',
  String((rec.match(/usdaCalories\(usda\) \* factor/g) ?? []).length))

console.log(
  failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED (${passed} passed)\n`
)
process.exit(failed === 0 ? 0 : 1)
