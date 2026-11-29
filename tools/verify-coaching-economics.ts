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
const revenues = coached.map((c) => c.capacityRevenue)
const spread = (Math.max(...revenues) - Math.min(...revenues)) / Math.min(...revenues)
ok(spread < 0.1, 'a full month of any coached plan is within 10% of the others', revenues.map((r) => '$' + r).join(' / '))
for (const [i, k] of coachedKeys.entries()) {
  ok(coached[i].perHour > 40 && coached[i].perHour < 100, `${k} sits in the $40-100/hour band`, `$${coached[i].perHour}`)
}

console.log('\nCUTTING A PRICE CUTS THE RATE, WITH NO VOLUME TO MAKE IT BACK\n')
/* The brief proposes dropping Accelerator from $397 to $249. The commitment
   does not change, so the whole cut comes out of his hourly rate. */
const at397 = tierEconomics(397, PROPOSED.accelerator.commitment, BUDGET)
const at249 = tierEconomics(249, PROPOSED.accelerator.commitment, BUDGET)
ok(at397.hours === at249.hours, 'the work is identical at either price', `${at249.hours}h a month`)
ok(at249.perHour < at397.perHour * 0.7, 'so a 37% price cut is a 37% pay cut', `$${at397.perHour} -> $${at249.perHour}`)
ok(at397.capacity === at249.capacity, 'and he cannot take more clients to make it up', `${at249.capacity} either way`)

console.log('\nTHE $99 PLAN RESTS ENTIRELY ON THE LENGTH OF A CHECK-IN\n')
/* The number to watch the day real check-ins start arriving. */
const budgets = [100, 75, 60, 50].map((t) => [t, checkInMinutesBudget(99, PROPOSED.momentum.commitment, t)] as const)
for (const [target, mins] of budgets) {
  console.log(`        $${target}/hour needs a check-in under ${mins} minutes`)
}
ok(budgets[0][1] < 6, 'to clear $100/hour it must take under six minutes', `${budgets[0][1]} min`)
ok(budgets[0][1] < budgets[3][1], 'and a lower target buys more time, as it must')
ok(
  monthlyHours(PROPOSED.momentum.commitment) < monthlyHours(PROPOSED.accelerator.commitment),
  'momentum costs him less time per client than accelerator',
  `${monthlyHours(PROPOSED.momentum.commitment)}h vs ${monthlyHours(PROPOSED.accelerator.commitment)}h`
)
/* And yet lands at the same hourly rate — which is the point. A cheaper plan
   that takes proportionally less time is not a worse plan. */
const mo = tierEconomics(99, PROPOSED.momentum.commitment, BUDGET)
const ac = tierEconomics(249, PROPOSED.accelerator.commitment, BUDGET)
ok(Math.abs(mo.perHour - ac.perHour) < 10, '$99 and $249 earn within $10/hour of each other', `$${mo.perHour} vs $${ac.perHour}`)

console.log('\nNOTHING ODD BREAKS IT\n')
const empty = { writtenCheckInMinutes: 0, weeklyCallMinutes: 0, liveTrainingMinutes: 0, monthlyProgrammingMinutes: 0, monthlyAdHocMinutes: 0 }
ok(monthlyHours(empty) === 0, 'a plan that commits no time costs no hours')
ok(tierEconomics(99, empty, BUDGET).capacity === Infinity, 'and has no client ceiling')
ok(checkInMinutesBudget(99, PROPOSED.momentum.commitment, 0) === Infinity, 'a zero hourly target is unbounded')
ok(checkInMinutesBudget(10, PROPOSED.accelerator.commitment, 100) === 0, 'and an impossible one returns zero, not a negative', String(checkInMinutesBudget(10, PROPOSED.accelerator.commitment, 100)))
ok(!/NaN|Infinity/.test(JSON.stringify(tierEconomics(99, PROPOSED.momentum.commitment, BUDGET))), 'no NaN in a normal answer')

console.log(failed === 0 ? '\nAll coaching economics checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
