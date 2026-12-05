/**
 * Is a choice between two splits actually a choice between equals?
 *
 * WHY THIS EXISTS. lib/splits.ts offers a client several splits at the same
 * day count and invites them to pick. RES-003 in lib/research.ts supports
 * that: a 2024 meta-analysis found no difference between split and full-body
 * routines and concluded people are "free to confidently select a resistance
 * training routine based on their personal preferences".
 *
 * But that finding carries a condition, and the condition is the whole thing:
 * WHEN VOLUME IS EQUATED. The paper compared arrangements of the same amount
 * of work. It did not find that any week beats any other week.
 *
 * Nothing in this codebase checked that condition. Measured across the 13
 * splits in program-library/blueprint-library.json, it does not hold:
 *
 *   5 training days   legs    5day_bro 5    vs  5day_ulppl 10     2.0x
 *   6 training days   legs    6day_ppl 8    vs  hybrid_complete 14 1.8x
 *   4 training days   arms    hybrid_athletic 1 vs 4day_ul 4      4.0x
 *
 * So a client picking "Bodybuilding Split" over "Upper / Lower / Push / Pull /
 * Legs" is not exercising a preference between equivalents. They are choosing
 * half the leg work, and the app presents the two as alternatives.
 *
 * WHAT THIS FILE DOES AND DOES NOT DO. It reports. It changes no program and
 * withdraws no option. A divergence is not automatically a defect: the hybrid
 * tracks trade lifting for running and conditioning ON PURPOSE, so comparing
 * them to a pure strength split and calling the difference a bug would be
 * worse than not checking at all. Hence the class distinction below.
 *
 * ON UNITS. The evidence (RES-001, >=10 sets/week per muscle group for
 * hypertrophy) is stated in SETS. Weekly sets live in the database, on
 * program_exercises.sets, and are not available to a pure module or to a
 * verifier running offline. So this file is unit-agnostic: it compares
 * whatever it is given and names the unit in every result, and the
 * evidence-threshold check refuses to run unless the unit really is sets.
 * Comparing exercise counts and reporting them as sets would be the kind of
 * quiet category error this whole file exists to catch.
 */

/** What the numbers in a VolumeMap are counting. */
export type VolumeUnit = 'sets' | 'exercises'

/** Weekly volume per muscle-group key, using lib/builder-rules MUSCLE_GROUPS keys. */
export type VolumeMap = Record<string, number>

/**
 * Splits that mean to carry different lifting volume.
 *
 * A hybrid track spends part of the week sprinting or running, so it has less
 * room for lifting and that is the product, not an oversight. Keyed off the
 * same `hybrid_` prefix lib/splits.ts already uses, so the two cannot drift.
 */
export type SplitClass = 'strength' | 'hybrid'

export function splitClassOf(splitKey: string): SplitClass {
  return splitKey.startsWith('hybrid_') ? 'hybrid' : 'strength'
}

export interface ProgramVolume {
  splitKey: string
  /** Days that actually contain work. An "Active Rest" day is not a training day. */
  trainingDays: number
  volume: VolumeMap
  unit: VolumeUnit
}

export interface Divergence {
  muscleGroup: string
  trainingDays: number
  /** The split carrying the least of this group. */
  lowest: { splitKey: string; value: number }
  /** The split carrying the most. */
  highest: { splitKey: string; value: number }
  /** highest / lowest. Infinity when the lowest is zero. */
  ratio: number
  unit: VolumeUnit
  /**
   * How loudly to say it.
   *
   * `warn` means two splits we present as interchangeable are not. `note`
   * means the gap crosses a class boundary and is probably deliberate.
   */
  level: 'warn' | 'note'
  detail: string
}

/**
 * How far apart two splits may sit before the choice between them stops being
 * a preference.
 *
 * 1.5x is a product decision, not a measurement, and it is recorded as one.
 * The reasoning: RES-002 found all prescriptions in its grid promoted
 * hypertrophy comparably, so small differences genuinely do not matter and a
 * tight threshold would produce noise nobody acts on. Half again as much work
 * for one muscle group is past arguing about.
 */
export const DIVERGENCE_RATIO = 1.5

/**
 * Compare every split at the same training-day count, group by group.
 *
 * Only splits of the same class are compared as equals. A strength split and
 * a hybrid track at the same day count produce a `note`, because they are not
 * sold as the same thing.
 */
export function findDivergences(
  programs: ProgramVolume[],
  groups: string[],
  ratio = DIVERGENCE_RATIO
): Divergence[] {
  const out: Divergence[] = []
  const unit: VolumeUnit = programs[0]?.unit ?? 'sets'
  // Comparing sets against exercise counts would produce a confident ratio
  // between two different quantities, which is the one error this file exists
  // to prevent. Refuse rather than coerce.
  const mixed = programs.find((p) => p.unit !== unit)
  if (mixed) {
    throw new Error(`cannot compare mixed units: ${unit} and ${mixed.unit}`)
  }

  const byDays: Record<number, ProgramVolume[]> = {}
  for (const p of programs) (byDays[p.trainingDays] ??= []).push(p)

  for (const days of Object.keys(byDays).map(Number).sort((a, b) => a - b)) {
    const atCount = byDays[days]
    if (atCount.length < 2) continue

    for (const cls of ['strength', 'hybrid'] as SplitClass[]) {
      const peers = atCount.filter((p) => splitClassOf(p.splitKey) === cls)
      if (peers.length < 2) continue

      for (const g of groups) {
        const vals = peers.map((p) => ({ splitKey: p.splitKey, value: p.volume[g] ?? 0 }))
        const sorted = vals.slice().sort((a, b) => a.value - b.value)
        const lowest = sorted[0]
        const highest = sorted[sorted.length - 1]
        const r = lowest.value === 0 ? (highest.value === 0 ? 1 : Infinity) : highest.value / lowest.value
        if (r >= ratio) {
          out.push({
            muscleGroup: g,
            trainingDays: days,
            lowest,
            highest,
            ratio: Math.round(r * 100) / 100,
            unit,
            level: 'warn',
            detail: `${days} days, ${g}: ${lowest.splitKey} has ${lowest.value} ${unit}, ${highest.splitKey} has ${highest.value}`,
          })
        }
      }
    }

    // Cross-class, reported as a note rather than a warning.
    const strength = atCount.filter((p) => splitClassOf(p.splitKey) === 'strength')
    const hybrid = atCount.filter((p) => splitClassOf(p.splitKey) === 'hybrid')
    if (strength.length && hybrid.length) {
      const total = (p: ProgramVolume) => groups.reduce((n, g) => n + (p.volume[g] ?? 0), 0)
      const sMax = Math.max(...strength.map(total))
      const hMin = Math.min(...hybrid.map(total))
      if (hMin > 0 && sMax / hMin >= ratio) {
        out.push({
          muscleGroup: 'all',
          trainingDays: days,
          lowest: { splitKey: hybrid.find((p) => total(p) === hMin)!.splitKey, value: hMin },
          highest: { splitKey: strength.find((p) => total(p) === sMax)!.splitKey, value: sMax },
          ratio: Math.round((sMax / hMin) * 100) / 100,
          unit,
          level: 'note',
          detail: `${days} days: a hybrid track carries ${hMin} lifting ${unit} against ${sMax} in a strength split. Expected, since it trades lifting for conditioning, but the client should be told.`,
        })
      }
    }
  }

  return out.sort((a, b) => (a.level === b.level ? b.ratio - a.ratio : a.level === 'warn' ? -1 : 1))
}

/* ── The evidence threshold ────────────────────────────────────────────── */

/**
 * RES-001: the ACSM 2026 position stand puts hypertrophy at >=10 sets per week
 * per muscle group.
 *
 * Exported so lib/program-health.ts can eventually cite a source instead of
 * its own shipped programs. Not yet wired in: raising the floors changes what
 * clients are told about programs they are already running, which per the
 * Phase 5 brief needs coaching review first.
 */
export const HYPERTROPHY_SETS_PER_WEEK = 10

/**
 * The target is not reachable at every training frequency, and pretending it
 * is produces nonsense.
 *
 * Five muscle groups at ten weekly sets is fifty working sets. Spread over the
 * training days a program actually has:
 *
 *   2 days/wk   25.0 sets a session
 *   3 days/wk   16.7
 *   4 days/wk   12.5
 *   5 days/wk   10.0
 *   6 days/wk    8.3
 *
 * Measured against the real library, closing the gap would take a 2-day
 * program from 38 minutes a session to 71. That is not a threshold being
 * raised, it is a different product being sold to somebody who told us they
 * have two days a week. At 5 and 6 days the same gap is about five sets and
 * costs two to four minutes a session.
 *
 * So the evidence figure is a CEILING on the target, not the target itself.
 * RES-001 says >=10 sets per week per group for hypertrophy; it does not say
 * what to do when frequency makes that impractical, and this is where we stop
 * quoting it and make a product decision.
 *
 * SESSION_CEILING_MINUTES is that decision and is recorded as one. Sixty
 * minutes is what the library already builds toward -- its programs average
 * 33 to 38 minutes a session and its longest day check fires at two hours --
 * and a beginner who said they have two days a week did not agree to seventy.
 */
export const SESSION_CEILING_MINUTES = 60

/** Minutes a working set costs, rest included. Taken from the library's own rest values. */
export const MINUTES_PER_SET = 3.5

/**
 * How much longer a session may get before it is a different commitment.
 *
 * A ceiling alone is not enough, and the report caught it: two 2-day programs
 * start at about 25 minutes a session, so adding the 19 sets they are short
 * lands at 58 and clears a 60-minute ceiling while MORE THAN DOUBLING the
 * session. Somebody who agreed to half an hour twice a week did not agree to
 * an hour twice a week because the total still looks reasonable.
 *
 * Half again is the limit. Like the ceiling, a product decision and not a
 * measurement, and the two are deliberately both required: a session must end
 * up short enough AND not have grown too far from what the client accepted.
 */
export const MAX_SESSION_GROWTH = 0.5

export interface GapClosure {
  /** Minutes each session would gain if the missing sets were spread evenly. */
  addedMinutesPerSession: number
  /** What a session would then run to. */
  minutesAtTarget: number
  /** How much longer the session gets, as a fraction of what it is now. */
  growth: number
  /** Inside SESSION_CEILING_MINUTES *and* within MAX_SESSION_GROWTH. */
  fits: boolean
  /** Which test it failed, when it failed one. */
  blockedBy: 'ceiling' | 'growth' | null
}

/**
 * Could this program reach the target without the sessions becoming something
 * else?
 *
 * Takes the shortfall the caller measured rather than recomputing it, and
 * answers the only question that matters: what would closing it cost per
 * session, and is that still the program the client agreed to.
 *
 * This is deliberately not a verdict on the program. A program that cannot
 * close the gap is not wrong -- a client with two days a week is better served
 * by two sensible sessions than by the arithmetic of a weekly target.
 */
export function canCloseGap(
  setsShort: number,
  trainingDays: number,
  currentMinutesPerSession: number
): GapClosure {
  if (trainingDays <= 0) {
    return {
      addedMinutesPerSession: 0,
      minutesAtTarget: currentMinutesPerSession,
      growth: 0,
      fits: false,
      blockedBy: 'ceiling',
    }
  }
  const added = (setsShort * MINUTES_PER_SET) / trainingDays
  const at = currentMinutesPerSession + added
  const growth = currentMinutesPerSession > 0 ? added / currentMinutesPerSession : Infinity
  const overCeiling = at > SESSION_CEILING_MINUTES
  const overGrowth = growth > MAX_SESSION_GROWTH
  return {
    addedMinutesPerSession: Math.round(added * 10) / 10,
    minutesAtTarget: Math.round(at),
    growth: Math.round(growth * 100) / 100,
    fits: !overCeiling && !overGrowth,
    // Ceiling named first when both bind: it is the plainer objection.
    blockedBy: overCeiling ? 'ceiling' : overGrowth ? 'growth' : null,
  }
}

export interface ThresholdResult {
  muscleGroup: string
  sets: number
  meets: boolean
}

/**
 * Check a week against the hypertrophy threshold.
 *
 * Refuses anything but sets. Exercise counts are not sets: a 3-set and a
 * 5-set exercise count the same, so comparing a count to 10 would be
 * arithmetic on two different quantities.
 */
export function meetsHypertrophyVolume(
  volume: VolumeMap,
  unit: VolumeUnit,
  groups: string[]
): ThresholdResult[] {
  if (unit !== 'sets') {
    throw new Error(
      `the >=${HYPERTROPHY_SETS_PER_WEEK} sets/week threshold is stated in sets; got "${unit}"`
    )
  }
  return groups.map((g) => {
    const sets = volume[g] ?? 0
    return { muscleGroup: g, sets, meets: sets >= HYPERTROPHY_SETS_PER_WEEK }
  })
}

/* ── Placing the sets ──────────────────────────────────────────────────── */

export interface SetAllocation {
  id: string
  from: number
  to: number
}

/**
 * Spread a shortfall across the exercises that already train the group.
 *
 * Pulled out of tools/ops/raise-blueprint-volume.ts and into here because it
 * is the code that decides what gets WRITTEN to a client's program, and that
 * should not be untested logic sitting inline in a script. Pure, so it can be.
 *
 * Round-robin rather than filling one exercise at a time, so no single
 * prescription absorbs the whole increase. Two caps, both enforced: an
 * absolute ceiling per prescription, and a limit on how far one may rise in a
 * single pass.
 *
 * `unplaced` is the part of the shortfall the caps would not allow, and it is
 * returned rather than swallowed. A group with one exercise cannot reach ten
 * weekly sets by raising sets alone, and the honest answer is to say so and
 * leave adding an exercise to a coach.
 */
export function distributeSets(
  needed: number,
  eligible: Array<{ id: string; sets: number }>,
  maxPerExercise: number,
  maxIncrease: number
): { allocations: SetAllocation[]; unplaced: number } {
  if (needed <= 0 || eligible.length === 0) {
    return { allocations: [], unplaced: Math.max(0, needed) }
  }

  const added = new Map<string, number>()
  let left = needed
  let progress = true

  while (left > 0 && progress) {
    progress = false
    for (const e of eligible) {
      if (left <= 0) break
      const already = added.get(e.id) ?? 0
      if (e.sets + already >= maxPerExercise) continue
      if (already >= maxIncrease) continue
      added.set(e.id, already + 1)
      left--
      progress = true
    }
  }

  const allocations: SetAllocation[] = []
  for (const e of eligible) {
    const add = added.get(e.id) ?? 0
    if (add > 0) allocations.push({ id: e.id, from: e.sets, to: e.sets + add })
  }
  return { allocations, unplaced: left }
}

/** One line a coach can read. Null when there is nothing worth saying. */
export function divergenceSummary(ds: Divergence[]): string | null {
  const warns = ds.filter((d) => d.level === 'warn')
  if (warns.length === 0) return null
  const worst = warns[0]
  return `${warns.length} place${warns.length === 1 ? '' : 's'} where splits we offer as alternatives are not equivalent. Widest: ${worst.trainingDays} days, ${worst.muscleGroup}, ${worst.ratio}x between ${worst.lowest.splitKey} and ${worst.highest.splitKey}.`
}
