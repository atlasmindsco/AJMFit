/**
 * What a home program actually needs, and what to do when a client lacks it.
 *
 * The library records ONE equipment value per exercise. It says `dumbbell`
 * for Dumbbell Bench Press and `body only` for Pullups, so the bench and the
 * bar — the two things a home client is most likely not to own — are invisible
 * to every filter, every health check and every substitution path in the app.
 *
 * Measured against the live library: all 34 home programs need a bench or an
 * elevated surface, and 31 of 34 need a pull-up bar. Not one of them is
 * doable with dumbbells and a floor. A client with only dumbbells loses an
 * average of 25% of every home program, worst case 33% — four of twelve
 * exercises in the 2-day Full Body.
 *
 * This is the fourth feature to break on a field that does not contain what
 * the code assumed, after the onboarding form, the progression training age
 * and the bodyweight guard. The fix is the same one that worked for movement
 * patterns: an explicit table for everything the 68 programs prescribe, and
 * no heuristic standing in for it.
 *
 * TWO KINDS OF MISSING EQUIPMENT, and they are handled differently.
 *
 * A pull-up bar is REQUIRED and said so up front. Chin-Up and Pullups have no
 * honest substitute here: the only four exercises tagged `lats` that a
 * dumbbells-only client can do are all stretches, and the library holds no
 * band exercises for the back at all. Rather than quietly hand someone a row
 * and call it a vertical pull, home programs state the bar as a requirement
 * before anybody signs up. A doorway bar is about $25. Anthony's call.
 *
 * A bench is ASKED, because a sturdy chair, a sofa arm or a step does the job
 * and most people have one of those. When a client says they have nothing,
 * six exercises get named substitutes.
 */

/** Things a home program can need that the library's one field cannot record. */
export type Kit = 'bench' | 'pullup_bar'

/** What a home client is told they need before they start. */
export const REQUIRED_AT_HOME: Kit[] = ['pullup_bar']

/** What a home client is asked about, because a substitute exists. */
export const ASKED_AT_HOME: Kit[] = ['bench']

export const KIT_LABELS: Record<Kit, string> = {
  bench: 'A bench, sturdy chair or step',
  pullup_bar: 'A doorway pull-up bar',
}

/**
 * Every prescribed exercise that needs something beyond dumbbells and a floor.
 *
 * Explicit, and only eight rows long, because that is the whole problem across
 * all 34 home programs. Written out rather than matched on names: a regex over
 * exercise names is how I measured this in the first place and it is a floor,
 * not an answer — `Inverted Row` is tagged `body only`, needs a bar or a table
 * edge, and no name pattern catches it.
 */
export const NEEDS: Record<string, Kit> = {
  'Chin-Up': 'pullup_bar',
  Pullups: 'pullup_bar',
  'Inverted Row': 'pullup_bar',
  'Dumbbell Bench Press': 'bench',
  'Incline Dumbbell Press': 'bench',
  'Dumbbell Incline Row': 'bench',
  'Decline Push-Up': 'bench',
  'Decline Dumbbell Triceps Extension': 'bench',
  'Bent Over Dumbbell Rear Delt Raise With Head On Bench': 'bench',
}

/**
 * What to do instead, for the bench exercises only.
 *
 * Every name on the right is a real library exercise, checked against
 * public/exercises/exercises.json. Each keeps the movement rather than the
 * muscle where it can: a bench press becomes a floor press, an incline row
 * becomes a one-arm row, a decline extension becomes a lying one.
 *
 * Incline Dumbbell Press is the honest compromise. Nothing on a floor presses
 * at an incline, so it becomes a standing shoulder press — the same push, a
 * different angle. Better than dropping the slot, and the client is told what
 * was changed and why rather than finding a different exercise there.
 */
export const INSTEAD: Record<string, string> = {
  'Dumbbell Bench Press': 'Dumbbell Floor Press',
  'Incline Dumbbell Press': 'Dumbbell Shoulder Press',
  'Dumbbell Incline Row': 'One-Arm Dumbbell Row',
  'Decline Push-Up': 'Pushups',
  'Decline Dumbbell Triceps Extension': 'Lying Dumbbell Tricep Extension',
  'Bent Over Dumbbell Rear Delt Raise With Head On Bench': 'Dumbbell Lying Rear Lateral Raise',
}

/** What this exercise needs beyond dumbbells and a floor, or null. */
export function needs(exerciseName: string): Kit | null {
  return NEEDS[exerciseName] ?? null
}

export interface Swap {
  /** The exercise to show instead. */
  name: string
  /** Why, in the words a client reads. */
  because: string
}

/**
 * The exercise a client should see, given what they own.
 *
 * `has` is the kit they told us about. **An unanswered question means they
 * have it.** That default is deliberate and it is the single most dangerous
 * line in this file: read the other way, every existing client would wake up
 * to a substituted program they never asked for, on 34 programs at once.
 *
 * Returns null when nothing should change, which is the common case.
 */
export function swapFor(exerciseName: string, has: Partial<Record<Kit, boolean>>): Swap | null {
  const kit = needs(exerciseName)
  if (!kit) return null
  // Absent means yes. Only an explicit false substitutes anything.
  if (has[kit] !== false) return null

  const instead = INSTEAD[exerciseName]
  if (!instead) return null
  return { name: instead, because: `you said no ${kit === 'bench' ? 'bench' : 'pull-up bar'}` }
}

/* ────────────────────────────────────────────────────────────────────────────
   THE OTHER DIRECTION: a program that needs a gym, given to somebody at home.

   Everything above is about the two things the library's `equipment` field
   CANNOT record. This part is about trusting the field where it does say
   something, because three places in the app were guessing at it instead.
   ──────────────────────────────────────────────────────────────────────────── */

/**
 * Equipment values a client cannot reasonably own.
 *
 * Measured off what the 68 seeded programs actually prescribe, which is a far
 * smaller surface than the library's twelve values suggests. Home programs
 * draw on four: `dumbbell` (26 exercises), `body only` (16), `other` (3) and
 * `medicine ball` (1). Gym programs add `barbell` (15), `machine` (11),
 * `cable` (7) and `e-z curl bar` (1).
 *
 * So these four, and the line is drawn at what a person can keep in a room:
 *
 *   - `kettlebells`, `medicine ball`, `exercise ball`, `bands`, `foam roll`
 *     are all things people own. A medicine ball is about $20. Calling them
 *     gym-only would flag two home programs that are correct.
 *   - `other` is not a gym category. Across the 68 it covers Rope Jumping,
 *     Side Hop-Sprint, Single-Cone Sprint Drill, Front Box Jump and Dips —
 *     a rope, two cones, a step and a pair of chairs.
 *   - `body only` and `dumbbell` need no argument.
 *
 * Grouped the same way lib/builder-rules.ts EQUIPMENT_FILTERS already groups
 * them, which is the existing precedent for barbell-with-e-z-curl-bar and
 * machine-with-cable.
 */
export const GYM_ONLY_EQUIPMENT: readonly string[] = ['barbell', 'e-z curl bar', 'machine', 'cable']

/**
 * Whether this exercise needs a gym, read off the field rather than the name.
 *
 * `lib/program-match.ts` used to decide this by testing the exercise NAME
 * against ten substrings. It is the fourth place tonight where code guessed at
 * a field instead of reading it, and it was wrong in the direction that
 * matters: `Chest Push (multiple response)` is tagged `medicine ball`, carries
 * no gym word in its name, and sits in two home programs. Reading the field
 * gets it right in both directions at once — it also stops the name heuristic
 * from flagging a `Dumbbell Bench Press` on a bench, which no substring list
 * can distinguish from a barbell one without a table.
 *
 * Returns false for an exercise the library does not hold. An unknown name is
 * already a finding of its own in lib/program-health.ts, and saying it twice
 * in different words helps nobody.
 */
export function needsGym(exerciseName: string, lookup: (n: string) => { equipment: string } | null): boolean {
  const lib = lookup(exerciseName)
  if (!lib) return false
  return GYM_ONLY_EQUIPMENT.includes(lib.equipment)
}
