/**
 * Claims the customer sees must be claims the data supports.
 *
 * Run: node --experimental-strip-types --import ./tools/_alias-hook.mjs tools/verify-marketing-claims.ts
 *
 * WHAT WAS WRONG. A "Most Popular" ribbon sat on The Accelerator, which has
 * ZERO active subscriptions. The Blueprint has all 18. It was a claim about
 * customers made against the customer data, and the brief forbids it in terms:
 * do not label a membership as most popular unless actual customer data
 * supports that claim.
 *
 * It had been removed from components/sections/Pricing.tsx in an earlier pass,
 * with a careful comment explaining why -- and TWO MORE COPIES were left live,
 * on /work-with-me and in the intake form. The one on /work-with-me was visible
 * on the public pricing page on 19 December 2026 and was found by opening the
 * page in a browser, not by reading the code.
 *
 * That is the lesson this file encodes: removing a claim from the place you
 * happen to be looking at does not remove the claim. So the check sweeps every
 * customer-facing file rather than the three that were wrong.
 *
 * SUBSCRIPTION COUNTS ARE NOT IN THE REPOSITORY, so this cannot verify that a
 * popularity badge is true -- only that none is being made. If a badge is ever
 * wanted back it needs a real figure behind it, and this check needs updating
 * to know where that figure comes from.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { TIER_PRICES, weeklyCostOverAYear, type Tier } from '@/lib/stripe/catalog'
import { TIER_SCHEDULING } from '@/lib/scheduling-tiers'
import { QUESTIONS, recommend, type Answers, type Support } from '@/lib/assessment'
import { FINDINGS, ALIGNMENT } from '@/lib/research'
import {
  NEWSLETTER_CADENCE,
  CADENCE_VERIFIED,
  CADENCE_MAX_AGE_DAYS,
  cadenceWord,
  cadenceSuffix,
  cadenceLead,
} from '@/lib/newsletter-cadence'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ✓ ' : '  ✖ '}${label}${!cond && extra ? '  — ' + extra : ''}`)
}

/* Comments in these files discuss the very claims being checked, so strip them
   first. Checks matching their own prose has bitten five times now. */
const codeOnly = (s: string): string =>
  s
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')

/** Every file a customer can reach. The brief page is the coach's, and dated. */
const CUSTOMER_DIRS = ['app/(site)', 'components/sections', 'components/forms', 'components/ui']

function walk(dir: string): string[] {
  let out: string[] = []
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }
  for (const e of entries) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) out = out.concat(walk(p))
    else if (p.endsWith('.tsx') || p.endsWith('.ts')) out.push(p)
  }
  return out
}
const customerFiles = CUSTOMER_DIRS.flatMap(walk)

// ---- popularity and scarcity ---------------------------------------------
console.log('\nPOPULARITY AND SCARCITY\n')

ok(
  customerFiles.length >= 10,
  'there are customer-facing files to sweep',
  `${customerFiles.length} — if this is small the sweep below proves nothing`,
)

const POPULARITY = /most[\s-]*popular|best[\s-]*seller|bestselling|most[\s-]*chosen|fan[\s-]*favourite|fan[\s-]*favorite|#1 choice/i
const popularityHits = customerFiles.filter((f) => POPULARITY.test(codeOnly(readFileSync(f, 'utf8'))))
ok(
  popularityHits.length === 0,
  'no customer-facing file claims a plan is the most popular',
  `${popularityHits.join(', ')} — The Accelerator has 0 active subscriptions; The Blueprint has all 18`,
)

const SCARCITY = /only \d+ (spots?|places?|seats?) (left|remaining)|limited time only|ends tonight|\d+ people are viewing|selling fast/i
const scarcityHits = customerFiles.filter((f) => SCARCITY.test(codeOnly(readFileSync(f, 'utf8'))))
ok(scarcityHits.length === 0, 'and none manufactures scarcity', scarcityHits.join(', '))

/* The claim was removed three times across two passes. Name the files that
   carried it, so putting it back is loud rather than quiet. */
const CARRIED_IT = [
  'app/(site)/work-with-me/page.tsx',
  'components/forms/IntakeForm.tsx',
  'components/sections/Pricing.tsx',
]
for (const f of CARRIED_IT) {
  const src = readFileSync(f, 'utf8')
  ok(!POPULARITY.test(codeOnly(src)), `${f} still carries no popularity badge`)
  /* Case-insensitive on purpose: one of the notes writes it "MOST POPULAR".
     What matters is that somebody grepping the codebase for the badge lands on
     the explanation, not the capitalisation they happen to use. Safe to test
     against the raw source because the sweep above strips comments first, so
     this cannot be what makes the sweep pass. */
  ok(
    /most popular/i.test(src),
    `${f} keeps the note saying why`,
    'the comment is the only thing stopping somebody adding it back in good faith',
  )
}

// ---- the plan quiz describes the plan it lands on ------------------------
console.log('\nTHE PLAN QUIZ DESCRIBES THE PLAN IT LANDS ON\n')

/* Added 20 December 2026, to close a COVERAGE GAP rather than fix a bug.

   The sweep above walks app/(site) and components/*. The words /find-my-plan
   actually shows a customer do not live there -- they live in
   lib/assessment.ts, which nothing was checking. The page itself is clean: it
   reads every label and price from the catalog and decides nothing.

   Two of those sentences promise calls. "You wanted a coach who looks at your
   lifts and talks to you weekly" is shown for the `video` answer, and a
   question hint offers "Weekly call and form review". Both were checked
   against TIER_SCHEDULING and both are TRUE today, because video maps to The
   Accelerator and live to The Full Experience, which are exactly the two
   plans that book calls.

   Nothing holds that mapping in place. Point `video` at Momentum and the
   sentence becomes a promise of a weekly call on a plan that books none --
   the same bug as the homepage, in a file the sweep never opens. So assert
   the mapping rather than the words. */
const CALL_ANSWERS: Support[] = ['video', 'live']
const NO_CALL_ANSWERS: Support[] = ['alone', 'written']

/* Answered with the top budget, so the recommendation is what they WANTED
   rather than what they could afford -- the downgrade path has its own note
   and its own verifier. */
const ask = (support: Support): Answers => ({
  goal: 'muscle',
  struggle: 'consistency',
  minutes: 60,
  support,
  budget: 1000,
})

for (const support of CALL_ANSWERS) {
  const t = recommend(ask(support)).tier
  ok(TIER_SCHEDULING[t].onboardingSlug !== null,
    `answering "${support}" lands on a plan that books a call (${t})`,
    'the quiz says a coach will talk to them; this is the plan it sends them to')
}
for (const support of NO_CALL_ANSWERS) {
  const t = recommend(ask(support)).tier
  ok(TIER_SCHEDULING[t].onboardingSlug === null,
    `answering "${support}" lands on a plan with no call, as its wording says (${t})`,
    '"without the cost of calls" has to stay true of the plan it recommends')
}

/* The weekly promise specifically: `video` says "talks to you weekly", so
   that plan needs a recurring slot, not merely an onboarding call. */
const videoTier = recommend(ask('video')).tier
ok(TIER_SCHEDULING[videoTier].weekly.length > 0,
  `the plan behind "talks to you weekly" has a recurring slot (${videoTier})`,
  'an onboarding call alone would not make that sentence true')

/* Anti-vacuous: the answers above have to be real options, or the loops
   prove nothing about a quiz nobody can take. */
const supportQ = QUESTIONS.find((q) => q.id === 'support')
ok(supportQ !== undefined, 'the quiz still asks about support')
const offered = (supportQ?.options ?? []).map((o) => String(o.value))
for (const support of [...CALL_ANSWERS, ...NO_CALL_ANSWERS]) {
  ok(offered.includes(support), `"${support}" is an answer a customer can actually give`)
}

// ---- the newsletter promises only the cadence it keeps -------------------
console.log('\nTHE NEWSLETTER PROMISES ONLY THE CADENCE IT KEEPS\n')

/* Added 20 December 2026. Three places promised a WEEKLY newsletter: the
   "what you get" list on /blog and two lines in the signup component shown on
   /blog and under every post. The live Kit archive held ONE issue, dated 21
   June 2026 -- a single send in about 26 weeks.

   This one sat on a form asking for an email address, which is what makes it
   worse than ordinary drift: people gave an address for a cadence that had
   never once been met.

   The cadence is now one declared constant and the copy reads it, so the two
   cannot disagree. These checks read it too rather than restating it. */
const newsletterFiles = [
  'app/(site)/blog/page.tsx',
  'components/newsletter/NewsletterSignup.tsx',
]

/* A cadence word typed straight into the copy is the failure mode, whatever
   the constant happens to say: the constant must be the only source. */
const TYPED_CADENCE = /(weekly|every\s+week|each\s+week|every\s+month|monthly)/i
const typedIn = newsletterFiles.filter((p) => TYPED_CADENCE.test(codeOnly(readFileSync(p, 'utf8'))))
ok(typedIn.length === 0,
  'no newsletter copy types a cadence in by hand',
  `${typedIn.join(', ')} — say it through NEWSLETTER_CADENCE so the claim and the sending cannot drift apart`)

/* And the helpers really are wired in, or the check above passes vacuously
   on copy that simply stopped mentioning a cadence at all. */
for (const p of newsletterFiles) {
  ok(/cadenceLead\(|cadenceWord\(\)|cadenceSuffix\(\)/.test(readFileSync(p, 'utf8')),
    `${p.split('/').pop()} states its cadence through the declared constant`)
}

/* While the constant is null the helpers must contribute nothing, so the
   sentences read correctly with no frequency in them. */
if (NEWSLETTER_CADENCE === null) {
  ok(cadenceWord() === '' && cadenceSuffix() === '',
    'with no claimable cadence the copy says none',
    `got "${cadenceWord()}" and "${cadenceSuffix()}"`)
} else {
  ok(cadenceWord() !== '' && cadenceSuffix() !== '',
    `the declared ${NEWSLETTER_CADENCE} cadence reaches the copy`)
}

/* Dropping the cadence word also dropped the capital letter it carried:
   "Weekly training insights" became "training insights", lowercase, on a
   live page. Every check above still passed -- none of them reads capitals
   -- and only loading the page caught it. So assert the rendered case
   directly, which holds whichever way the constant is set. */
for (const sample of [
  'training insights & programming tips',
  'training, nutrition, and mindset, straight to your inbox',
]) {
  const led = cadenceLead(sample)
  ok(/^[A-Z]/.test(led),
    `a sentence led by the cadence helper starts with a capital ("${led.slice(0, 26)}...")`,
    'with no cadence word to lead with, the first real word has to be capitalised')
}

/* A cadence is a claim about ongoing behaviour, so it expires. No verifier
   can call Kit -- CI has no API key -- so the substitute is the testimonial
   rule again: record when it was last checked, and let it go stale. While the
   cadence is null nothing is claimed and none of this applies. */
if (NEWSLETTER_CADENCE !== null) {
  ok(typeof CADENCE_VERIFIED === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(CADENCE_VERIFIED),
    'a stated cadence records when it was checked against the archive',
    'set CADENCE_VERIFIED to the day you actually opened Kit and counted')
  const ageDays = CADENCE_VERIFIED
    ? Math.floor((Date.now() - Date.parse(CADENCE_VERIFIED)) / 86_400_000)
    : Number.POSITIVE_INFINITY
  ok(ageDays <= CADENCE_MAX_AGE_DAYS,
    `the ${NEWSLETTER_CADENCE} claim has been checked within ${CADENCE_MAX_AGE_DAYS} days`,
    `last checked ${CADENCE_VERIFIED ?? "never"}, ${ageDays} days ago — open the archive and count, or set the cadence back to null`)
} else {
  /* Nothing is claimed, so nothing can be stale. Asserted rather than skipped
     so the branch is visible in the output either way. */
  ok(cadenceWord() === '', 'no cadence is claimed, so none can go stale')
}

/* The constant lives apart from lib/blog.ts because that module carries
   KIT_API_KEY and the signup form is a client component. Importing the
   server module there could pull the key into a browser bundle. */
const signup = readFileSync('components/newsletter/NewsletterSignup.tsx', 'utf8')
ok(/'use client'/.test(signup), 'the signup form is a client component',
  'if this stops being true the import rule below needs rethinking, not deleting')
ok(!/from '@\/lib\/blog'/.test(codeOnly(signup)),
  'and does not import the server-only blog module',
  'lib/blog.ts holds KIT_API_KEY and its own header forbids this')

// ---- the training-gap claim matches the research it rests on -------------
console.log('\nTHE TRAINING-GAP CLAIM MATCHES ITS RESEARCH\n')

/* Added 20 December 2026. /about claimed "Most people train at about 60% of
   their actual capacity" under a heading "The 40% Gap". It had a real source
   and the source says something else: people self-select about 53% of their
   1RM, and 60-70% is the ACSM RECOMMENDATION they fall short of. The page was
   quoting the target and calling it the behaviour.

   These checks read lib/research.ts rather than restating its numbers, so the
   copy and the evidence cannot drift apart. */
const about = readFileSync('app/(site)/about/page.tsx', 'utf8')
const aboutCode = codeOnly(about)

const gapAlignment = ALIGNMENT.find((a) => a.rule.includes('about/page.tsx'))
ok(gapAlignment !== undefined,
  'the about page claim is recorded in the alignment table',
  'a public claim resting on research belongs there, whichever way it comes out')
ok(gapAlignment?.alignment === 'supported',
  'and the table says the evidence supports it',
  `it says "${gapAlignment?.alignment}" — if the copy still disagrees with the research, fix the copy`)

/* The findings behind it have to exist and still say what the copy assumes. */
for (const id of gapAlignment?.findings ?? []) {
  ok(FINDINGS.some((x) => x.id === id), `${id} exists for the about page to rest on`)
}
const pooled = FINDINGS.find((x) => x.id === 'RES-019')
ok(/53%\s+of\s+their\s+(1RM|one-repetition maximum)/.test(pooled?.outcome ?? ''),
  'RES-019 still reports the 53% figure the copy is built on',
  'if the finding is ever re-summarised, the claim above it needs re-checking')

/* The old number must not come back. 60% is the recommendation, not the
   behaviour, so it is the specific wrong answer here. */
ok(!/\b60%\s+of\s+(their|your)\s+(actual\s+)?capacity/i.test(aboutCode),
  'the about page does not quote 60% as what people do',
  '60-70% of 1RM is what the ACSM recommends — the benchmark people fall short of')
/* Markup sits between the number and the word -- the heading is
     `The <span ...>40%</span> Gap` -- so a whitespace-only pattern never
     matched it. Allow tags in between. */
  ok(!/40%[\s\S]{0,60}?Gap/i.test(aboutCode),
  'and the heading does not restate the old gap figure',
  'the measured gap is about half, not 40%')

/* False precision is its own failure mode, named in the brief. The interval
   runs 49-58%, so a two-digit number does not belong on a marketing page. */
ok(!/\b5[0-9]%\s+of\s+(what|their|your)/i.test(aboutCode),
  'and does not print a two-digit percentage either',
  'the credible interval is 49-58%; "about half" is the honest resolution')

/* What it SHOULD say, so the check is not purely negative. */
ok(/about half of what/i.test(aboutCode),
  'the about page states the claim in the form the evidence supports')

/* The caution has to survive. This finding is one bad edit away from telling
   clients their training is worthless, which RES-019's authors explicitly
   contradict. */
ok(/proximity to failure|RES-007/.test(about),
  'the about page records that load alone does not decide the outcome',
  'RES-019 says a 53% load taken near failure still drives hypertrophy')

// ---- testimonials say who confirmed them ---------------------------------
console.log('\nTESTIMONIALS SAY WHO CONFIRMED THEM\n')

/* Added 20 December 2026. The brief forbids invented testimonials, and no check
   can tell a real client from a plausible-sounding name: the site's one quote
   is from a client who predates the app and has no database row, which is the
   EXPECTED state for someone trained in person, not a warning sign. Anthony
   confirmed that one directly.
 *
 * So the rule is provenance rather than verification. A quote attributed to a
 * named person has to carry a note saying who confirmed it and when. That is
 * the only thing standing between this site and a quote somebody made up,
 * and it costs one comment. */
/* A quote attributed to a CUSTOMER, not any quote. The first version of this
   check matched every <blockquote> and flagged the Luke 12:48 scripture on
   /about and in Scripture.tsx, which needs no confirming from anybody. What
   makes a testimonial a testimonial is the attribution: somebody described as
   a client or member.

   The second version matched `client` case-insensitively and still flagged
   both, because every one of these files opens with the Next directive
   'use client'. So: the capitalised word as a READER sees it in an attribution
   line, with the directive stripped first. "AJMFit Client" matches; 'use
   client' does not. */
const CUSTOMER_ATTRIBUTION = /\b(Client|Member|Customer)\b/
const QUOTED = customerFiles.filter((f) => {
  const src = codeOnly(readFileSync(f, 'utf8')).replace(/^\s*'use client'\s*$/gm, '')
  return /<blockquote/i.test(src) && CUSTOMER_ATTRIBUTION.test(src)
})
ok(QUOTED.length > 0, 'there is a testimonial to check',
  'if this is 0 the rule below is vacuous and the sweep should be rewritten')

const unattested: string[] = []
for (const f of QUOTED) {
  const src = readFileSync(f, 'utf8')
  /* Deliberately read from the WHOLE file including comments: the note is a
     comment, and that is the point. */
  const hasProvenance = /confirmed/i.test(src) && /20\d\d/.test(src)
  if (!hasProvenance) unattested.push(f)
}
ok(
  unattested.length === 0,
  'every testimonial records who confirmed it and when',
  `${unattested.join(', ')} — the brief forbids invented testimonials and nothing automated can spot one`,
)

/* Named and pinned, because this specific quote has already been queried once
   and the answer should not have to be found again. */
const testimonial = readFileSync('components/sections/Testimonial.tsx', 'utf8')
ok(/Rashad/.test(testimonial) && /CONFIRMED on 20 December 2026/.test(testimonial),
  'the homepage quote keeps the confirmation it was given',
  'Anthony confirmed Rashad is a real client; an absent database row is normal for someone trained before the app')

// ---- prices are not written out by hand ----------------------------------
console.log('\nPRICES ARE NOT WRITTEN OUT BY HAND\n')

/* verify-memberships already checks the catalog against Stripe. What it cannot
   see is a page that bypasses the catalog and prints a number of its own. */
const LIVE_PRICES = [
  String(TIER_PRICES.blueprint.monthly),
  String(TIER_PRICES.momentum.monthly),
  String(TIER_PRICES.accelerator.monthly),
  String(TIER_PRICES['full-experience'].monthly),
]
const hardCoded: string[] = []
for (const f of customerFiles) {
  const src = codeOnly(readFileSync(f, 'utf8'))
  for (const p of LIVE_PRICES) {
    const esc = p.replace('.', '\\.')
    /* As display text: "$249". */
    if (new RegExp('\\$\\s*' + esc + '(?![0-9])').test(src)) {
      hardCoded.push(`${f} prints $${p} literally`)
    }
    /* And as a bare number assigned to a price field -- `monthlyPrice: 19.97`,
       which carries no dollar sign and so sailed past the check above. Two of
       the four plans in the intake form were written this way while the other
       two already read the catalog: the same half-converted state that let the
       client meal planner miss the coach override. */
    if (new RegExp('(price|cost|amount)\\w*\\s*:\\s*' + esc + '(?![0-9])', 'i').test(src)) {
      hardCoded.push(`${f} assigns ${p} to a price field directly`)
    }
  }
}
ok(
  hardCoded.length === 0,
  'no customer-facing file prints a live price as a literal',
  `${hardCoded.join(' | ')} — it would go stale the next time a price moves`,
)

const pricingSrc = readFileSync('components/sections/Pricing.tsx', 'utf8')
ok(/TIER_PRICES/.test(pricingSrc), 'the pricing section reads the catalog')
/* Matches any expression divided by 4 inside a ceil, not just a bare
   identifier. The first version of this check used \w+ and sailed straight past
   Math.ceil(TIER_PRICES[id].monthly / 4) -- which is the exact code that used
   to be here. */
ok(
  !/Math\.(ceil|round|floor)\([^)]*\/\s*4\s*\)/.test(codeOnly(pricingSrc)),
  'and does not re-derive the weekly price',
  'deriving it gave the right answer by coincidence; move a monthly price and it quotes a figure Stripe does not charge',
)

// ---- weekly billing is not sold as cheaper -------------------------------
console.log('\nWEEKLY BILLING IS NOT SOLD AS CHEAPER\n')

/* The brief states the expected figures, so check against those rather than
   against whatever the code happens to produce. */
const acc = weeklyCostOverAYear('accelerator')
const full = weeklyCostOverAYear('full-experience')
ok(
  acc !== null && Math.abs(acc.perMonthAverage - 273) < 0.5,
  'The Accelerator paid weekly averages about $273 a month',
  acc ? acc.perMonthAverage.toFixed(2) : 'null',
)
ok(
  full !== null && Math.abs(full.perMonthAverage - 758.33) < 0.5,
  'The Full Experience paid weekly averages about $758.33 a month',
  full ? full.perMonthAverage.toFixed(2) : 'null',
)
ok(
  acc !== null && acc.yearlyExtraVsMonthly > 0 && full !== null && full.yearlyExtraVsMonthly > 0,
  'and weekly costs MORE over a year on both, not less',
  `${acc?.yearlyExtraVsMonthly} / ${full?.yearlyExtraVsMonthly}`,
)

const CHEAPER = /easier on the wallet|cheaper|save money|less per month|lower cost/i
const weeklyCheaper = customerFiles.filter((f) => {
  const src = codeOnly(readFileSync(f, 'utf8'))
  return /weekly/i.test(src) && CHEAPER.test(src)
})
ok(weeklyCheaper.length === 0, 'and nothing near the word "weekly" calls it cheaper', weeklyCheaper.join(', '))

// ---- promises about calls match what is actually booked ------------------
console.log('\nPROMISES ABOUT CALLS MATCH WHAT IS ACTUALLY BOOKED\n')

/* Added 20 December 2026. The homepage told every visitor that "Every program
   comes with a free welcome call to build your custom plan from day one", and
   the application confirmation told everybody who applied that theirs would be
   booked within 24 hours. TIER_SCHEDULING gives The Blueprint and The Momentum
   `onboardingSlug: null` -- no call is booked for either -- and every active
   subscription in production is on The Blueprint. So the promise was false for
   100% of actual customers.

   Same duplicated-claim shape as the "Most Popular" badge: one sentence, three
   places, and the sweep below is over all of them rather than the two that
   happened to be wrong. */
const withCall = (Object.keys(TIER_SCHEDULING) as Tier[]).filter(
  (t) => TIER_SCHEDULING[t].onboardingSlug !== null,
)
const withoutCall = (Object.keys(TIER_SCHEDULING) as Tier[]).filter(
  (t) => TIER_SCHEDULING[t].onboardingSlug === null,
)
ok(withCall.length > 0 && withoutCall.length > 0,
  'some plans book a welcome call and some do not',
  `${withCall.join('/')} vs ${withoutCall.join('/')} — if every plan booked one the sweep below would be vacuous`)

/* "Every/all programs include a call" is the specific falsehood. Phrased to
   catch the claim rather than the word: the tier cards legitimately say
   "Welcome call and a weekly call" about plans that have one. */
const EVERY_PLAN_CALL = /\b(every|each|all)\s+(program|plan|tier|membership)s?\b[^.]{0,80}\b(welcome|onboarding|kick[\s-]?off)\s+call/i
const overPromises = customerFiles.filter((f) => EVERY_PLAN_CALL.test(codeOnly(readFileSync(f, 'utf8'))))
ok(overPromises.length === 0,
  'no customer-facing file promises a welcome call on every plan',
  `${overPromises.join(', ')} — ${withoutCall.join(' and ')} book none, and that is where every subscription is`)

/* The confirmation screen has to ASK rather than assert, because the form
   offers plans on both sides of the line. */
const intake = readFileSync('components/forms/IntakeForm.tsx', 'utf8')
ok(/TIER_SCHEDULING/.test(codeOnly(intake)),
  'the application confirmation reads the scheduling data',
  'it promised a welcome call to everyone who applied, including the two plans that book none')
ok(/onboardingSlug/.test(codeOnly(intake)),
  'and branches on whether that plan books one')

/* The form offers plans with no call, which is what makes the branch
   necessary. If that ever stops being true the branch is dead and this check
   should be revisited rather than quietly passing. */
const offersCallless = withoutCall.some((t) => new RegExp(`value:\\s*'${t}'`).test(intake))
ok(offersCallless, 'and the form really does offer a plan that books no call',
  'otherwise the branch above is unreachable and proves nothing')

// ---- the coach's pricing brief admits its age ----------------------------
console.log("\nTHE COACH'S PRICING BRIEF ADMITS ITS AGE\n")

/* It analyses $297 / $497 / $697. Two of those are no longer charged, and its
   verdict is "your pricing is correct". Left as prepared on purpose -- swapping
   today's numbers in would make its conclusions false in a new way -- so the
   banner carries the whole burden of saying so. */
const brief = readFileSync('app/luffy/brief/page.tsx', 'utf8')
ok(/Prepared April 2026/.test(brief), 'it still states when it was prepared')
ok(/no longer what AJM Fit charges/i.test(brief), 'and says outright that its prices are out of date')
/* IMPORTS it, rather than merely containing the words. Checking for the string
   alone passed when the banner declared its own local `const TIER_PRICES`,
   which is precisely the staleness this is meant to prevent. */
ok(
  /import\s*\{[^}]*TIER_PRICES[^}]*\}\s*from\s*'@\/lib\/stripe\/catalog'/.test(codeOnly(brief)),
  'and shows current prices from the catalog rather than retyping them',
  'a banner with hand-typed prices would go stale exactly like the report it is correcting',
)

/* Pinned to the rows that hold the analysed figures, not to the digits
   appearing somewhere in a 600-line file. Testing for /297/ anywhere passed
   when the pricing matrix was quietly rewritten to today's numbers, because
   297 still appeared in the prose further down. */
ok(
  /blueprint:\s*297\b/.test(brief) && /accelerator:\s*497\b/.test(brief),
  'while keeping the old figures it actually analysed',
  'silently updating them would make the analysis say things it never found',
)
ok(
  /\{\s*name:\s*'The Blueprint',\s*price:\s*297\b/.test(brief),
  'including in the tier cards it compares against competitors',
)

console.log(
  failed === 0
    ? '\nAll marketing claim checks passed.\n'
    : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED\n`,
)
process.exit(failed === 0 ? 0 : 1)
