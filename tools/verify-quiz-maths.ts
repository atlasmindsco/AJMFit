/* THE QUIZ'S ARITHMETIC, CHECKED AGAINST ITSELF
 *
 * Found by walking the quiz on the live site as a stranger, 12 December
 * 2026. Answering "train with me live" on a $25 ceiling produced:
 *
 *   "The support you described is The Full Experience, at $697 a month —
 *    $677 more than you said you wanted to spend."
 *
 * $697 - $25 is $672, not $677. The code was subtracting the RECOMMENDED
 * plan's price ($19.97) rather than the budget, while the sentence told the
 * reader the number was measured against the budget. Both numbers are
 * defensible on their own; only one of them is what the sentence says.
 *
 * It was wrong in all six cases a customer can reach, always in the same
 * direction -- overstating:
 *
 *     ceiling  wants              said   truth
 *     $25      Momentum           $134   $129
 *     $25      Accelerator        $229   $224
 *     $25      Full Experience    $677   $672
 *     $175     Accelerator         $95    $74
 *     $175     Full Experience    $543   $522
 *     $300     Full Experience    $448   $397
 *
 * The worst overstates by $51. That talks somebody out of an upgrade they
 * could actually afford, which costs Anthony money as well as being untrue.
 *
 * This check does not read the expression. It calls recommend() with every
 * combination of answers the quiz can produce, pulls the numbers back out
 * of the English, and does the arithmetic itself. A check that matched the
 * expression would have passed the bug happily, because the expression was
 * valid; it was the sentence around it that made it false.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-quiz-maths.ts
 */
import { readFileSync } from 'node:fs'
import {
  recommend,
  type Answers,
  type Goal,
  type Experience,
  type Struggle,
  type Minutes,
  type Support,
} from '@/lib/assessment'
import { TIER_PRICES, TIER_LABELS, type Tier } from '@/lib/stripe/catalog'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

const GOALS: Goal[] = ['fat', 'muscle', 'strength', 'health']
const EXP: Experience[] = ['new', 'some', 'experienced']
const STRUGGLES: Struggle[] = ['what_to_do', 'consistency', 'time', 'form', 'plateau']
const MINUTES: Minutes[] = [20, 30, 45, 60]
const SUPPORT: Support[] = ['alone', 'written', 'video', 'live']
/* The only ceilings the quiz offers. If the page gains a fifth, this list
 * must gain it too, or the new one goes unchecked -- which is why the next
 * check reads the page's own list and compares. */
const BUDGETS = [25, 175, 300, 1000]

const every: Answers[] = []
for (const goal of GOALS)
  for (const experience of EXP)
    for (const struggle of STRUGGLES)
      for (const minutes of MINUTES)
        for (const support of SUPPORT)
          for (const budget of BUDGETS)
            every.push({ goal, experience, struggle, minutes, support, budget } as Answers)

const expected = GOALS.length * EXP.length * STRUGGLES.length * MINUTES.length * SUPPORT.length * BUDGETS.length
ok(every.length === expected, 'every answer the quiz can produce is covered', `${every.length} combinations`)

/* This check is only honest if it knows about the same budgets the page
 * offers. Read them out of the question definition rather than trusting
 * the list above. */
const src = readFileSync('lib/assessment.ts', 'utf8')
const budgetBlock = src.slice(src.indexOf("id: 'budget'"))
const pageBudgets = [...budgetBlock.slice(0, 600).matchAll(/value:\s*(\d+)/g)].map((m) => Number(m[1]))
ok(
  pageBudgets.length === BUDGETS.length && pageBudgets.every((b, i) => b === BUDGETS[i]),
  'this check knows about every budget the quiz offers',
  pageBudgets.join(', ') !== BUDGETS.join(', ')
    ? `page offers ${pageBudgets.join(', ')}; this check only knows ${BUDGETS.join(', ')}`
    : '',
)

const money = /\$([\d,]+(?:\.\d+)?)/g
let overBudget = 0
const badGap: string[] = []
const badWantedPrice: string[] = []
const noteWhenNotNeeded: string[] = []
const unreadable: string[] = []

for (const a of every) {
  const r = recommend(a)

  /* 1. Never recommend something they cannot pay for. */
  if (TIER_PRICES[r.tier].monthly > a.budget) overBudget++

  if (r.budgetNote === null) continue
  const note = r.budgetNote

  const nums = [...note.matchAll(money)].map((m) => Number(m[1].replace(/,/g, '')))
  /* The sentence carries two figures: the wanted plan's price, then the gap. */
  const statedPrice = nums[0]
  const statedGap = nums[1]

  /* The note names TWO plans: the one they described, and the one they can
   * afford. Matching "the first label that appears anywhere" picks whichever
   * TIER_LABELS happens to list first -- which is how the first version of
   * this check read "The Blueprint" out of the closing sentence and compared
   * the gap against the wrong plan entirely. Anchor on the phrase instead. */
  const described = note.match(/The support you described is (.+?), at \$/)
  const hit = described
    ? Object.entries(TIER_LABELS).find(([, label]) => label === described[1])
    : undefined
  const wanted = hit ? (hit[0] as Tier) : null
  if (!wanted) {
    unreadable.push(described ? `no tier called "${described[1]}"` : `wording changed: "${note.slice(0, 60)}..."`)
    continue
  }

  /* 2. A note at all means budget forced it down. If it did not, the note
   *    is telling somebody about a limit they never hit. */
  if (TIER_PRICES[wanted].monthly <= a.budget) {
    noteWhenNotNeeded.push(`$${a.budget} ceiling, note names ${wanted} at $${TIER_PRICES[wanted].monthly}`)
  }

  /* 3. The price quoted must be that plan's real price. */
  if (Math.abs(statedPrice - TIER_PRICES[wanted].monthly) > 0.5) {
    badWantedPrice.push(`says $${statedPrice} for ${wanted}, really $${TIER_PRICES[wanted].monthly}`)
  }

  /* 4. THE ONE THAT WAS WRONG. "$N more than you said you wanted to spend"
   *    must be that plan's price minus the ceiling they chose. */
  const truth = Math.round(TIER_PRICES[wanted].monthly - a.budget)
  if (statedGap !== truth) {
    badGap.push(
      `"${a.support}" on a $${a.budget} ceiling: says $${statedGap} more, truth is $${truth} ($${TIER_PRICES[wanted].monthly} − $${a.budget})`,
    )
  }
}

const uniq = (xs: string[]) => [...new Set(xs)]

ok(overBudget === 0, 'never recommends a plan the person cannot afford', overBudget ? `${overBudget} combinations do` : '')
ok(unreadable.length === 0, 'every budget note still reads the way this check expects', uniq(unreadable).slice(0, 2).join('; '))
ok(badWantedPrice.length === 0, 'quotes each plan at its real price', uniq(badWantedPrice).slice(0, 2).join('; '))
ok(
  noteWhenNotNeeded.length === 0,
  'only mentions the budget gap when there is one',
  uniq(noteWhenNotNeeded).slice(0, 2).join('; '),
)
ok(
  badGap.length === 0,
  'the gap it states is the gap against what they said they would spend',
  badGap.length ? `${uniq(badGap).length} distinct cases wrong, e.g. ${uniq(badGap)[0]}` : '',
)

console.log(
  `\n(${every.length} answer combinations put through recommend(); the numbers are read back out of the English, not out of the code)`,
)
console.log(failed === 0 ? '\nAll quiz maths checks passed.' : `\n${failed} CHECK${failed > 1 ? 'S' : ''} FAILED`)
process.exit(failed === 0 ? 0 : 1)
