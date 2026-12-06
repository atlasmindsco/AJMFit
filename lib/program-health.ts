/**
 * What is worth telling a client about the program they just built.
 *
 * This NEVER blocks a save. canSave owns the two things the rest of the app
 * genuinely cannot represent; everything here is advice, and a client who
 * wants an arms-only week is allowed to have one. The job is to make sure
 * nobody ends up with a week that quietly does nothing for their back because
 * they did not notice, not to referee their choices.
 *
 * THE THRESHOLDS ARE MEASURED, NOT INVENTED
 *
 * Every number below comes from the 68 programs AJM Fit already ships, read
 * out of production across 314 training days:
 *
 *   weekly sets per group   chest 6-21  back 6-27  shoulders 2-17
 *                           arms 2-18   legs 12-47  core 2-6
 *   groups never trained    0 of 68 programs leave any group empty
 *   chest:back ratio        1.0 - 2.4
 *   biggest group's share   20% - 65% of the week
 *   minutes per day         1 - 61
 *   a strength day with
 *   one exercise            never; the twelve that exist are all cardio
 *   same exercise twice
 *   in a day                three days, and that was a bug, now fixed
 *
 * So the contract a verifier enforces: run this over all 68 and NOT ONE
 * warning may fire. A health check that tells a client the program their coach
 * sells them is wrong has failed at something more important than being right.
 * Notes are observations and may fire anywhere.
 *
 * WHO READS THIS, which is narrower than it looks and worth stating because I
 * got it wrong in a commit message on 6 Dec 2026. reviewProgram has exactly
 * one caller: components/studio/builder/ProgramBuilder.tsx, rendered only from
 * app/studio/programs/page.tsx. That is the CLIENT app. Nothing under
 * /luffy and nothing in components/admin imports this module, so Anthony never
 * sees a finding from it — I claimed the unreachable_target note would reach
 * him "every time he opens the builder", having checked that it rendered and
 * not who was looking at it.
 *
 * The practical consequence, measured the same day: one custom program has
 * ever been built, by Anthony himself through his own client account. So every
 * finding here is advice to a client, and surfacing it on the trainer side —
 * next to the Assign button, where components/admin/ProgramRecommendation.tsx
 * already sits — is a real feature that does not exist. It is also what any
 * record of overridden warnings would need first, in order to have a reader.
 * tools/verify-program-health.ts asserts the single caller, so the day that
 * changes somebody is told.
 */

import { MUSCLE_GROUPS, estimateMinutes, type LibraryExercise } from '@/lib/builder-rules'
import { mechanicOf } from '@/lib/exercise-mechanics'
import { needsGym } from '@/lib/equipment'
import { HYPERTROPHY_SETS_PER_WEEK } from '@/lib/volume'
import {
  patternFor,
  ESSENTIAL_PATTERNS,
  PATTERN_LABELS,
  type MovementPattern,
} from '@/lib/movement-patterns'

/**
 * The most sets one prescription is worth, which sets the ceiling a group can
 * reach without another exercise.
 *
 * Same figure tools/ops/raise-blueprint-volume.ts caps at, and measured the
 * same way: across the library's 1,502 prescriptions, 3 sets is 61%, 4 is 18%,
 * 5 is 6% and 6 is 0.8%. Five is where the library itself stops.
 */
const MAX_SETS_PER_PRESCRIPTION = 5

export type Severity = 'warn' | 'note'

export interface Finding {
  /** Stable id, for tests and for keys. */
  code: string
  severity: Severity
  /** One line, in the client's language. No jargon, no set-volume theory. */
  title: string
  /** What to do about it, or why it matters. Optional. */
  detail?: string
  /** Index into the program's days, when the finding belongs to one. */
  dayIndex?: number
}

export interface HealthInput {
  days: Array<{
    name: string
    exercises: Array<{
      exerciseName: string
      sets: number
      restSeconds: number
      /** The prescription. Optional, and only read for the time estimate. */
      reps?: string | null
    }>
  }>
  /**
   * Where this program is meant to be done, when anybody has said.
   *
   * Optional, and null is the common case rather than the exception: the
   * column exists on `programs` and all 68 seeded programs set it, 34 home and
   * 34 gym, but lib/custom-program.ts never writes it on a hand-built one. So
   * every custom program in production has location null, three live
   * assignments included, and the equipment check below skips all of them.
   *
   * Left optional rather than required on purpose. A check that silently
   * passes is better than a default that guesses 'gym' and then says nothing
   * about a barbell lift in somebody's living room.
   */
  location?: 'home' | 'gym' | null
}

/** Weekly sets per muscle group, and which day each group was trained on. */
export interface Volume {
  setsByGroup: Record<string, number>
  daysByGroup: Record<string, number[]>
  /**
   * How many prescriptions train each group.
   *
   * Separate from the set count because it is what decides whether a target is
   * REACHABLE at all. Raising sets is capped per prescription, so a group
   * trained by one exercise has a ceiling no amount of editing gets past, and
   * the only fix is another exercise. See the unreachable_target note below.
   */
  exercisesByGroup: Record<string, number>
  totalSets: number
}

export function volumeOf(
  input: HealthInput,
  lookup: (name: string) => LibraryExercise | null
): Volume {
  const setsByGroup: Record<string, number> = {}
  const daysByGroup: Record<string, number[]> = {}
  const exercisesByGroup: Record<string, number> = {}
  let totalSets = 0

  for (const g of MUSCLE_GROUPS) {
    setsByGroup[g.key] = 0
    daysByGroup[g.key] = []
    exercisesByGroup[g.key] = 0
  }

  input.days.forEach((day, i) => {
    for (const ex of day.exercises) {
      const lib = lookup(ex.exerciseName)
      totalSets += ex.sets
      if (!lib) continue
      // PRIMARY muscles only. Counting secondaries would credit a bench press
      // towards shoulders and triceps, and then almost nothing ever looks
      // undertrained — which is the failure mode that makes a check useless.
      for (const g of MUSCLE_GROUPS) {
        if (lib.primaryMuscles.some((m) => g.muscles.includes(m))) {
          setsByGroup[g.key] += ex.sets
          exercisesByGroup[g.key] += 1
          if (!daysByGroup[g.key].includes(i)) daysByGroup[g.key].push(i)
          break
        }
      }
    }
  })

  return { setsByGroup, daysByGroup, exercisesByGroup, totalSets }
}

const label = (key: string) => MUSCLE_GROUPS.find((g) => g.key === key)?.label ?? key

/**
 * The library's own floor for each group, so "thin" means thinner than
 * anything shipped.
 *
 * KNOWN TO BE BELOW THE EVIDENCE, AND LEFT ALONE ON PURPOSE. RES-001 in
 * lib/research.ts -- the ACSM 2026 position stand -- puts hypertrophy at >=10
 * sets per week per muscle group. Five of the six floors below are under that:
 * only legs, at 12, meets it, while shoulders, arms and core sit at 2 and
 * chest and back at 6.
 *
 * These were honestly derived, from the 68 programs AJM Fit ships. That makes
 * them a description of the catalogue, not of what grows muscle: if the
 * shipped programs are thin, the checker agrees with them.
 *
 * Raising them is not a refactor. This module's contract, stated at the top of
 * the file, is that running it over all 68 shipped programs fires NOT ONE
 * warning -- because a health check that tells a client the program their
 * coach sold them is wrong has failed at something more important than being
 * right. Move these to 10 and that contract breaks for most of the library,
 * and every affected client sees a warning about a program Anthony gave them.
 *
 * So this is a coaching decision about the programs themselves, taken before
 * the thresholds follow. tools/verify-evidence-alignment.ts measures the gap
 * on every run so it stays visible instead of becoming a comment nobody reads.
 *
 * Exported for that verifier. Nothing else should read it.
 */
export const SHIPPED_FLOOR: Record<string, number> = {
  chest: 6,
  back: 6,
  shoulders: 2,
  arms: 2,
  legs: 12,
  core: 2,
}

/**
 * Review a built program.
 *
 * Ordered most-worth-reading first, warnings before notes. Returns an empty
 * array for a program with nothing to say, which is the common case for a
 * copied program the client swapped two exercises in.
 */
export function reviewProgram(
  input: HealthInput,
  lookup: (name: string) => LibraryExercise | null
): Finding[] {
  const trainingDays = input.days.filter((d) => d.exercises.length > 0)
  if (trainingDays.length === 0) return []

  const vol = volumeOf(input, lookup)
  const warns: Finding[] = []
  const notes: Finding[] = []

  /* ── Movement patterns ─────────────────────────────────────────────── */

  // A week can be balanced by muscle and still be missing a whole pattern:
  // every row horizontal and nothing overhead, or quads trained only by
  // squatting with no hinge in sight. Muscle-group volume cannot see that,
  // because a pulldown and a row are both "back".
  //
  // A NOTE, NOT A WARNING, and deliberately so. Three of the shipped
  // programs — the home full-body threes — have no vertical pull, because a
  // pulldown needs a bar and the home library is dumbbells. That is a
  // sensible constraint rather than a fault, and the file's contract is that
  // no warning may fire on a program AJM Fit sells. The serious case, a
  // muscle group trained not at all, is already a warning above.
  {
    const trained = new Set<MovementPattern>()
    for (const day of trainingDays) {
      for (const e of day.exercises) {
        const lib = lookup(e.exerciseName)
        trained.add(
          patternFor(e.exerciseName, {
            primaryMuscle: lib?.primaryMuscles?.[0] ?? null,
            force: lib?.force ?? null,
            mechanic: lib?.mechanic ?? null,
            category: lib?.category ?? null,
          })
        )
      }
    }
    const absent = ESSENTIAL_PATTERNS.filter((p) => !trained.has(p))
    // Everything missing at once means an unfinished program, not a
    // programming opinion, and saying so six times over would be noise.
    if (absent.length > 0 && absent.length < ESSENTIAL_PATTERNS.length) {
      const names = absent.map((p) => PATTERN_LABELS[p].toLowerCase())
      notes.push({
        code: 'missing_pattern',
        severity: 'note',
        title:
          names.length === 1
            ? `No ${names[0]} this week`
            : `No ${names.slice(0, -1).join(', ')} or ${names[names.length - 1]} this week`,
        detail:
          'Not a problem on its own — some of these need kit you may not have. Worth adding if you can.',
      })
    }
  }

  /* ── Whole-week balance ────────────────────────────────────────────── */

  // A group with nothing at all. None of the 68 does this, which is what makes
  // it worth saying out loud rather than leaving the client to notice in a
  // mirror six weeks later.
  const missing = MUSCLE_GROUPS.filter((g) => vol.setsByGroup[g.key] === 0)
  if (missing.length > 0 && missing.length < MUSCLE_GROUPS.length) {
    const names = missing.map((g) => g.label.toLowerCase())
    warns.push({
      code: 'missing_group',
      severity: 'warn',
      title:
        names.length === 1
          ? `Nothing for ${names[0]} all week`
          : `Nothing for ${names.slice(0, -1).join(', ')} or ${names[names.length - 1]} all week`,
      detail:
        'Every AJM Fit program trains all six. Add an exercise, or leave it if you cover it elsewhere.',
    })
  }

  // Push against pull. The imbalance that actually causes people trouble, and
  // the library stays inside 2.4 even on a bodybuilding split.
  const chest = vol.setsByGroup.chest
  const back = vol.setsByGroup.back
  if (chest > 0 && back > 0) {
    const ratio = Math.max(chest, back) / Math.min(chest, back)
    if (ratio > 2.5) {
      const heavy = chest > back ? 'pushing' : 'pulling'
      const light = chest > back ? 'back' : 'chest'
      warns.push({
        code: 'push_pull_imbalance',
        severity: 'warn',
        title: `A lot more ${heavy} than the rest`,
        detail: `${chest} sets of chest against ${back} of back. More ${light} work would even it out — and it is usually the shoulders that complain first.`,
      })
    }
  }

  // One group eating the week. 65% is the most any shipped program gives to
  // legs; past 70 it is a specialisation, which is fine but worth naming.
  if (vol.totalSets > 0) {
    for (const g of MUSCLE_GROUPS) {
      const share = vol.setsByGroup[g.key] / vol.totalSets
      if (share > 0.7) {
        notes.push({
          code: 'dominant_group',
          severity: 'note',
          title: `${g.label} is most of your week`,
          detail: `${Math.round(share * 100)}% of your sets. Deliberate is fine — accidental is worth a look.`,
        })
      }
    }
  }

  // Thinner than anything AJM Fit ships, but not empty.
  for (const g of MUSCLE_GROUPS) {
    const sets = vol.setsByGroup[g.key]
    if (sets > 0 && sets < SHIPPED_FLOOR[g.key]) {
      notes.push({
        code: 'thin_group',
        severity: 'note',
        title: `Only ${sets} ${sets === 1 ? 'set' : 'sets'} of ${g.label.toLowerCase()} a week`,
        detail: `The lightest AJM Fit program gives it ${SHIPPED_FLOOR[g.key]}. Enough to maintain, not much to build on.`,
      })
    }
  }

  /* A group that cannot reach the volume target however the sets are edited.
   *
   * RES-001 in lib/research.ts puts hypertrophy at >=10 weekly sets per muscle
   * group. Raising sets is capped per prescription -- 5, measured as the
   * library's own 99th percentile -- so a group trained by ONE exercise has a
   * hard ceiling of 5 and no amount of editing gets it to 10. The only fix is
   * a second exercise, which is why this says so rather than suggesting more
   * sets.
   *
   * Measured across the 68 shipped programs: 18 of them have exactly one such
   * group, 14 shoulders and 4 arms. Chest, back and legs never hit it. So this
   * is specific rather than universal, which is the difference between a note
   * worth reading and wallpaper.
   *
   * CORE IS EXCLUDED. The 10-set figure is a hypertrophy target and nobody
   * programs core for size; holding it to that number is a category error, and
   * every one of the 68 would trip it.
   *
   * A note, never a warning. A client with four days and a plan they like is
   * not doing anything wrong, and this module's contract is that nothing it
   * says about a shipped program rises above an observation.
   */
  for (const g of MUSCLE_GROUPS) {
    if (g.key === 'core') continue
    const sets = vol.setsByGroup[g.key]
    const exercises = vol.exercisesByGroup[g.key] ?? 0
    if (sets === 0 || sets >= HYPERTROPHY_SETS_PER_WEEK) continue
    const ceiling = exercises * MAX_SETS_PER_PRESCRIPTION
    if (ceiling >= HYPERTROPHY_SETS_PER_WEEK) continue
    notes.push({
      code: 'unreachable_target',
      severity: 'note',
      title: `${g.label} is capped at ${ceiling} sets a week`,
      detail: `Only ${exercises} ${exercises === 1 ? 'exercise trains' : 'exercises train'} it, and a single exercise is not worth more than ${MAX_SETS_PER_PRESCRIPTION} sets. Research points at ${HYPERTROPHY_SETS_PER_WEEK}+ for growth, so adding another ${g.label.toLowerCase()} movement does more here than adding sets.`,
    })
  }

  /* Equipment the program needs and a home client does not have.
   *
   * A warning rather than a note, and the only equipment finding that is: the
   * others in this module are about a program being less good than it could
   * be, and this one is about a client opening their session and being handed
   * a lift they physically cannot perform. There is nothing to weigh.
   *
   * Safe to make a warning because it is measured, not guessed: across the 34
   * seeded home programs, ZERO prescribe barbell, machine, cable or e-z curl
   * bar. They draw on dumbbells, bodyweight, a rope, two cones and one
   * medicine ball. So the module's contract -- that no shipped program raises
   * a warning -- is not at risk, and the verifier asserts that zero.
   *
   * Reads the library's equipment field through needsGym rather than testing
   * the exercise NAME, which is what lib/program-match.ts did until this
   * commit. The name heuristic missed `Chest Push (multiple response)`, which
   * carries no gym word and sits in two home programs, and it had no way to
   * tell a dumbbell bench press from a barbell one.
   *
   * Silent when location is null, which is every custom program in production.
   * See the note on HealthInput.location.
   */
  if (input.location === 'home') {
    const offenders = Array.from(
      new Set(
        trainingDays.flatMap((d) =>
          d.exercises.map((e) => e.exerciseName).filter((n) => needsGym(n, lookup))
        )
      )
    )
    if (offenders.length > 0) {
      warns.push({
        code: 'gym_equipment_at_home',
        severity: 'warn',
        title: `${offenders.length} exercise${offenders.length === 1 ? '' : 's'} need${offenders.length === 1 ? 's' : ''} a gym`,
        detail: `This is a home program, but ${offenders.slice(0, 3).join(', ')}${offenders.length > 3 ? ` and ${offenders.length - 3} more` : ''} ${offenders.length === 1 ? 'needs' : 'need'} a barbell, machine or cable. Swap ${offenders.length === 1 ? 'it' : 'them'} for a dumbbell or bodyweight movement, or mark the program as gym.`,
      })
    }
  }

  /* ── Day by day ────────────────────────────────────────────────────── */

  input.days.forEach((day, i) => {
    if (day.exercises.length === 0) return

    // Zero rest on a heavy compound. Almost always a client tapping through
    // the rest presets too fast.
    //
    // Any compound, not just barbell ones: a dumbbell squat is every bit as
    // heavy, and the first version of this check missed it entirely — the
    // simulation of a real client's home program zeroing their rest produced
    // nothing to flag, because that program uses dumbbells throughout.
    //
    // But only STRENGTH compounds. The library has 56 rows with no rest and
    // every one is a cardio or plyometric drill, including one — the Linear
    // Acceleration Wall Drill — that the library calls a compound. Resting
    // between wall drills is not a thing.
    const noRest = day.exercises.filter((ex) => {
      if (ex.restSeconds > 0) return false
      const lib = lookup(ex.exerciseName)
      // Resolved, not raw: the library marks several flyes and pullovers as
      // compound, and warning that a fly needs a couple of minutes between
      // sets was a false alarm on a single-joint movement. See
      // lib/exercise-mechanics.ts.
      if (!lib || mechanicOf({ name: ex.exerciseName, mechanic: lib.mechanic }) !== 'compound') return false
      return !['cardio', 'stretching', 'plyometrics'].includes(lib.category)
    })
    if (noRest.length > 0) {
      warns.push({
        code: 'no_rest_on_heavy',
        severity: 'warn',
        title: `No rest set on ${noRest[0].exerciseName}`,
        detail: 'A heavy compound needs a couple of minutes. Back-to-back sets will cost you the weight.',
        dayIndex: i,
      })
    }

    // The same exercise twice. Three library days did this and it was a bug.
    const seen = new Set<string>()
    const dupe = day.exercises.find((ex) => {
      if (seen.has(ex.exerciseName)) return true
      seen.add(ex.exerciseName)
      return false
    })
    if (dupe) {
      warns.push({
        code: 'duplicate_exercise',
        severity: 'warn',
        title: `${dupe.exerciseName} is in ${day.name || `day ${i + 1}`} twice`,
        detail: 'Probably not what you meant. Merge the sets, or swap one for something else.',
        dayIndex: i,
      })
    }

    // Longer than any shipped day. The estimate is rough and says so
    // everywhere it appears, so the threshold sits well clear of the real max.
    // reps goes through so a 45-minute run counts as 45 minutes rather than
    // forty seconds. The builder's own exercises carry it already.
    const minutes = estimateMinutes(
      day.exercises.map((e) => ({ sets: e.sets, restSeconds: e.restSeconds, reps: e.reps }))
    )
    if (minutes > 75) {
      notes.push({
        code: 'long_day',
        severity: 'note',
        title: `${day.name || `Day ${i + 1}`} is roughly ${minutes} minutes`,
        detail: 'The longest AJM Fit session is about an hour. Long sessions are the ones people skip.',
        dayIndex: i,
      })
    }

    // A strength day with a single exercise. The twelve one-exercise days in
    // the library are all cardio, so this only fires on lifting.
    if (day.exercises.length === 1) {
      const lib = lookup(day.exercises[0].exerciseName)
      const isCardio = lib?.category === 'cardio' || lib?.category === 'stretching'
      if (!isCardio) {
        notes.push({
          code: 'single_exercise_day',
          severity: 'note',
          title: `${day.name || `Day ${i + 1}`} has one exercise`,
          detail: 'Fine as a quick session. Two or three gets more out of the trip.',
          dayIndex: i,
        })
      }
    }
  })

  return [...warns, ...notes]
}

/** A one-line summary for a header, or null when there is nothing to say. */
export function healthSummary(findings: Finding[]): string | null {
  const warns = findings.filter((f) => f.severity === 'warn').length
  const notes = findings.length - warns
  if (warns === 0 && notes === 0) return null
  if (warns === 0) return `${notes} thing${notes === 1 ? '' : 's'} worth a look`
  return `${warns} thing${warns === 1 ? '' : 's'} to check${notes > 0 ? `, ${notes} worth a look` : ''}`
}
