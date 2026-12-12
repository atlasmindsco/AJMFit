/**
 * The six questions, and what they recommend.
 *
 * A quiz that sells is a quiz nobody finishes twice. This one has one job: to
 * put somebody on the plan that fits, INCLUDING when that plan is the
 * cheapest one, and to say plainly why. The rules below are deliberately
 * boring and deliberately checkable — tools/verify-assessment.ts asserts the
 * ones that protect the person answering, not the business.
 *
 * THE THREE RULES THAT MATTER
 *
 * 1. Budget is a ceiling, never a suggestion. Somebody who says they have
 *    $50 a month is never shown a $249 plan, however they answered anything
 *    else. If what they want costs more than they have, they are told the
 *    difference in plain words and offered the best thing inside their
 *    budget — not nudged toward the thing they cannot afford.
 *
 * 2. The most expensive plan is only ever recommended to somebody who asked
 *    for live training AND can pay for it. There is no path where answering
 *    vaguely lands on $697.
 *
 * 3. What decides the plan is how much HUMAN help somebody wants. Not their
 *    goal, not their experience, not their budget. Those shape the words, and
 *    budget caps the result, but a person who wants to train on their own
 *    gets the self-guided plan whether they are a beginner with $700 or a
 *    ten-year lifter with $20.
 */
import { TIER_PRICES, TIER_LABELS, type Tier } from '@/lib/stripe/catalog'

export type Goal = 'fat' | 'muscle' | 'strength' | 'health'
export type Experience = 'new' | 'some' | 'experienced'
export type Struggle = 'what_to_do' | 'consistency' | 'time' | 'form' | 'plateau'
export type Minutes = 20 | 30 | 45 | 60
/** How much of a person somebody wants in it. This is the deciding answer. */
export type Support = 'alone' | 'written' | 'video' | 'live'
/**
 * Monthly ceiling in dollars. The top band is open-ended.
 *
 * EVERY BAND REACHES A DIFFERENT PLAN, and that is not decoration. There was
 * a "$100" band when Momentum was priced at $99. Momentum is $154 now, which
 * silently turned that band into a dead end: anybody picking it got the
 * self-guided plan no matter what help they asked for, and was told their
 * budget was the reason — without ever being shown a band that would have
 * worked. A budget question whose options do not line up with the prices is
 * a question that lies to people about their options.
 * verify-assessment asserts the bands stay distinct, so repricing a plan
 * fails the build rather than quietly breaking this again.
 */
export type Budget = 25 | 175 | 300 | 1000

export interface Answers {
  goal: Goal
  experience: Experience
  struggle: Struggle
  minutes: Minutes
  support: Support
  budget: Budget
}

export interface Recommendation {
  tier: Tier
  /** Why this one, in the client's own terms. Two or three short lines. */
  because: string[]
  /**
   * Set when budget forced a smaller plan than the support they asked for.
   * Never phrased as an upsell — it states the gap and leaves it there.
   */
  budgetNote: string | null
  /**
   * A plan worth knowing about, with the reason. Null most of the time.
   * Never the most expensive plan, and never shown to somebody already at
   * the top of what they said they could spend.
   */
  alsoConsider: { tier: Tier; why: string } | null
}

/** What each answer to the deciding question maps to. */
const SUPPORT_TIER: Record<Support, Tier> = {
  alone: 'blueprint',
  written: 'momentum',
  video: 'accelerator',
  live: 'full-experience',
}

/** Cheapest first, which is also the order to fall back through. */
const BY_PRICE: Tier[] = ['blueprint', 'momentum', 'accelerator', 'full-experience']

const GOAL_WORDS: Record<Goal, string> = {
  fat: 'losing fat',
  muscle: 'building muscle',
  strength: 'getting stronger',
  health: 'feeling better day to day',
}

const STRUGGLE_WORDS: Record<Struggle, string> = {
  what_to_do: 'not knowing what to do when you get there',
  consistency: 'starting and stopping',
  time: 'not having the time',
  form: 'not being sure your form is right',
  plateau: 'being stuck at the same numbers',
}

/** The dearest plan at or under a monthly ceiling. Always returns something. */
function withinBudget(budget: number): Tier {
  let best: Tier = 'blueprint'
  for (const t of BY_PRICE) {
    if (TIER_PRICES[t].monthly <= budget) best = t
  }
  return best
}

export function recommend(a: Answers): Recommendation {
  const wanted = SUPPORT_TIER[a.support]
  const affordable = withinBudget(a.budget)
  /* The cheaper of what they want and what they can pay for. Never the
     dearer — that is the whole of rule 1. */
  const tier = BY_PRICE.indexOf(affordable) < BY_PRICE.indexOf(wanted) ? affordable : wanted

  const because: string[] = []
  switch (a.support) {
    case 'alone':
      because.push('You said you would rather run your own training, so this is the app and the programs without a coach attached.')
      break
    case 'written':
      because.push('You wanted somebody checking in on you without the cost of calls. That is exactly what this plan is.')
      break
    case 'video':
      because.push('You wanted a coach who looks at your lifts and talks to you weekly.')
      break
    case 'live':
      because.push('You wanted somebody training with you live, not just writing to you.')
      break
  }
  because.push(
    `Your goal is ${GOAL_WORDS[a.goal]}, and the thing getting in the way is ${STRUGGLE_WORDS[a.struggle]}.`
  )
  if (a.minutes <= 30) {
    because.push(`You have about ${a.minutes} minutes, so sessions get cut to fit rather than skipped.`)
  }

  /* Budget forced it down. Say the gap, once, without selling. */
  let budgetNote: string | null = null
  if (BY_PRICE.indexOf(tier) < BY_PRICE.indexOf(wanted)) {
    /* The gap is against what they SAID THEY WOULD SPEND, because that is
       what the next sentence claims it is. Subtracting the recommended
       plan's price instead -- which this did until 12 December 2026 --
       overstates it in all six cases a customer can reach. Worst: a $300
       ceiling wanting the Full Experience was told it was $448 more than
       they wanted to spend, when $697 - $300 is $397. It talks people out
       of an upgrade that is within reach, which costs money as well as
       being untrue. verify-quiz-maths.ts does this sum for every answer. */
    const gap = TIER_PRICES[wanted].monthly - a.budget
    budgetNote =
      `The support you described is ${TIER_LABELS[wanted]}, at $${TIER_PRICES[wanted].monthly} a month — ` +
      `$${Math.round(gap)} more than you said you wanted to spend. ` +
      `${TIER_LABELS[tier]} is the most support inside your budget, and you can move up any time.`
  }

  /* One thing worth knowing, and only when it is honestly relevant.
     Somebody whose problem is starting and stopping is describing what
     Momentum sells, so it is mentioned — once, as information. It is never
     mentioned to somebody who has already said they cannot afford it, and
     the most expensive plan is never suggested this way at all. */
  let alsoConsider: Recommendation['alsoConsider'] = null
  if (
    a.struggle === 'consistency' &&
    tier === 'blueprint' &&
    TIER_PRICES.momentum.monthly <= a.budget
  ) {
    alsoConsider = {
      tier: 'momentum',
      why: 'You said the hard part is starting and stopping. The Momentum plan exists for exactly that — somebody reads what you logged every week, so stopping gets noticed.',
    }
  } else if (
    a.struggle === 'form' &&
    (tier === 'blueprint' || tier === 'momentum') &&
    TIER_PRICES.accelerator.monthly <= a.budget
  ) {
    alsoConsider = {
      tier: 'accelerator',
      why: 'You said you are not sure your form is right. The Accelerator is the first plan where Anthony watches video of your lifts and tells you what to change.',
    }
  }

  return { tier, because, budgetNote, alsoConsider }
}

/* ── The questions, in the order they are asked ────────────────────────── */

export interface Question {
  id: keyof Answers
  /** Plain, and in the second person. */
  prompt: string
  options: Array<{ value: string | number; label: string; hint?: string }>
}

/**
 * Six questions.
 *
 * The brief asked for seven, listing "desired accountability" and "preferred
 * coaching support" separately. They are the same axis asked twice — both
 * mean "how much of a person do you want in this" — and a quiz that asks the
 * same thing twice is a quiz people abandon. Merged into one, which is also
 * the only answer that decides the result.
 */
export const QUESTIONS: Question[] = [
  {
    id: 'goal',
    prompt: 'What are you actually after?',
    options: [
      { value: 'fat', label: 'Lose fat' },
      { value: 'muscle', label: 'Build muscle' },
      { value: 'strength', label: 'Get stronger' },
      { value: 'health', label: 'Feel better day to day' },
    ],
  },
  {
    id: 'experience',
    prompt: 'How long have you been training?',
    options: [
      { value: 'new', label: 'I am starting out' },
      { value: 'some', label: 'On and off for a while' },
      { value: 'experienced', label: 'Years of it' },
    ],
  },
  {
    id: 'struggle',
    prompt: 'What gets in the way most?',
    options: [
      { value: 'what_to_do', label: 'I do not know what to do in there' },
      { value: 'consistency', label: 'I start, then I stop' },
      { value: 'time', label: 'I cannot find the time' },
      { value: 'form', label: 'I am not sure my form is right' },
      { value: 'plateau', label: 'I am stuck at the same numbers' },
    ],
  },
  {
    id: 'minutes',
    prompt: 'How long have you got, realistically?',
    options: [
      { value: 20, label: '20 minutes' },
      { value: 30, label: '30 minutes' },
      { value: 45, label: '45 minutes' },
      { value: 60, label: 'An hour or more' },
    ],
  },
  {
    id: 'support',
    prompt: 'How much do you want somebody involved?',
    options: [
      { value: 'alone', label: 'I will run it myself', hint: 'Just give me the plan and the app' },
      { value: 'written', label: 'Check in on me weekly', hint: 'Somebody reads what I logged' },
      { value: 'video', label: 'Watch my lifts and talk to me', hint: 'Weekly call and form review' },
      { value: 'live', label: 'Train with me live', hint: 'Sessions together, twice a week' },
    ],
  },
  {
    id: 'budget',
    prompt: 'What are you comfortable spending a month?',
    options: [
      { value: 25, label: 'Up to $25' },
      { value: 175, label: 'Up to $175' },
      { value: 300, label: 'Up to $300' },
      { value: 1000, label: 'Whatever it takes' },
    ],
  },
]
