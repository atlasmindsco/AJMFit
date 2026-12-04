/**
 * Corrections to the exercise library's compound-versus-isolation labels.
 *
 * WHY THIS IS A SEPARATE FILE AND NOT AN EDIT. public/exercises/exercises.json
 * is vendored: its image URLs pin it to yuhonas/free-exercise-db at commit
 * f00c92c. Editing rows would fork third-party data silently and cost the
 * ability to re-pull upstream. So the data stays untouched and the corrections
 * live here, each with its reason, and each auditable.
 *
 * WHY IT IS RESOLVED AT USE AND NOT AT LOAD. There is no single place the
 * library is loaded -- two page components fetch it independently and
 * normaliseLibraryImages has no callers -- so a load-time patch would be
 * applied in some paths and not others. Every consumer that cares calls
 * resolveMechanic instead.
 *
 * THE DEFINITION USED, applied consistently and stated so it can be argued
 * with: an exercise is COMPOUND when more than one joint moves under load, and
 * ISOLATION when one does. That is definitional rather than a matter of
 * opinion, which is the only reason this file is defensible at all. It is NOT
 * a judgement about which exercises are valuable, hard or worth programming.
 *
 * WHAT IT COST TO GET HERE. tools/verify-exercise-db.ts flags 27 of 675 lifts
 * whose label disagrees with the movement in their name. A first pass tried to
 * resolve them by name pattern alone and was wrong in both directions: Glute
 * Ham Raise is correctly compound because the knee and the hip both move, and
 * Lying Triceps Press is correctly isolation because the elbow is the only
 * joint. So all 27 were read one at a time. Nine turned out to be labelled
 * correctly already and are listed below as confirmed rather than silently
 * dropped, because "we checked and upstream was right" is worth as much as a
 * correction and is the thing a future reader cannot reconstruct.
 *
 * NOT SIGNED OFF BY A COACH. These are classifications by the definition
 * above. They change rest defaults, starting prescriptions and which filter an
 * exercise appears under. They do not change any seeded program.
 */

export type Mechanic = 'compound' | 'isolation'

export interface MechanicCorrection {
  /** Exact name as it appears in exercises.json. */
  name: string
  /** What the library says. */
  was: Mechanic
  /** What it should be. */
  is: Mechanic
  /** The joints that move under load. This is the whole argument. */
  joints: string
}

/**
 * Eighteen corrections. Every one is a single-joint movement labelled compound,
 * or a multi-joint movement labelled isolation.
 */
export const CORRECTIONS: MechanicCorrection[] = [
  // --- Flyes. The shoulder is the only joint; the elbow is held. ---
  { name: 'Back Flyes - With Bands', was: 'compound', is: 'isolation', joints: 'shoulder only' },
  { name: 'Decline Dumbbell Flyes', was: 'compound', is: 'isolation', joints: 'shoulder only' },
  { name: 'Incline Dumbbell Flyes', was: 'compound', is: 'isolation', joints: 'shoulder only' },
  { name: 'Incline Dumbbell Flyes - With A Twist', was: 'compound', is: 'isolation', joints: 'shoulder only; the twist is rotation, not a second joint under load' },

  // --- Curls. The elbow is the only joint. ---
  { name: 'Drag Curl', was: 'compound', is: 'isolation', joints: 'elbow only; the shoulder travels but is not loaded through range' },
  { name: 'High Cable Curls', was: 'compound', is: 'isolation', joints: 'elbow only' },

  // --- Raises. Shoulder or scapula only. ---
  { name: 'Barbell Incline Shoulder Raise', was: 'compound', is: 'isolation', joints: 'scapular elevation only' },
  { name: 'Dumbbell Raise', was: 'compound', is: 'isolation', joints: 'shoulder only' },
  { name: 'Front Raise And Pullover', was: 'compound', is: 'isolation', joints: 'shoulder only throughout both halves' },

  // --- Pullovers. Shoulder extension; the elbow is fixed at its angle. ---
  { name: 'Bent-Arm Barbell Pullover', was: 'compound', is: 'isolation', joints: 'shoulder only; the elbow holds its bend' },
  { name: 'Bent-Arm Dumbbell Pullover', was: 'compound', is: 'isolation', joints: 'shoulder only; the elbow holds its bend' },
  { name: 'Straight-Arm Dumbbell Pullover', was: 'compound', is: 'isolation', joints: 'shoulder only' },
  { name: 'Wide-Grip Decline Barbell Pullover', was: 'compound', is: 'isolation', joints: 'shoulder only' },

  // --- Hip-only movements. The knee holds its angle. ---
  { name: 'Bent-Knee Hip Raise', was: 'compound', is: 'isolation', joints: 'hip only; the knee stays bent' },
  { name: 'Glute Kickback', was: 'compound', is: 'isolation', joints: 'hip only' },
  { name: 'Hip Extension with Bands', was: 'compound', is: 'isolation', joints: 'hip only' },

  // --- Rows labelled isolation. A row is elbow AND shoulder. ---
  { name: 'Alternating Kettlebell Row', was: 'isolation', is: 'compound', joints: 'elbow and shoulder' },
  { name: 'Lying Cambered Barbell Row', was: 'isolation', is: 'compound', joints: 'elbow and shoulder' },
]

/**
 * Checked, and the library was right. Listed so nobody re-opens them.
 *
 * Each of these trips a name-based heuristic and should not. Keeping the
 * record is the point: without it the next person runs the same audit, sees
 * the same 27, and has no way to tell which nine were already settled.
 */
export const CONFIRMED_CORRECT: Array<{ name: string; mechanic: Mechanic; why: string }> = [
  { name: 'Glute Ham Raise', mechanic: 'compound', why: 'knee flexion and hip extension both load; "raise" misleads' },
  { name: 'Natural Glute Ham Raise', mechanic: 'compound', why: 'same, unloaded version' },
  { name: 'Body Tricep Press', mechanic: 'isolation', why: 'elbow only; "press" misleads' },
  { name: 'Lying Triceps Press', mechanic: 'isolation', why: 'elbow only' },
  { name: 'Lying Close-Grip Barbell Triceps Press To Chin', mechanic: 'isolation', why: 'elbow only' },
  { name: 'Seated Triceps Press', mechanic: 'isolation', why: 'elbow only' },
  { name: 'Tate Press', mechanic: 'isolation', why: 'elbow only' },
  { name: 'Pallof Press', mechanic: 'isolation', why: 'anti-rotation hold; the arms position the load, the trunk resists it' },
  { name: 'Scapular Pull-Up', mechanic: 'isolation', why: 'scapular depression only; the elbow stays straight' },
]

const BY_NAME: Record<string, Mechanic> = {}
for (const c of CORRECTIONS) BY_NAME[c.name.toLowerCase()] = c.is

/**
 * The mechanic to act on, for an exercise from the library.
 *
 * Returns the correction where there is one, otherwise whatever the library
 * said, including null for the rows it never classified.
 */
export function resolveMechanic(
  name: string | null | undefined,
  libraryMechanic: string | null | undefined
): string | null {
  if (name) {
    const corrected = BY_NAME[String(name).trim().toLowerCase()]
    if (corrected) return corrected
  }
  return libraryMechanic ?? null
}

/** Convenience for a library row. */
export function mechanicOf(e: { name?: string | null; mechanic?: string | null }): string | null {
  return resolveMechanic(e.name, e.mechanic)
}
