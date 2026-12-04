/**
 * The bridge between the two goal vocabularies, and an honest account of
 * where it leaks.
 *
 * AJM Fit names a client's goal twice, in words that do not overlap:
 *
 *   training   muscle | strength | lean_out                  (ProgressionGoal,
 *                                                             BlueprintGoal)
 *   nutrition  lose_fat | build_muscle | body_recomposition
 *              | maintain                                     (FitnessGoal)
 *
 * The audit found no translation between them anywhere in the codebase. That
 * is why anything wanting to use a client's goal on the training side went
 * without: the only place a goal is actually RECORDED is users.nutrition_goal,
 * and nothing could read it into a training decision.
 *
 * WHY NOT onboarding_forms.answers.goal, which is typed as the training
 * vocabulary and would need no mapping: it is empty. One row exists, created
 * in July, with no keys in its answers object at all. Checked against
 * production on 3 December 2026 rather than assumed -- lib/onboarding.ts
 * already carries the same warning about `experience`, and that field being
 * empty is why every client in the app was getting beginner load increments.
 *
 * THE MAPPING IS LOSSY IN BOTH DIRECTIONS and pretending otherwise is the
 * only way this file could do harm:
 *
 *   - `strength` has no nutrition equivalent. Nothing a client picks in the
 *     nutrition flow can mean "I am training for strength", so a strength
 *     client reached through nutrition data looks like something else.
 *   - `maintain` has no training equivalent. Maintaining bodyweight says
 *     nothing about how somebody wants to train, so it maps to null rather
 *     than being forced into one of the three. Null means "we do not know",
 *     and callers should fall back to a safe default rather than guess.
 *
 * Mapping to null is a feature. The temptation is to pick the nearest option
 * so every client gets a goal-specific answer, and that manufactures
 * confidence the data does not support.
 */

import type { FitnessGoal } from '@/lib/nutrition-goals'
import type { ProgressionGoal } from '@/lib/progression'

/**
 * A nutrition goal read as a training goal, or null when it does not carry
 * one.
 *
 *   lose_fat            -> lean_out    fat loss under both names
 *   build_muscle        -> muscle      hypertrophy under both names
 *   body_recomposition  -> muscle      eating near maintenance while building;
 *                                      the training emphasis is hypertrophy
 *   maintain            -> null        no training intent expressed
 */
export function trainingGoalFromNutrition(goal: FitnessGoal | null | undefined): ProgressionGoal | null {
  switch (goal) {
    case 'lose_fat':
      return 'lean_out'
    case 'build_muscle':
      return 'muscle'
    case 'body_recomposition':
      return 'muscle'
    case 'maintain':
      return null
    default:
      return null
  }
}

/**
 * The other direction, for completeness and for the adjustment engine.
 *
 * `strength` maps to body_recomposition rather than to a surplus: a strength
 * client is not necessarily gaining, and guessing build_muscle would put them
 * in a surplus they did not ask for. Recomposition is the neutral option and
 * the one that does least when wrong.
 */
export function nutritionGoalFromTraining(goal: ProgressionGoal | null | undefined): FitnessGoal | null {
  switch (goal) {
    case 'lean_out':
      return 'lose_fat'
    case 'muscle':
      return 'build_muscle'
    case 'strength':
      return 'body_recomposition'
    default:
      return null
  }
}

/** Is this string one of the training goals? For values arriving from the database. */
export function isTrainingGoal(v: unknown): v is ProgressionGoal {
  return v === 'muscle' || v === 'strength' || v === 'lean_out'
}

/** Is this string one of the nutrition goals? */
export function isNutritionGoal(v: unknown): v is FitnessGoal {
  return v === 'lose_fat' || v === 'build_muscle' || v === 'body_recomposition' || v === 'maintain'
}
