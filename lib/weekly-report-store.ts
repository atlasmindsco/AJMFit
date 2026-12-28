/**
 * Gathering a week for the report. All reading, no judgement -- every rule
 * about what counts as enough lives in lib/weekly-report.ts.
 */
import { supabase } from '@/lib/supabase'
import { fetchReadinessBetween } from '@/lib/readiness-store'
import { scoreReadiness } from '@/lib/readiness'
import type { WeeklyReportInput } from '@/lib/weekly-report'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

/* Weigh-ins are read over a longer window than the week on purpose. A trend
   needs a fortnight's span, so asking only for this week's weigh-ins would
   guarantee the weight section could never say anything, no matter how
   diligently somebody stepped on the scale. */
const WEIGH_IN_LOOKBACK_DAYS = 56

const shiftDays = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00`)
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

export async function loadWeeklyReportInput(
  userId: string,
  weekStart: string,
  scheduledPerWeek: number | null,
): Promise<WeeklyReportInput> {
  const weekEnd = shiftDays(weekStart, 6)
  const fromTs = `${weekStart}T00:00:00`
  const toTs = `${weekEnd}T23:59:59`

  const [workoutsRes, foodRes, prRes, weighRes, readiness] = await Promise.all([
    db
      .from('workouts')
      .select('id, ended_at, workout_sets(exercise_name, weight, reps, is_warmup)')
      .eq('user_id', userId)
      .not('ended_at', 'is', null)
      .gte('ended_at', fromTs)
      .lte('ended_at', toTs),
    db.from('food_logs').select('created_at').eq('user_id', userId).gte('created_at', fromTs).lte('created_at', toTs),
    db.from('exercise_prs').select('exercise_name, weight, reps').eq('user_id', userId).gte('set_at', fromTs).lte('set_at', toTs),
    db
      .from('body_metrics')
      .select('created_at, weight_lb')
      .eq('user_id', userId)
      .not('weight_lb', 'is', null)
      .gte('created_at', `${shiftDays(weekEnd, -WEIGH_IN_LOOKBACK_DAYS)}T00:00:00`)
      .lte('created_at', toTs)
      .order('created_at', { ascending: true }),
    fetchReadinessBetween(userId, weekStart, weekEnd).catch(() => []),
  ])

  interface SetRow { exercise_name: string; weight: number | string | null; reps: number | null; is_warmup?: boolean | null }
  interface WorkoutRow { id: string; ended_at: string; workout_sets: SetRow[] | null }

  /* WARM-UPS ARE DROPPED BEFORE ANY OF THIS, once, so every number below is
     counted the same way. Filtering in three places is three chances for
     one of them to disagree -- which is exactly how the set count and the
     detail sheet came to tell a client two different numbers in December. */
  const working = (w: WorkoutRow): SetRow[] => (w.workout_sets ?? []).filter((s) => !s.is_warmup)

  /* AN OPENED SESSION IS NOT A WORKOUT. A workouts row is created the moment
     somebody taps into a day, so a finished row with no sets is a session
     that was opened and walked away from. Counting those would have told
     eighteen clients they trained more than they did. */
  const workouts = ((workoutsRes.data ?? []) as WorkoutRow[]).filter((w) => working(w).length > 0)
  const setsLogged = workouts.reduce((n, w) => n + working(w).length, 0)

  /* Top set per lift per session, oldest session first, so the report can see
     whether a weight moved across the week. */
  const byLift = new Map<string, number[]>()
  for (const w of workouts) {
    const topThisSession = new Map<string, number>()
    for (const s of working(w)) {
      const lb = Number(s.weight)
      if (!Number.isFinite(lb) || lb <= 0) continue
      const prev = topThisSession.get(s.exercise_name)
      if (prev === undefined || lb > prev) topThisSession.set(s.exercise_name, lb)
    }
    for (const [name, top] of Array.from(topThisSession.entries())) {
      const arr = byLift.get(name) ?? []
      arr.push(top)
      byLift.set(name, arr)
    }
  }

  const foodDays = new Set(
    ((foodRes.data ?? []) as Array<{ created_at: string }>).map((f) => f.created_at.slice(0, 10)),
  )

  return {
    workoutsCompleted: workouts.length,
    workoutsScheduled: scheduledPerWeek,
    setsLogged,
    prs: ((prRes.data ?? []) as Array<{ exercise_name: string; weight: number; reps: number }>).map((p) => ({
      exercise: p.exercise_name,
      weight: Number(p.weight),
      reps: Number(p.reps),
    })),
    liftSessions: Array.from(byLift.entries()).map(([exercise, topWeights]) => ({ exercise, topWeights })),
    daysFoodLogged: foodDays.size,
    weighIns: ((weighRes.data ?? []) as Array<{ created_at: string; weight_lb: number }>).map((m) => ({
      date: m.created_at.slice(0, 10),
      weightLb: Number(m.weight_lb),
    })),
    readiness: readiness.map((r) => {
      const v = scoreReadiness(r)
      return {
        date: r.date,
        /*
         * null, NOT 0. A check that cannot be scored is an absent answer, and
         * 0 is not a value this scale can produce -- it runs 1 to 5. Emitting
         * 0 put the worst possible number into an average.
         *
         * Not hypothetical: on 28 December 2026 one client had three rows
         * stamped "answered" with every scale null, and the recovery section
         * read "Averaging 0 out of 5 across 3 days of self-checks. Ran low
         * most days." They had answered nothing at all.
         */
        /*
         * used.length, NOT kind, AND THIS CAUGHT ME OUT ONCE. A check with
         * pain ticked and nothing else answered comes back as
         * { kind: 'scored', score: 0, answered: 0, used: [] } -- scoreReadiness
         * reports it as scored so that the pain message still reaches the
         * client, which is right. But its score is 0, a value this one-to-five
         * scale cannot produce, and keying on `kind` alone let that 0 straight
         * back into the average. That is the pain case, which is the single
         * most likely way somebody submits a check having answered one thing.
         *
         * `used` is the list of scales that actually fed the score. Empty
         * means there is no score, whatever kind says.
         */
        score: v.kind === 'scored' && v.used.length > 0 ? v.score : null,
        pain: r.pain === true,
      }
    }),
  }
}
