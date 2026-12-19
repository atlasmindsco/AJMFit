/**
 * Which clients can have a plan built, and what is standing in the way.
 *
 * WHY THIS EXISTS. The per-client refusal has been right since it shipped and
 * is useless as a worklist: a coach finds out a client is blocked by picking
 * that client, so finding the fourteen blocked ones means fourteen clicks and
 * remembering which. The same two facts, gathered once, turn into a list of
 * who to ask on the next call.
 *
 * IT REPORTS BOTH PROBLEMS, NOT THE FIRST. blockersFor returns one refusal,
 * because a screen showing one client needs one sentence and placeholder
 * targets are the more fundamental of the two. A worklist needs the whole
 * truth: a client with both problems whose targets get fixed is still blocked,
 * and a coach who was only told about the targets will think they are done.
 *
 * IT DERIVES NOTHING ITSELF. Both questions are answered by the predicates the
 * refusal already uses -- onPlaceholderTargets and allergiesNeverAsked -- so
 * this cannot drift from what actually blocks a build. A second definition of
 * "ready" that agreed today and diverged in March is worse than no list.
 *
 * WHAT IT DELIBERATELY DOES NOT CARRY. No names, no emails, no allergens, no
 * targets -- only an id and two booleans. The page already has names from the
 * client list it loads anyway, so it joins them locally. This repository was
 * public with client names and real email addresses readable in it until last
 * week, and the habit worth keeping is that a new endpoint carries the least
 * it can rather than the most that is convenient.
 */
import {
  allergiesNeverAsked,
  onPlaceholderTargets,
} from '@/lib/meal-plan'
import type { FoodPreferences } from '@/lib/food-preferences'
import type { MacroTargets } from '@/lib/nutrition'

export interface Readiness {
  /** Still on all four factory defaults at once. */
  needsTargets: boolean
  /** Nobody has ever recorded an answer, by the client or by the coach. */
  needsAllergies: boolean
  /** Neither, so a build would go ahead. */
  ready: boolean
}

export function readinessOf(targets: MacroTargets, prefs: FoodPreferences): Readiness {
  const needsTargets = onPlaceholderTargets(targets)
  const needsAllergies = allergiesNeverAsked(prefs)
  return { needsTargets, needsAllergies, ready: !needsTargets && !needsAllergies }
}

/** One client's verdict as it travels: an id and the two answers. */
export interface ReadinessRow extends Readiness {
  id: string
}

export interface ReadinessCounts {
  total: number
  ready: number
  /** Blocked by the allergy question alone -- one answer away from a plan. */
  onlyAllergies: number
  /** Blocked by targets alone. */
  onlyTargets: number
  /** Both, so answering one changes nothing on its own. */
  both: number
}

/**
 * Counts for the heading.
 *
 * onlyAllergies is the number worth acting on first, and it is the only one of
 * these that is genuinely one conversation away from a working plan.
 */
export function countReadiness(rows: readonly ReadinessRow[]): ReadinessCounts {
  let ready = 0
  let onlyAllergies = 0
  let onlyTargets = 0
  let both = 0
  for (const r of rows) {
    if (r.ready) ready++
    else if (r.needsTargets && r.needsAllergies) both++
    else if (r.needsAllergies) onlyAllergies++
    else onlyTargets++
  }
  return { total: rows.length, ready, onlyAllergies, onlyTargets, both }
}

/**
 * What a coach can do about this client, in the order it has to be done.
 *
 * Both, where both apply: a client is not unblocked until each is answered, and
 * a list that mentions only the first would have him ask on a call, save, and
 * find the client still refusing.
 */
export function whatToAsk(r: Readiness): string[] {
  const steps: string[] = []
  if (r.needsTargets) steps.push('Work out their calorie and protein numbers')
  if (r.needsAllergies) steps.push('Ask what they cannot eat')
  return steps
}

/**
 * May this caller read every client's readiness at once?
 *
 * WHY THIS IS A FUNCTION AND NOT A LINE IN THE ROUTE. It was a line in the
 * route, matching the pattern every other admin route uses, and a regression
 * that changed `!user || role !== 'trainer'` to `!user && role !== 'trainer'`
 * passed the whole suite. That one character opens the endpoint to any
 * signed-in client: a logged-in non-trainer satisfies `!user === false`, so the
 * guard stops rejecting them and the service-key read runs. The check that
 * missed it was looking for the text `role !== 'trainer'`, which was still
 * right there in the file.
 *
 * A string match cannot tell a working guard from a broken one. A function can
 * be called with all four cases, so it is one.
 *
 * The other admin routes still use the inline form. They are not touched here,
 * and the same substitution would be just as silent in any of them.
 */
export function mayReadAllClients(
  user: { id?: string } | null | undefined,
  role: string | undefined,
): boolean {
  if (!user) return false
  return role === 'trainer'
}
