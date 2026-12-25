/**
 * Plus and minus for the weight and rep boxes.
 *
 * The boxes were type-only. Typing a number is the wrong interaction for the
 * most common edit in the product: yesterday's weight plus five. It means
 * opening a keypad, with a wet thumb, between heavy sets, to change one digit.
 *
 * Weight steps on a five-pound grid because that is how plates and dumbbells
 * come. Stepping from a number that is NOT on the grid moves to the next grid
 * point rather than adding five to it: 112 + goes to 115, not 117. Without
 * that rule the grid drifts the moment anyone types an odd number, and 112
 * becomes 117 becomes 122.
 *
 * A typed decimal (47.5 on microplates) is snapped by a tap, deliberately. The
 * box still accepts any number; the buttons are for the common case.
 */

export const WEIGHT_STEP_LB = 5
export const REP_STEP = 1

/** What stands in the box, as a number. Anything unreadable counts as zero. */
function current(value: string): number {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * Weight, on the five-pound grid.
 *
 * Up lands on the next grid point above, down on the next one below, so a tap
 * is always a real change and the grid is never lost.
 */
export function stepWeight(value: string, direction: 1 | -1): string {
  const cur = current(value)
  const next =
    direction === 1
      ? Math.floor(cur / WEIGHT_STEP_LB) * WEIGHT_STEP_LB + WEIGHT_STEP_LB
      : Math.ceil(cur / WEIGHT_STEP_LB) * WEIGHT_STEP_LB - WEIGHT_STEP_LB
  return String(Math.max(0, next))
}

/** Reps, one at a time, never below zero. */
export function stepReps(value: string, direction: 1 | -1): string {
  const cur = Math.round(current(value))
  return String(Math.max(0, cur + REP_STEP * direction))
}
