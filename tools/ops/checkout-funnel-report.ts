/**
 * Who clicked a buy button, and what became of them.
 *
 *   node --experimental-strip-types --import ./tools/_alias-hook.mjs \
 *     tools/ops/checkout-funnel-report.ts [--days=30]
 *
 * READ ONLY. Writes nothing, changes nothing, and never talks to Stripe.
 *
 * WHY IT NO LONGER TALKS TO STRIPE, which is the whole point of the rewrite.
 * This script used to retrieve every Checkout Session from the API one at a
 * time to find out which had completed. That made it correct and useless: it
 * needed a live secret key, so the one person who wanted the answer could not
 * get it, and as far as anything in this repository can tell it was never run.
 * Meanwhile the question went unanswered for thirteen months.
 *
 * The outcome now lives in the checkout_attempts row, written by the webhook
 * from the events Stripe already sends. So this reads one table and stops.
 *
 * WHY IT IS .ts WHEN MOST OPS SCRIPTS ARE .mjs. It has to agree exactly with
 * the card on the coach's dashboard, which means using the same summarize()
 * and the same verdict() rather than a second implementation of "is this one
 * gone". Two implementations of that rule would drift, and the first symptom
 * would be a terminal and a dashboard reporting different conversion rates for
 * the same week.
 */
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import {
  summarize,
  plainSentence,
  suspiciousPlans,
  verdict,
  OUTCOMES_RECORDED_FROM,
  type CheckoutAttemptRow,
} from '@/lib/checkout-funnel'

const args = process.argv.slice(2)
const daysArg = args.find((a) => a.startsWith('--days='))
const days = Number(daysArg ? daysArg.slice('--days='.length) : 90)

const env: Record<string, string> = {}
for (const line of readFileSync(new URL('../../.env.local', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line)
  if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
})

const since = new Date(Date.now() - days * 86400000).toISOString()
const { data, error } = await sb
  .from('checkout_attempts')
  .select('created_at, flow, looks_like_bot, outcome, user_agent, referer')
  .gte('created_at', since)
  .order('created_at', { ascending: false })

if (error) {
  console.error(`\n✖ ${error.message}\n`)
  process.exit(1)
}

type Row = CheckoutAttemptRow & { user_agent: string | null; referer: string | null }
const hits = (data ?? []) as Row[]

console.log(`\nCHECKOUT, last ${days} days\n`)

if (!hits.length) {
  console.log('  No clicks logged in this window.')
  console.log('  The table started collecting on 15 Nov 2026; outcomes started')
  console.log(`  being recorded on ${OUTCOMES_RECORDED_FROM.slice(0, 10)}.\n`)
  process.exit(0)
}

const s = summarize(hits)
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '—')

console.log(`  ${plainSentence(s, days) ?? 'Only robots clicked.'}\n`)
console.log(`  clicks logged           ${String(s.clicks).padStart(5)}`)
console.log(`    from a real browser   ${String(s.people).padStart(5)}   ${pct(s.people, s.clicks)}`)
console.log(`    from a bot or crawler ${String(s.bots).padStart(5)}   ${pct(s.bots, s.clicks)}`)
console.log('')

/* Percentages are taken over the DECIDED ones only -- paid plus left. A
   session somebody is still mid-way through has not converted and has not
   abandoned, and putting it in the denominator makes the conversion rate dip
   every time somebody opens the card form. */
const decided = s.paid + s.gone
console.log(`  of the real browsers:`)
console.log(`    paid                  ${String(s.paid).padStart(5)}   ${pct(s.paid, decided)} of the ones that finished either way`)
console.log(`    left without paying   ${String(s.gone).padStart(5)}   ${pct(s.gone, decided)}`)
console.log(`    still mid-purchase    ${String(s.inFlight).padStart(5)}`)
console.log(`    outcome never saved   ${String(s.unknown).padStart(5)}`)
if (s.unknown) {
  console.log('')
  console.log('  THE LAST LINE IS NOT ABANDONMENT. Those clicks predate the webhook')
  console.log('  recording anything, so a sale among them is equally invisible. They')
  console.log('  can be resolved from Stripe: tools/ops/reconcile-checkout-outcomes.mjs')
}

console.log('\n\nBY PLAN\n')
for (const p of s.byPlan) {
  const judged = p.paid + p.gone + p.inFlight
  const line = judged === 0
    ? `${String(p.people).padStart(4)} tried   (no outcome saved for any of them)`
    : `${String(p.people).padStart(4)} tried   ${p.paid} paid   ${p.gone} left   ${p.inFlight} deciding   ${p.unknown} unrecorded`
  console.log(`  ${p.label.padEnd(20)} ${line}`)
}

const suspicious = suspiciousPlans(s)
if (suspicious.length) {
  console.log('\n\nWORTH CHECKING\n')
  for (const p of suspicious) {
    console.log(`  ${p.label}: ${p.gone} people reached the card screen and none bought.`)
  }
  console.log('')
  console.log('  That is what an unwanted plan looks like and also what a broken')
  console.log('  checkout looks like. The only way to tell them apart is to try')
  console.log('  buying it. Use Stripe test mode: scripts/setup-stripe.mjs.')
}

console.log('\n\nWHERE THE REAL CLICKS CAME FROM\n')
const byRef: Record<string, number> = {}
for (const h of hits.filter((x) => !x.looks_like_bot)) {
  let r = h.referer || '(typed or unknown)'
  try {
    r = new URL(r).pathname
  } catch {
    /* keep as-is */
  }
  byRef[r] = (byRef[r] ?? 0) + 1
}
for (const [r, n] of Object.entries(byRef).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(n).padStart(4)}  ${r}`)
}

if (s.bots) {
  console.log('\n\nWHAT THE BOTS WERE\n')
  const byUa: Record<string, number> = {}
  for (const b of hits.filter((x) => x.looks_like_bot)) {
    const name = (b.user_agent || '').slice(0, 46) || '(no user agent)'
    byUa[name] = (byUa[name] ?? 0) + 1
  }
  for (const [u, n] of Object.entries(byUa).sort((a, b) => b[1] - a[1]).slice(0, 12)) {
    console.log(`  ${String(n).padStart(4)}  ${u}`)
  }
}

/* Spot check: the verdicts must add up to the people. A summary that silently
   drops a row is the failure mode this whole file exists to stop. */
const recount = hits.filter((h) => !h.looks_like_bot).map((h) => verdict(h, Date.now()))
if (recount.length !== s.people || s.paid + s.gone + s.inFlight + s.unknown !== s.people) {
  console.error('\n✖ The verdicts do not add up to the clicks. Do not trust the numbers above.\n')
  process.exit(1)
}
console.log('')
