/**
 * What the coaching plans are actually worth per hour.
 *
 * The time figures this runs on are assumptions, because the service has
 * never been delivered: zero check-ins submitted, zero calls booked, sixteen
 * messages in seven months. So these checks are not "the business makes
 * $4,700" — they pin the SHAPE of the thing, which holds whether a check-in
 * takes ten minutes or twenty:
 *
 *   - the self-guided plan is the only one with leverage
 *   - the coached plans all converge on roughly the same hourly rate, so the
 *     ladder does not scale what he earns
 *   - cutting a price cuts the hourly rate proportionally, and there is no
 *     volume to make it back
 *
 * When real check-ins exist, change the minutes in PROPOSED and re-run. If
 * these assertions start failing, the conclusion has genuinely moved and the
 * advice should move with it.
 */
import {
  PROPOSED,
  tierEconomics,
  checkInMinutesBudget,
  netOfFees,
  monthlyHours,
  STRIPE_PERCENT,
  STRIPE_FIXED,
  WEEKS_PER_MONTH,
} from '@/lib/coaching-economics'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

/** Twenty coaching hours a week. Not twenty working hours. */
const BUDGET = 20 * WEEKS_PER_MONTH

console.log('THE ONE NUMBER THAT IS NOT A GUESS\n')
ok(STRIPE_PERCENT === 0.029 && STRIPE_FIXED === 0.3, "Stripe's standard US card rate", '2.9% + 30c')
ok(netOfFees(99) === 95.83, '$99 nets $95.83', String(netOfFees(99)))
ok(netOfFees(697) === 676.49, '$697 nets $676.49', String(netOfFees(697)))
ok(netOfFees(19.97) === 19.09, 'and $19.97 nets $19.09', String(netOfFees(19.97)))
ok(netOfFees(0) === 0 && netOfFees(-5) === 0, 'nothing silly comes back from a nonsense price')
/* Four weeks a month is wrong by 8%, which at these margins is the difference
   between a plan working and not. */
ok(WEEKS_PER_MONTH > 4.3 && WEEKS_PER_MONTH < 4.4, 'a month is 4.345 weeks, not 4', String(WEEKS_PER_MONTH))

console.log('\nTHE SELF-GUIDED PLAN IS THE ONLY ONE THAT SCALES\n')
/* This is the finding that matters most, and it vindicates keeping Blueprint
   at $19.97: it is the only membership whose economics improve with volume,
   because it barely consumes the coach at all. */
const bp = tierEconomics(PROPOSED.blueprint.price, PROPOSED.blueprint.commitment, BUDGET)
const coachedKeys = ['momentum', 'accelerator', 'full-experience'] as const
const coached = coachedKeys.map((k) => tierEconomics(PROPOSED[k].price, PROPOSED[k].commitment, BUDGET))
ok(bp.perHour > Math.max(...coached.map((c) => c.perHour)), 'it earns more per coaching hour than any coached plan', `$${bp.perHour}`)
ok(bp.capacity > 100, 'and he could carry hundreds of them', String(bp.capacity))
ok(coached.every((c) => c.capacity < 60), 'where every coached plan caps out in double figures or less', coached.map((c) => c.capacity).join(', '))

console.log('\nTHE LADDER DOES NOT SCALE WHAT HE EARNS\n')
/* Fill the month with any coached plan and the answer is roughly the same.
   The plans differ in price and in how many clients he carries; they do not
   differ much in what his month is worth. */
/* Accelerator and Full Experience still converge: a 2.8x price difference
   worth 3% of a month. More expensive plans buy fewer, more demanding
   clients rather than a better month. */
const bigTwo = [coached[1], coached[2]].map((c) => c.capacityRevenue)
const spread = (Math.max(...bigTwo) - Math.min(...bigTwo)) / Math.min(...bigTwo)
ok(spread < 0.1, 'a full month of accelerator or full experience is within 10%', bigTwo.map((r) => '$' + r).join(' / '))
ok(coached[1].perHour > 40 && coached[1].perHour < 100, 'accelerator sits in the $40-100/hour band', `$${coached[1].perHour}`)
ok(coached[2].perHour > 40 && coached[2].perHour < 100, 'full-experience sits in the $40-100/hour band', `$${coached[2].perHour}`)

console.log('\nMOMENTUM AT $154 PAYS FOR THE 25 MINUTES IT COSTS\n')
/* This section has now been rewritten twice by its own numbers, which is the
   entire reason the minutes and the price live in code.
   First it said the three coached plans converged -- true when a check-in was
   a guessed 15 minutes. Then the check-in was measured at 25 and the same
   assertions failed, so they were rewritten to say $99 was the worst-paid
   thing in the business. Then the price moved to $154 and they failed again.
   Each time the conclusion moved the tests moved with it rather than quietly
   passing, which is what they are for. */
ok(coached[0].price === 154, 'the price is the one that clears $60 an hour', `$${coached[0].price}`)
ok(coached[0].perHour >= 60, 'and it does', `$${coached[0].perHour}`)
ok(coached[0].perHour > coached[1].perHour, 'better than accelerator at $249', `$${coached[0].perHour} vs $${coached[1].perHour}`)
ok(
  coached[0].capacityRevenue > Math.max(...bigTwo),
  'and a month full of it is worth more than a month of either',
  `$${coached[0].capacityRevenue} vs ${bigTwo.map((r) => '$' + r).join(' / ')}`
)

console.log('\nWHICH LEAVES ACCELERATOR AT $249 THE WEAKEST COACHED PLAN\n')
/* The consequence nobody asked for. Cutting Accelerator from $397 to $249
   was proposed before Momentum had a measured cost; now the cheaper plan
   earns more per hour AND more per filled month, while asking far less of
   the coach. A $249 plan that pays less than a $154 one is a plan selling
   the coach's time at a discount he did not choose.
   These assertions are a flag, not an approval. Delete them if Accelerator
   is repriced. */
ok(coached[1].perHour < coached[0].perHour, 'it pays less per hour than the cheaper plan', `$${coached[1].perHour} vs $${coached[0].perHour}`)
ok(coached[1].hours > coached[0].hours * 1.5, 'while costing over half again as much of his time', `${coached[1].hours}h vs ${coached[0].hours}h`)
const acceleratorAtOldPrice = tierEconomics(397, PROPOSED.accelerator.commitment, BUDGET)
ok(acceleratorAtOldPrice.perHour > coached[0].perHour, 'at its current $397 it would still beat Momentum', `$${acceleratorAtOldPrice.perHour}`)

/* The arithmetic that chose $154, kept so the choice can be rechecked. */
const needFor = (target: number) => Math.ceil((coached[0].hours * target + STRIPE_FIXED) / (1 - STRIPE_PERCENT))
ok(needFor(60) > 140 && needFor(60) < 170, '$60/hour needs about $154 a month', `$${needFor(60)}`)
ok(needFor(87) > 210, "and matching accelerator's old rate would need about $223", `$${needFor(87)}`)

console.log('\nCUTTING A PRICE CUTS THE RATE, WITH NO VOLUME TO MAKE IT BACK\n')
/* The brief proposes dropping Accelerator from $397 to $249. The commitment
   does not change, so the whole cut comes out of his hourly rate. */
const at397 = tierEconomics(397, PROPOSED.accelerator.commitment, BUDGET)
const at249 = tierEconomics(249, PROPOSED.accelerator.commitment, BUDGET)
ok(at397.hours === at249.hours, 'the work is identical at either price', `${at249.hours}h a month`)
ok(at249.perHour < at397.perHour * 0.7, 'so a 37% price cut is a 37% pay cut', `$${at397.perHour} -> $${at249.perHour}`)
ok(at397.capacity === at249.capacity, 'and he cannot take more clients to make it up', `${at249.capacity} either way`)

console.log('\nAND IT STILL RESTS ON THE LENGTH OF A CHECK-IN\n')
/* The price now fits a 25-minute check-in. Nothing holds it there. These are
   the numbers to re-read the first time check-ins routinely run long. */
const price = PROPOSED.momentum.price
const budgets = [100, 75, 60, 50].map((t) => [t, checkInMinutesBudget(price, PROPOSED.momentum.commitment, t)] as const)
for (const [target, mins] of budgets) {
  console.log(`        $${target}/hour needs a check-in under ${mins} minutes`)
}
ok(budgets[2][1] >= 25, 'at $154 a 25 minute check-in clears $60/hour', `${budgets[2][1]} min of room`)
ok(budgets[0][1] < 25, 'but $100/hour would need a much shorter one', `${budgets[0][1]} min`)
ok(budgets[0][1] < budgets[3][1], 'and a lower target buys more time, as it must')
ok(
  monthlyHours(PROPOSED.momentum.commitment) < monthlyHours(PROPOSED.accelerator.commitment),
  'momentum costs him less time per client than accelerator',
  `${monthlyHours(PROPOSED.momentum.commitment)}h vs ${monthlyHours(PROPOSED.accelerator.commitment)}h`
)

console.log('\nNOTHING ODD BREAKS IT\n')
const empty = { writtenCheckInMinutes: 0, weeklyCallMinutes: 0, liveTrainingMinutes: 0, monthlyProgrammingMinutes: 0, monthlyAdHocMinutes: 0 }
ok(monthlyHours(empty) === 0, 'a plan that commits no time costs no hours')
ok(tierEconomics(99, empty, BUDGET).capacity === Infinity, 'and has no client ceiling')
ok(checkInMinutesBudget(99, PROPOSED.momentum.commitment, 0) === Infinity, 'a zero hourly target is unbounded')
ok(checkInMinutesBudget(10, PROPOSED.accelerator.commitment, 100) === 0, 'and an impossible one returns zero, not a negative', String(checkInMinutesBudget(10, PROPOSED.accelerator.commitment, 100)))
ok(!/NaN|Infinity/.test(JSON.stringify(tierEconomics(99, PROPOSED.momentum.commitment, BUDGET))), 'no NaN in a normal answer')

console.log(failed === 0 ? '\nAll coaching economics checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
