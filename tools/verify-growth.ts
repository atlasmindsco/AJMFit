/**
 * Checks for lib/growth.ts -- the figures that say what the business is doing.
 *
 * The module's own header records what it found against the live Stripe
 * account: 17 active subscriptions worth $339.49 a month on paper, 72 invoices
 * all marked paid, every one of them for $0.00, and no charge ever. Every
 * subscription carries ZEROOUT, a 100%-off coupon with duration=forever.
 *
 * So the first thing here is a fixture that reproduces exactly that, because
 * the failure being guarded against is not a crash. It is a dashboard quietly
 * averaging three different numbers into one reassuring one. These checks
 * exist to keep `billedMonthlyCents`, `realisedMonthlyCents` and
 * `collectedAllTimeCents` three separate numbers that disagree out loud.
 *
 * Pure in, pure out -- no Stripe, no Supabase, no clock except the `asOf` each
 * function is handed -- so every number below is stated, not sampled.
 */
import {
  monthlyCents,
  isLive,
  revenueSummary,
  peopleSummary,
  funnel,
  worstLeak,
  byMonth,
  churnRate,
  tierMix,
  mirrorDrift,
  money,
  moneyRound,
  percent,
  LIVE_STATUSES,
  RECENTLY_TRAINED_DAYS,
  type SubFact,
  type InvoiceFact,
  type ClientFact,
  type MirrorRow,
} from '../lib/growth.ts'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0

const eq = (label: string, got: any, want: any) => {
  const ok = got === want
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 48), W(got, 14), ok ? '' : `expected ${want}`)
}
const ok_ = (label: string, cond: boolean, detail: string) => {
  if (!cond) fail++
  console.log(W(cond ? '  ok' : '  FAIL', 7), W(label, 48), detail)
}

const ASOF = '2026-12-01T00:00:00.000Z'

const sub = (over: Partial<SubFact> = {}): SubFact => ({
  id: 'sub_x',
  status: 'active',
  tier: 'blueprint',
  listMonthlyCents: 1997,
  effectiveMonthlyCents: 1997,
  discount: null,
  createdAt: '2026-07-12T00:00:00.000Z',
  canceledAt: null,
  personKey: 'someone@example.com',
  personName: 'Someone',
  isTestAccount: false,
  ...over,
})
const ZEROOUT = { name: 'Blueprint Free (zeroout)', percentOff: 100, forever: true }

/* ---------------------------------------------------------------- *
 * Normalising a recurring price to one month
 * ---------------------------------------------------------------- */
console.log('MONTHLY NORMALISATION\n')
eq('monthly passes through', monthlyCents(19700, 'month'), 19700)
eq('accelerator monthly', monthlyCents(24900, 'month'), 24900)
eq('yearly divides by 12', monthlyCents(23964, 'year'), 1997)
eq('every-3-months', monthlyCents(19700, 'month', 3), 6567)
eq('quantity multiplies', monthlyCents(19700, 'month', 1, 2), 39400)
eq('daily uses 30.44', monthlyCents(1000, 'day'), 30440)
eq('unknown interval falls back', monthlyCents(19700, 'fortnight'), 19700)
eq('intervalCount 0 is treated as 1', monthlyCents(19700, 'month', 0), 19700)

// The regression this function exists for: the catalogue sells weekly plans,
// and a weekly price read as a monthly one understates it by over four times.
eq('weekly scales by 4.345', monthlyCents(4900, 'week'), 21291)
ok_('a weekly plan is not counted as its weekly price',
  monthlyCents(4900, 'week') > 4 * 4900,
  `${monthlyCents(4900, 'week')} vs 4900 naive`)

console.log('\nLIVE STATUSES\n')
for (const s of LIVE_STATUSES) ok_(`${s} bills`, isLive(sub({ status: s })), 'live')
for (const s of ['canceled', 'incomplete', 'unpaid', 'incomplete_expired', 'paused']) {
  ok_(`${s} does not bill`, !isLive(sub({ status: s })), 'not live')
}

/* ---------------------------------------------------------------- *
 * THE PRODUCTION STATE, reproduced exactly.
 *
 * 17 Blueprint subscriptions at $19.97 is $339.49 -- the figure in the
 * module header -- and every one of them is on ZEROOUT, so the realised
 * number is zero and nothing has ever been collected.
 * ---------------------------------------------------------------- */
console.log('\nTHE ZEROOUT SITUATION (17 subs, $339.49 on paper, $0 collected)\n')
const zeroSubs: SubFact[] = Array.from({ length: 17 }, (_, i) =>
  sub({
    id: `sub_${i}`,
    listMonthlyCents: 1997,
    effectiveMonthlyCents: 0,
    discount: { ...ZEROOUT },
    personKey: `client${i}@example.com`,
  })
)
const zeroInvoices: InvoiceFact[] = Array.from({ length: 72 }, (_, i) => ({
  createdAt: `2026-${String(5 + (i % 7)).padStart(2, '0')}-15T00:00:00.000Z`,
  subtotalCents: 1997,
  paidCents: 0,
}))
const r = revenueSummary(zeroSubs, zeroInvoices, ASOF)

eq('billed on paper', money(r.billedMonthlyCents), '$339.49')
eq('realised after discounts', r.realisedMonthlyCents, 0)
eq('forgone every month', money(r.forgoneMonthlyCents), '$339.49')
eq('collected, ever', r.collectedAllTimeCents, 0)
eq('collected, last 30 days', r.collectedLast30Cents, 0)
eq('invoices issued', r.invoicesIssued, 72)
eq('invoices that charged and collected nothing', r.invoicesWorthNothing, 72)
eq('free subscriptions', r.freeSubscriptions, 17)
eq('paying subscriptions', r.payingSubscriptions, 0)

// The whole point of the file: these must not be one number.
ok_('billed and collected are different numbers',
  r.billedMonthlyCents > 0 && r.collectedAllTimeCents === 0,
  `billed ${money(r.billedMonthlyCents)}, collected ${money(r.collectedAllTimeCents)}`)
ok_('a forever discount is reported as forever',
  r.discounts.length === 1 && r.discounts[0].forever === true,
  `${r.discounts[0]?.name} x${r.discounts[0]?.count}, forever=${r.discounts[0]?.forever}`)
eq('and priced', money(r.discounts[0].monthlyCostCents), '$339.49')

console.log('\nREVENUE DETAIL\n')
// Cancelled subscriptions must not appear in a monthly run rate.
const mixed = revenueSummary(
  [
    sub({ id: 'a', listMonthlyCents: 1997, effectiveMonthlyCents: 0, discount: { ...ZEROOUT } }),
    sub({ id: 'b', listMonthlyCents: 1997, effectiveMonthlyCents: 0, discount: { ...ZEROOUT } }),
    sub({ id: 'c', tier: 'accelerator', listMonthlyCents: 24900, effectiveMonthlyCents: 24900 }),
    sub({ id: 'd', status: 'canceled', listMonthlyCents: 24900, effectiveMonthlyCents: 24900 }),
  ],
  [
    { createdAt: '2026-07-15T00:00:00.000Z', subtotalCents: 1997, paidCents: 0 },
    { createdAt: '2026-11-20T00:00:00.000Z', subtotalCents: 24900, paidCents: 24900 },
    { createdAt: '2026-10-01T00:00:00.000Z', subtotalCents: 0, paidCents: 0 },
  ],
  ASOF
)
eq('cancelled sub is out of the run rate', mixed.billedMonthlyCents, 1997 + 1997 + 24900)
eq('realised counts only what bills', mixed.realisedMonthlyCents, 24900)
eq('paying subscriptions', mixed.payingSubscriptions, 1)
eq('free subscriptions', mixed.freeSubscriptions, 2)
eq('a $0 subtotal invoice is not "worth nothing"', mixed.invoicesWorthNothing, 1)
eq('collected all time', mixed.collectedAllTimeCents, 24900)
eq('collected in the last 30 days', mixed.collectedLast30Cents, 24900)

// Loudest discount first, which is not insertion order and not alphabetical.
const sorted = revenueSummary(
  [
    sub({ id: 'z1', listMonthlyCents: 1997, effectiveMonthlyCents: 0, discount: { ...ZEROOUT } }),
    sub({ id: 'z2', listMonthlyCents: 1997, effectiveMonthlyCents: 0, discount: { ...ZEROOUT } }),
    sub({ id: 'h1', listMonthlyCents: 24900, effectiveMonthlyCents: 12450,
          discount: { name: 'Half off', percentOff: 50, forever: false } }),
  ],
  [],
  ASOF
)
eq('costliest discount is listed first', sorted.discounts[0].name, 'Half off')
eq('and the cheaper one second', sorted.discounts[1].name, 'Blueprint Free (zeroout)')

// One forever subscription makes the whole group forever -- the open-ended
// one is the fact worth surfacing.
const promoted = revenueSummary(
  [
    sub({ id: 'p1', effectiveMonthlyCents: 0,
          discount: { name: 'Launch', percentOff: 100, forever: false } }),
    sub({ id: 'p2', effectiveMonthlyCents: 0,
          discount: { name: 'Launch', percentOff: 100, forever: true } }),
  ],
  [],
  ASOF
)
ok_('one forever member makes the group forever',
  promoted.discounts[0].forever === true,
  `Launch x${promoted.discounts[0].count}, forever=${promoted.discounts[0].forever}`)

const empty = revenueSummary([], [], ASOF)
ok_('no subscriptions is zeroes, not NaN',
  [empty.billedMonthlyCents, empty.realisedMonthlyCents, empty.collectedAllTimeCents].every(Number.isFinite),
  `${empty.billedMonthlyCents}/${empty.realisedMonthlyCents}/${empty.collectedAllTimeCents}`)

/* ---------------------------------------------------------------- *
 * Who is actually a customer
 * ---------------------------------------------------------------- */
console.log('\nPEOPLE (rows are not customers)\n')
const people = peopleSummary([
  // One person, three live subscriptions -- somebody's actual money.
  sub({ id: 'r1', personKey: 'ruth@example.com', personName: 'Dana',
        listMonthlyCents: 1997, effectiveMonthlyCents: 0, discount: { ...ZEROOUT } }),
  sub({ id: 'r2', personKey: 'ruth@example.com', personName: 'Dana',
        listMonthlyCents: 1997, effectiveMonthlyCents: 0, discount: { ...ZEROOUT } }),
  sub({ id: 'r3', personKey: 'ruth@example.com', personName: 'Dana',
        listMonthlyCents: 1997, effectiveMonthlyCents: 0, discount: { ...ZEROOUT } }),
  sub({ id: 'b1', personKey: 'bob@example.com', personName: 'Bob' }),
  // A seeded account with two subscriptions is not a double-billed customer.
  sub({ id: 't1', personKey: 'seed@ajmfit.test', isTestAccount: true }),
  sub({ id: 't2', personKey: 'seed@ajmfit.test', isTestAccount: true }),
  // Cancelled, so out of every count below.
  sub({ id: 'c1', status: 'canceled', personKey: 'carol@example.com' }),
])
eq('live subscriptions', people.liveSubscriptions, 6)
eq('distinct people behind them', people.distinctPeople, 3)
eq('test accounts', people.testAccounts, 1)
eq('real people', people.realPeople, 2)
eq('double-billed people', people.doubleBilled.length, 1)
eq('and it is the right one', people.doubleBilled[0].name, 'Dana')
eq('her subscription count', people.doubleBilled[0].subscriptions, 3)

// The distinction that matters while ZEROOUT is on them: the extra copies cost
// her nothing today, and would cost her $39.94 a month the moment it comes off.
eq('extra copies bill nothing today', people.doubleBilled[0].extraMonthlyCents, 0)
eq('but would bill this at list', money(people.doubleBilled[0].extraListMonthlyCents), '$39.94')

// isTestAccount is per subscription; a person counts as test only if EVERY one
// of theirs is. A real person with one seeded row is still a real person.
const half = peopleSummary([
  sub({ id: 'h1', personKey: 'dana@example.com', isTestAccount: true }),
  sub({ id: 'h2', personKey: 'dana@example.com', isTestAccount: false }),
])
eq('part-seeded person counts as real', half.realPeople, 1)
eq('and is still double-billed', half.doubleBilled.length, 1)

/* ---------------------------------------------------------------- *
 * The funnel
 * ---------------------------------------------------------------- */
console.log('\nFUNNEL\n')
const client = (over: Partial<ClientFact> = {}): ClientFact => ({
  personKey: 'c@example.com',
  name: 'C',
  isTestAccount: false,
  hasProgram: true,
  everLoggedSet: true,
  lastWorkoutDate: '2026-11-25',
  ...over,
})
// 10 signed up, 9 given a program, 3 ever logged a set, 2 training recently.
const clients: ClientFact[] = [
  ...Array.from({ length: 2 }, (_, i) => client({ personKey: `cur${i}` })),
  client({ personKey: 'lapsed', lastWorkoutDate: '2026-09-01' }),
  ...Array.from({ length: 6 }, (_, i) =>
    client({ personKey: `idle${i}`, everLoggedSet: false, lastWorkoutDate: null })),
  client({ personKey: 'noprog', hasProgram: false, everLoggedSet: false, lastWorkoutDate: null }),
  // A seeded account training every day must not flatter the last step.
  client({ personKey: 'seed', isTestAccount: true, lastWorkoutDate: '2026-11-30' }),
]
const steps = funnel(clients, ASOF)
eq('four steps, no more', steps.length, 4)
eq('signed up', steps[0].count, 10)
eq('has a program', steps[1].count, 9)
eq('logged a first set', steps[2].count, 3)
eq(`trained in ${RECENTLY_TRAINED_DAYS} days`, steps[3].count, 2)
eq('first step loses nobody', steps[0].lost, 0)
eq('program step loses one', steps[1].lost, 1)
eq('first-set step loses six', steps[2].lost, 6)
eq('share is of the people who started', percent(steps[2].share), '30%')
ok_('the seeded account is excluded throughout',
  steps[0].count === 10, 'joined counts 10 real, not 11')

const leak = worstLeak(steps)
eq('worst leak is the first set', leak?.label, 'Logged a first set')
eq('and it is sized', leak?.lost, 6)

const healthy = funnel([client({ personKey: 'a' }), client({ personKey: 'b' })], ASOF)
eq('nothing lost -> no leak', worstLeak(healthy), null)

const none = funnel([], ASOF)
ok_('no clients is zeroes, not NaN',
  none.every((s) => s.count === 0 && s.share === 0),
  none.map((s) => s.share).join(','))

/* ---------------------------------------------------------------- *
 * Movement over time
 * ---------------------------------------------------------------- */
console.log('\nBY MONTH (a quiet month is a finding, not a gap)\n')
const rows = byMonth(
  [
    sub({ id: 'm1', createdAt: '2026-07-12T00:00:00.000Z', canceledAt: '2026-09-20T00:00:00.000Z' }),
    sub({ id: 'm2', createdAt: '2026-07-15T00:00:00.000Z' }),
    sub({ id: 'm3', createdAt: '2026-09-05T00:00:00.000Z' }),
  ],
  ASOF
)
eq('july through december, inclusive', rows.length, 6)
eq('first month', rows[0].month, '2026-07')
eq('last month is asOf, not the last event', rows[rows.length - 1].month, '2026-12')
eq('july started two', rows[0].started, 2)
eq('august is present and empty', rows[1].month, '2026-08')
eq('with no movement', rows[1].started + rows[1].cancelled, 0)
eq('september started one', rows[2].started, 1)
eq('and cancelled one', rows[2].cancelled, 1)
eq('so september nets zero', rows[2].net, 0)
ok_('no month is skipped',
  rows.every((row, i) => i === 0 || row.month > rows[i - 1].month),
  rows.map((x) => x.month).join(' '))
eq('no subscriptions at all -> no rows', byMonth([], ASOF).length, 0)

console.log('\nCHURN\n')
const churn = churnRate(rows)
eq('the first month has no opening base', churn[0].rate, null)
eq('august churned nothing', churn[1].rate, 0)
eq('september lost one of two', percent(churn[2].rate ?? -1), '50%')

/* ---------------------------------------------------------------- *
 * Tier mix
 * ---------------------------------------------------------------- */
console.log('\nTIER MIX (the zeroes are the point)\n')
const TIERS = ['blueprint', 'momentum', 'accelerator', 'full-experience']
const mix = tierMix(
  [
    sub({ id: 'b1', tier: 'blueprint', effectiveMonthlyCents: 0 }),
    sub({ id: 'b2', tier: 'blueprint', effectiveMonthlyCents: 0 }),
    sub({ id: 'b3', tier: 'blueprint', effectiveMonthlyCents: 0 }),
    sub({ id: 'b4', tier: 'blueprint', status: 'canceled', effectiveMonthlyCents: 0 }),
  ],
  TIERS
)
eq('every membership gets a row', mix.length, 4)
eq('blueprint live', mix[0].live, 3)
eq('blueprint ever sold, including cancelled', mix[0].everSold, 4)
eq('and bills nothing', mix[0].monthlyCents, 0)
ok_('the three unsold memberships still appear',
  mix.slice(1).every((t) => t.everSold === 0 && t.live === 0),
  mix.slice(1).map((t) => `${t.tier}:${t.everSold}`).join(' '))

/* ---------------------------------------------------------------- *
 * Does the local mirror tell the truth?
 * ---------------------------------------------------------------- */
console.log('\nMIRROR DRIFT\n')
const stripeSide: SubFact[] = [
  sub({ id: 'sub_1', status: 'active', tier: 'blueprint', personName: 'Ann' }),
  sub({ id: 'sub_2', status: 'canceled', tier: 'blueprint', personName: 'Ben' }),
  sub({ id: 'sub_3', status: 'active', tier: 'momentum', personName: 'Cat' }),
  sub({ id: 'sub_4', status: 'active', tier: 'accelerator', personName: 'Dee' }),
]
const localSide: MirrorRow[] = [
  { stripeSubscriptionId: 'sub_1', status: 'active', tier: 'blueprint', personName: 'Ann' },
  // Stripe says this one is cancelled.
  { stripeSubscriptionId: 'sub_2', status: 'active', tier: 'blueprint', personName: 'Ben' },
  // Stripe has never heard of it -- the phantom Accelerator trial.
  { stripeSubscriptionId: 'sub_99', status: 'trialing', tier: 'accelerator', personName: 'Eve' },
  // A local row with no Stripe id at all.
  { stripeSubscriptionId: null, status: 'active', tier: 'blueprint', personName: 'Fay' },
  // Right subscription, wrong tier.
  { stripeSubscriptionId: 'sub_4', status: 'active', tier: 'blueprint', personName: 'Dee' },
  // sub_3 is simply absent locally.
]
const drift = mirrorDrift(stripeSide, localSide)
const kinds = (k: string) => drift.filter((d) => d.kind === k).length
eq('total disagreements', drift.length, 5)
eq('wrong status', kinds('status'), 1)
eq('wrong tier', kinds('tier'), 1)
eq('local rows Stripe cannot confirm', kinds('missing_in_stripe'), 2)
eq('Stripe rows the app never saw', kinds('missing_locally'), 1)
ok_('the cancelled-but-active row is named',
  drift.some((d) => d.kind === 'status' && d.detail.includes('local says active') && d.detail.includes('Stripe says canceled')),
  drift.find((d) => d.kind === 'status')?.detail ?? '-')
ok_('every drift carries something a human can act on',
  drift.every((d) => d.detail.length > 10),
  `${drift.length} rows, shortest ${Math.min(...drift.map((d) => d.detail.length))} chars`)

// Agreement must be silent, or the check is noise.
const agreed = mirrorDrift(
  [sub({ id: 'sub_1', status: 'active', tier: 'blueprint' })],
  [{ stripeSubscriptionId: 'sub_1', status: 'active', tier: 'blueprint', personName: 'Ann' }]
)
eq('a truthful mirror reports nothing', agreed.length, 0)

// A mirror row that simply does not know its status or tier is not a conflict.
const unknowns = mirrorDrift(
  [sub({ id: 'sub_1', status: 'active', tier: 'blueprint' })],
  [{ stripeSubscriptionId: 'sub_1', status: null, tier: null, personName: null }]
)
eq('nulls locally are not a disagreement', unknowns.length, 0)

/* ---------------------------------------------------------------- *
 * Formatting -- every screen says it the same way
 * ---------------------------------------------------------------- */
console.log('\nFORMATTING\n')
eq('zero', money(0), '$0.00')
eq('blueprint', money(1997), '$19.97')
eq('accelerator', money(24900), '$249.00')
eq('the run rate', money(33949), '$339.49')
eq('thousands get a comma', money(123456789), '$1,234,567.89')
eq('rounded, cents are noise', moneyRound(33949), '$339')
eq('rounded accelerator', moneyRound(24900), '$249')
eq('rounding can carry into a comma', moneyRound(99950), '$1,000')
eq('percent of nothing', percent(0), '0%')
eq('a third', percent(0.333), '33%')
eq('half', percent(0.5), '50%')
eq('all of it', percent(1), '100%')

console.log('\n' + (fail === 0 ? 'ALL GROWTH CHECKS PASSED' : `*** ${fail} FAILURES ***`))
// The sweep that runs these suites decides pass or fail from the exit code,
// so a suite that counts a failure and then exits 0 is a suite whose failures
// nobody sees. This file had no exit at all.
process.exit(fail === 0 ? 0 : 1)
