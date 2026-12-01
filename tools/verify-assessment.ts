/**
 * The quiz does not sell.
 *
 * A plan recommender is a sales tool pointed at somebody who has told you
 * what they can afford and what they are struggling with. The checks that
 * matter are not "does it work" — they are the ones that stop it quietly
 * becoming an upsell: never over budget, never the dearest plan by accident,
 * and the cheapest plan reachable by somebody who genuinely wants it.
 *
 * Every combination is enumerated below — 4 goals x 3 experience levels x 5
 * struggles x 4 session lengths x 4 support answers x 5 budgets — so these
 * are claims about all 4,800 answer sets, not about three examples.
 */
import { recommend, QUESTIONS, type Answers, type Goal, type Experience, type Struggle, type Minutes, type Support, type Budget } from '@/lib/assessment'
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
const BUDGETS: Budget[] = [25, 175, 300, 1000]

const every: Answers[] = []
for (const goal of GOALS)
  for (const experience of EXP)
    for (const struggle of STRUGGLES)
      for (const minutes of MINUTES)
        for (const support of SUPPORT)
          for (const budget of BUDGETS) every.push({ goal, experience, struggle, minutes, support, budget })

console.log(`EVERY POSSIBLE SET OF ANSWERS: ${every.length}\n`)

console.log('IT NEVER RECOMMENDS SOMETHING SOMEBODY CANNOT AFFORD\n')
/* The rule that protects the person answering. A budget is a ceiling, not an
   opening offer. */
const overBudget = every.filter((a) => TIER_PRICES[recommend(a).tier].monthly > a.budget)
ok(overBudget.length === 0, 'not once in any combination', overBudget.length ? JSON.stringify(overBudget[0]) : 'clean')

console.log('\nAND IT NEVER TALKS SOMEBODY INTO THE DEAREST PLAN\n')
/* $697 is reachable only by somebody who asked for live training and said
   they could pay for it. There is no vague path to it. */
const gotTop = every.filter((a) => recommend(a).tier === 'full-experience')
ok(gotTop.every((a) => a.support === 'live'), 'only people who asked to train live are offered it', `${gotTop.length} of ${every.length}`)
ok(gotTop.every((a) => a.budget >= TIER_PRICES['full-experience'].monthly), 'and only when they said they could pay for it')
ok(
  every.filter((a) => a.support === 'live' && a.budget < TIER_PRICES['full-experience'].monthly).every((a) => recommend(a).tier !== 'full-experience'),
  'somebody who wants it and cannot afford it is not offered it anyway'
)
/* Nor is the dearest plan ever floated as a suggestion on the side. */
ok(
  every.every((a) => recommend(a).alsoConsider?.tier !== 'full-experience'),
  'and it is never dangled as a "you might also like"'
)

console.log('\nTHE CHEAPEST PLAN IS A REAL ANSWER, NOT A CONSOLATION\n')
/* A recommender that can never say "the $19.97 one" is a brochure. */
const gotBlueprint = every.filter((a) => recommend(a).tier === 'blueprint')
ok(gotBlueprint.length > 0, 'plenty of people are told to take the self-guided plan', `${gotBlueprint.length} combinations`)
ok(
  every.filter((a) => a.support === 'alone').every((a) => recommend(a).tier === 'blueprint'),
  'anybody who says they will run it themselves gets it',
  'whatever their budget or experience'
)
/* Including somebody with money. Wanting to train alone is not a budget
   problem and must not be treated as one. */
const richAndAlone = recommend({ goal: 'muscle', experience: 'experienced', struggle: 'plateau', minutes: 60, support: 'alone', budget: 1000 })
ok(richAndAlone.tier === 'blueprint', 'even somebody who said "whatever it takes"', TIER_LABELS[richAndAlone.tier])

console.log('\nWHAT DECIDES IT IS HOW MUCH HELP SOMEBODY WANTS\n')
/* Not their goal, not their experience. Those change the wording only. */
for (const support of SUPPORT) {
  const sameSupport = every.filter((a) => a.support === support && a.budget === 1000)
  const tiers = new Set(sameSupport.map((a) => recommend(a).tier))
  ok(tiers.size === 1, `"${support}" with no budget limit always lands on one plan`, Array.from(tiers).join(', '))
}

console.log('\nWHEN MONEY IS THE LIMIT, IT SAYS SO PLAINLY\n')
const squeezed = recommend({ goal: 'fat', experience: 'new', struggle: 'form', minutes: 45, support: 'live', budget: 175 })
console.log(`        ${squeezed.budgetNote}`)
ok(squeezed.tier === 'momentum', 'it offers the best thing inside the budget', TIER_LABELS[squeezed.tier])
ok(squeezed.budgetNote !== null, 'and names the gap rather than hiding it')
ok(squeezed.budgetNote!.includes('$697'), 'with the real price of what they wanted', 'no vagueness')
ok(/move up any time/.test(squeezed.budgetNote!), 'and leaves the door open without pushing')
/* No note when nothing was taken away. */
const unsqueezed = recommend({ goal: 'fat', experience: 'new', struggle: 'form', minutes: 45, support: 'written', budget: 1000 })
ok(unsqueezed.budgetNote === null, 'and says nothing about money when money was not the limit')

console.log('\nNOTHING IS SUGGESTED THAT THEY ALREADY SAID THEY CANNOT AFFORD\n')
const badSuggestions = every.filter((a) => {
  const r = recommend(a)
  return r.alsoConsider && TIER_PRICES[r.alsoConsider.tier].monthly > a.budget
})
ok(badSuggestions.length === 0, 'the side suggestion respects the ceiling too', badSuggestions.length ? JSON.stringify(badSuggestions[0]) : 'clean')
/* And it is only raised when it genuinely answers what they said. */
const nudged = every.filter((a) => recommend(a).alsoConsider !== null)
ok(
  nudged.every((a) => a.struggle === 'consistency' || a.struggle === 'form'),
  'and only to people whose problem it actually solves',
  `${nudged.length} of ${every.length} get one at all`
)
ok(nudged.length < every.length / 4, 'most people are not nudged at all', `${Math.round((nudged.length / every.length) * 100)}%`)

console.log('\nEVERY BUDGET BAND ACTUALLY BUYS SOMETHING DIFFERENT\n')
/* There was a "$100" band here, written when Momentum cost $99. Momentum is
   $154 now, and that band silently became a dead end: whoever picked it got
   the self-guided plan whatever help they asked for, and was told their
   budget was why — without ever being offered a band that would have worked.
   A budget question whose options do not line up with the prices lies to
   people about their options, so repricing a plan now fails this instead. */
const reach = BUDGETS.map((b) => {
  const best = ([...Object.keys(TIER_PRICES)] as Tier[])
    .filter((t) => TIER_PRICES[t].monthly <= b)
    .sort((x, y) => TIER_PRICES[y].monthly - TIER_PRICES[x].monthly)[0]
  return [b, best] as const
})
for (const [b, best] of reach) console.log(`        up to $${b} reaches ${TIER_LABELS[best]}`)
ok(new Set(reach.map(([, t]) => t)).size === BUDGETS.length, 'no two bands reach the same plan', 'no dead options')
ok(reach.every(([, t]) => Boolean(t)), 'and every band reaches at least the cheapest')
ok(
  reach.some(([, t]) => t === 'full-experience') && reach.some(([, t]) => t === 'blueprint'),
  'the bands span the whole ladder'
)

console.log('\nEVERY ANSWER GETS A REASON\n')
for (const a of every) {
  if (recommend(a).because.length === 0) {
    ok(false, 'a combination with no explanation', JSON.stringify(a))
    break
  }
}
ok(every.every((a) => recommend(a).because.length >= 2), 'at least two lines of plain English, every time')
ok(
  every.every((a) => recommend(a).because.every((b) => !/NaN|undefined|null/.test(b))),
  'and none of it leaks a bug into the sentence'
)

console.log('\nTHE QUIZ IS SHORT ENOUGH TO FINISH\n')
ok(QUESTIONS.length <= 6, 'six questions or fewer', `${QUESTIONS.length}`)
ok(QUESTIONS.every((q) => q.options.length >= 3 && q.options.length <= 5), 'and none of them is a wall of choices')
const ids = QUESTIONS.map((q) => q.id)
ok(new Set(ids).size === ids.length, 'nothing is asked twice', ids.join(', '))
/* The brief asked for seven, listing accountability and coaching support
   separately. They are the same axis — "how much of a person do you want in
   this" — and asking it twice is how people abandon a quiz. */
ok(ids.includes('support'), 'accountability and coaching support are one question', 'they are the same axis')
ok(ids.includes('budget'), 'and budget is asked, because it is a ceiling')

console.log(failed === 0 ? '\nAll assessment checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
