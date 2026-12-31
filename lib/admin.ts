import { readAllRows } from '@/lib/read-rows'
import { supabase } from '@/lib/supabase'
import { stalledLifts, runawayLifts, historyFromSets, signalRank, type StalledLift } from '@/lib/coach-signals'
import { buildSessions, type CoachSession } from '@/lib/coach-training'
import type { BriefSession } from '@/lib/client-brief'
import type { CheckoutAttemptRow } from '@/lib/checkout-funnel'
import type { DayPlan, Refusal, ShoppingItem } from '@/lib/meal-plan'
import type { Allergen, EatingPattern } from '@/lib/food-preferences'
import type { MacroTargets } from '@/lib/nutrition'
import type { ReadinessCounts, ReadinessRow } from '@/lib/meal-plan-readiness'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

export type UserStatus = 'pending' | 'active' | 'paused' | 'cancelled'
export type ApplicationStatus = 'pending' | 'reviewing' | 'accepted' | 'declined'
/* The trainer portal used to declare its OWN Tier union here, a third list of
   the plan names alongside the one in lib/stripe/catalog.ts and the labels
   map below it. That is why adding a fourth plan produced a type error in the
   catalogue and total silence in the portal: the coach's side of the product
   had a private idea of what the memberships were, and it was wrong the
   moment the real list changed.
   Re-exported rather than just imported, because files already import Tier
   from here and the point is to remove the second definition, not to make
   work. */
export type { Tier } from '@/lib/stripe/catalog'
import type { Tier } from '@/lib/stripe/catalog'
import { TIER_LABELS } from '@/lib/stripe/catalog'

export interface ClientRow {
  id: string
  name: string
  email: string
  phone: string | null
  status: UserStatus
  is_beta: boolean
  created_at: string
  application: {
    id: string
    tier: Tier
    billing_cycle: 'monthly' | 'weekly'
    goals: string
    equipment: string[]
    health_limitations: string | null
    availability: string
    referral: string | null
    status: ApplicationStatus
    created_at: string
  } | null
  last_workout_at: string | null
}

/**
 * Fetches all users with their most recent application and last workout timestamp.
 */
export async function fetchClients(): Promise<ClientRow[]> {
  const { data: users, error } = await db
    .from('users')
    .select('id, name, email, phone, status, is_beta, created_at')
    .order('created_at', { ascending: false })

  if (error) throw error

  const userIds: string[] = (users ?? []).map((u: { id: string }) => u.id)
  if (userIds.length === 0) return []

  // Fetch all applications for these users (latest first)
  const { data: apps, error: appsErr } = await db
    .from('applications')
    .select('id, user_id, tier, billing_cycle, goals, equipment, health_limitations, availability, referral, status, created_at')
    .in('user_id', userIds)
    .order('created_at', { ascending: false })

  if (appsErr) throw appsErr

  // Fetch most recent workout per user (just started_at + user_id)
  const workouts = await readAllRows<{ user_id: string; started_at: string }>('workouts', (from, to) =>
    db
      .from('workouts')
      .select('user_id, started_at')
      .in('user_id', userIds)
      .order('started_at', { ascending: false })
      .order('id')
      .range(from, to)
  )

  // Map: user_id → latest application
  const latestApp = new Map<string, ClientRow['application']>()
  for (const app of apps ?? []) {
    if (!latestApp.has(app.user_id)) {
      latestApp.set(app.user_id, {
        id: app.id,
        tier: app.tier,
        billing_cycle: app.billing_cycle,
        goals: app.goals,
        equipment: app.equipment ?? [],
        health_limitations: app.health_limitations,
        availability: app.availability,
        referral: app.referral,
        status: app.status,
        created_at: app.created_at,
      })
    }
  }

  // Map: user_id → latest workout timestamp
  const latestWorkout = new Map<string, string>()
  for (const w of workouts) {
    if (!latestWorkout.has(w.user_id)) latestWorkout.set(w.user_id, w.started_at)
  }

  return (users ?? []).map((u: { id: string; name: string; email: string; phone: string | null; status: UserStatus; is_beta: boolean; created_at: string }) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    phone: u.phone,
    status: u.status,
    is_beta: u.is_beta ?? false,
    created_at: u.created_at,
    application: latestApp.get(u.id) ?? null,
    last_workout_at: latestWorkout.get(u.id) ?? null,
  }))
}

export async function setUserBeta(userId: string, isBeta: boolean) {
  const { error } = await db.from('users').update({ is_beta: isBeta }).eq('id', userId)
  if (error) throw error
}

export async function acceptApplication(applicationId: string, userId: string) {
  const now = new Date().toISOString()
  const { error: appErr } = await db
    .from('applications')
    .update({ status: 'accepted', reviewed_at: now })
    .eq('id', applicationId)
  if (appErr) throw appErr

  // Keep the user 'pending' until they start their subscription, the Stripe
  // webhook flips them to 'active' on payment/trial start.
  const { error: userErr } = await db
    .from('users')
    .update({ status: 'pending' })
    .eq('id', userId)
  if (userErr) throw userErr
}

/**
 * Sends the approved client their "set your password" invite email (via the
 * trainer-only server route). Safe to call after acceptApplication().
 * Pass { approval: true } (Accept flow only) to ALSO send the branded
 * "you're approved, next steps" email with the onboarding form + call links.
 */
export async function inviteClient(userId: string, opts?: { approval?: boolean }): Promise<void> {
  const res = await fetch('/api/admin/invite', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, approval: opts?.approval === true }),
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? 'Failed to send invite')
  }
}

export async function declineApplication(applicationId: string, userId: string) {
  const now = new Date().toISOString()
  const { error: appErr } = await db
    .from('applications')
    .update({ status: 'declined', reviewed_at: now })
    .eq('id', applicationId)
  if (appErr) throw appErr

  const { error: userErr } = await db
    .from('users')
    .update({ status: 'cancelled' })
    .eq('id', userId)
  if (userErr) throw userErr
}

export async function setUserStatus(userId: string, status: UserStatus) {
  const { error } = await db.from('users').update({ status }).eq('id', userId)
  if (error) throw error
}

/* The labels used to be written out again here, a second copy of the map in
   lib/stripe/catalog.ts. Two lists of the plan names is one list that gets
   forgotten the day a plan is added — which is exactly what happened: adding
   a fourth tier produced a type error in the catalogue and silence here. One
   source now. */
export function tierLabel(tier: Tier | null | undefined): string {
  if (!tier) return ', '
  return TIER_LABELS[tier]
}

export function relativeTime(iso: string | null): string {
  /* "Never", not a punctuation mark. This read `', '` for five months — a
     bare comma in the Last Active column of the coach's dashboard, on every
     client who had not trained yet. It was not written that way: commit
     716fac2 on 10 July 2026, "strip em/en dashes site-wide", was a cosmetic
     find-and-replace that reached into a string literal and turned the `'—'`
     placeholder into a comma. Nothing failed, because nothing tested this
     function at all — see tools/verify-admin-format.ts, which now does.
     "Never" is also simply the right answer: the column asks when they were
     last active, and for these clients the answer is a word, not a dash. */
  if (!iso) return 'Never'
  const diffMs = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diffMs / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/**
 * Stalled and declining lifts for every client, in one pass.
 *
 * The progression engine already works this out per exercise on the client's
 * own screen, and it has never reached the coach. A client who turns up
 * reliably and gets nowhere is the hardest one to spot -- they are never
 * quiet, they never miss, and every surface-level number about them looks
 * fine -- which makes this the signal most worth carrying across.
 *
 * Deliberately one query rather than per-client: the dashboard already loads
 * every client in a single pass and should not acquire an N+1 to add a column.
 */
export async function fetchStalledLifts(): Promise<Map<string, StalledLift[]>> {
  // Only recent sessions can produce a current verdict, and the progression
  // engine treats anything past a fortnight as a layoff rather than a stall.
  // Ninety days of history is enough to see a trend into that window.
  const since = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10)

  const rows = await readAllRows<{ id: string; date: string | null; started_at: string }>('workouts', (from, to) =>
    db.from('workouts').select('id, date, started_at').gte('date', since).order('id').range(from, to)
  )
  if (rows.length === 0) return new Map()

  const dateOfWorkout: Record<string, string> = {}
  for (const w of rows) dateOfWorkout[w.id] = w.date || w.started_at.slice(0, 10)

  /*
   * PAGED, BECAUSE THIS WAS SILENTLY READING AT MOST A THOUSAND SETS.
   *
   * PostgREST caps a select at 1,000 rows and reports nothing: no error, no
   * flag, just a short array that looks exactly like a smaller gym. Ninety
   * days currently holds more than that, so this query has been returning a
   * truncated slice of history and the progression engine has been drawing
   * stall verdicts from whichever clients happened to land inside the cap.
   * Partial history does not produce a cautious verdict, it produces a
   * confident wrong one -- a client whose last four sessions were cut off
   * reads as flat.
   *
   * Found while measuring outcomes for brief section 24, where the same cap
   * printed "1000 of 1000 sets completed (100%)" against a real 1,970 of
   * 1,973. The count check below is the part worth keeping: a truncated read
   * is indistinguishable from a small dataset unless something asserts the
   * total independently.
   */
  const workoutIds = Object.keys(dateOfWorkout)
  const setRows = await readAllRows<unknown>('logged sets', (from, to) =>
    db
      .from('workout_sets')
      .select('user_id, exercise_name, weight, reps, rir, workout_id, is_intensity_set')
      .eq('is_warmup', false)
      .in('workout_id', workoutIds)
      .order('id')
      .range(from, to)
  )

  const prescriptions = await fetchPrescriptions()
  const byUser = historyFromSets(setRows as never, dateOfWorkout)
  const out = new Map<string, StalledLift[]>()
  for (const [userId, history] of Object.entries(byUser)) {
    const perClient = prescriptions.get(userId) ?? {}
    const lifts = [
      ...stalledLifts({ history, prescriptions: perClient }),
      ...runawayLifts({ history, prescriptions: perClient }),
    ].sort((a, b) => signalRank(a.verdict) - signalRank(b.verdict) || a.daysSince - b.daysSince)
    if (lifts.length > 0) out.set(userId, lifts)
  }
  return out
}

/**
 * The rep range each client is actually prescribed, per exercise.
 *
 * Until now nothing loaded this and stalledLifts fell back to '8-10' for
 * every exercise in the gym, which quietly decides what "topped the range"
 * means for a client prescribed 12-15. The runaway signal cannot run on a
 * guess at all, so this exists for its sake and improves the two older
 * verdicts on the way.
 *
 * Three reads rather than a join, because program_exercises keys on
 * program_day_id and only program_days knows the program_id -- there is no
 * program_id on the exercise row, which cost an afternoon to discover once.
 */
async function fetchPrescriptions(): Promise<Map<string, Record<string, string>>> {
  const out = new Map<string, Record<string, string>>()

  const { data: assignments, error: assignmentsErr } = await db
    .from('program_assignments')
    .select('user_id, program_id, assigned_at')
    .is('ended_at', null)
    .order('assigned_at', { ascending: false })
  if (assignmentsErr) throw assignmentsErr
  const live = (assignments ?? []) as Array<{ user_id: string; program_id: string }>
  if (live.length === 0) return out

  // Newest first above, so the first one seen per client is their current one.
  const programOfUser = new Map<string, string>()
  for (const a of live) if (!programOfUser.has(a.user_id)) programOfUser.set(a.user_id, a.program_id)

  const programIds = Array.from(new Set(programOfUser.values()))
  const { data: days, error: daysErr } = await db.from('program_days').select('id, program_id').in('program_id', programIds)
  if (daysErr) throw daysErr
  const dayRows = (days ?? []) as Array<{ id: string; program_id: string }>
  if (dayRows.length === 0) return out

  const { data: exs, error: exsErr } = await db
    .from('program_exercises')
    .select('program_day_id, exercise_name, reps')
    .in('program_day_id', dayRows.map((d) => d.id))
  if (exsErr) throw exsErr
  const exRows = (exs ?? []) as Array<{ program_day_id: string; exercise_name: string; reps: string | null }>

  const programOfDay = new Map(dayRows.map((d) => [d.id, d.program_id]))
  const byProgram = new Map<string, Record<string, string>>()
  for (const e of exRows) {
    const programId = programOfDay.get(e.program_day_id)
    if (!programId || !e.reps) continue
    const rec = byProgram.get(programId) ?? {}
    // First prescription wins where an exercise appears on two days with
    // different ranges; a disagreement is a programming question, not
    // something to average into a figure nobody prescribed.
    if (!rec[e.exercise_name]) rec[e.exercise_name] = e.reps
    byProgram.set(programId, rec)
  }

  for (const [userId, programId] of Array.from(programOfUser)) {
    const rec = byProgram.get(programId)
    if (rec) out.set(userId, rec)
  }
  return out
}

/**
 * Nutrition target changes proposed by the weekly review and still waiting.
 *
 * The cron already queues these; the only coach-facing surface is a separate
 * Nutrition tab, so a proposal can sit for a week without anyone seeing it.
 */
export async function fetchPendingNutritionProposals(): Promise<Map<string, { created_at: string }>> {
  /* Through the route, which is the only way in: the table grants nothing to
     a signed-in browser. This asked it directly, and for a status that does
     not exist ('proposed', where the table says 'pending'), so the flag could
     never have shown. */
  const res = await fetch('/api/admin/nutrition-adjustment')
  if (!res.ok) throw new Error(`nutrition proposals: ${res.status}`)
  const { rows: data } = (await res.json()) as { rows?: Array<{ user_id: string; created_at: string }> }
  const out = new Map<string, { created_at: string }>()
  for (const r of (data ?? []) as Array<{ user_id: string; created_at: string }>) {
    // Oldest first, so the first seen per client is the longest wait.
    if (!out.has(r.user_id)) out.set(r.user_id, { created_at: r.created_at })
  }
  return out
}

export interface RecentWin {
  userId: string
  name: string
  exerciseName: string
  weight: number
  reps: number
  at: string
}

/**
 * Records set in the last week, newest first.
 *
 * Replaces the per-PR email to the coach, which fired on every weight record
 * across every client. A dashboard that only ever shows problems is one you
 * avoid opening; this is the column that makes it a place worth looking.
 */
export async function fetchRecentWins(days = 7, limit = 8): Promise<RecentWin[]> {
  const since = new Date(Date.now() - days * 86400000).toISOString()
  const { data, error } = await db
    .from('exercise_prs')
    .select('user_id, exercise_name, weight, reps, set_at')
    .gte('set_at', since)
    .order('set_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  const rows = (data ?? []) as Array<{
    user_id: string
    exercise_name: string
    weight: number
    reps: number
    set_at: string
  }>
  if (rows.length === 0) return []

  const { data: users, error: usersErr } = await db
    .from('users')
    .select('id, name')
    .in('id', Array.from(new Set(rows.map((r) => r.user_id))))
  if (usersErr) throw usersErr
  const nameOf = new Map(((users ?? []) as Array<{ id: string; name: string }>).map((u) => [u.id, u.name]))

  return rows.map((r) => ({
    userId: r.user_id,
    name: nameOf.get(r.user_id) ?? 'Unknown',
    exerciseName: r.exercise_name,
    weight: Number(r.weight),
    reps: Number(r.reps),
    at: r.set_at,
  }))
}

/**
 * Raw training history for building check-in and monthly briefs.
 *
 * One query pair for everyone rather than per client: the whole dataset is a
 * few hundred rows, and the check-ins screen already loads every client in a
 * single pass.
 */
export async function fetchBriefSource(days = 70): Promise<{
  sessionsByUser: Map<string, string[]>
  liftsByUser: Map<string, BriefSession[]>
}> {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
  const rows = await readAllRows<{ id: string; user_id: string; date: string | null; started_at: string }>(
    'workouts',
    (from, to) =>
      db.from('workouts').select('id, user_id, date, started_at').gte('date', since).order('id').range(from, to)
  )

  const sessionsByUser = new Map<string, string[]>()
  const dateOf: Record<string, string> = {}
  const userOf: Record<string, string> = {}
  for (const w of rows) {
    const d = w.date || w.started_at.slice(0, 10)
    dateOf[w.id] = d
    userOf[w.id] = w.user_id
    const list = sessionsByUser.get(w.user_id) ?? []
    list.push(d)
    sessionsByUser.set(w.user_id, list)
  }

  const liftsByUser = new Map<string, BriefSession[]>()
  if (rows.length > 0) {
    const workoutIds = rows.map((w) => w.id)
    const sets = await readAllRows<unknown>('logged sets', (from, to) =>
      db
        .from('workout_sets')
        .select('workout_id, exercise_name, weight, reps, is_intensity_set')
        .eq('is_warmup', false)
        .in('workout_id', workoutIds)
        .order('id')
        .range(from, to)
    )

    // Top set per exercise per session, which is what the brief compares.
    const best = new Map<string, BriefSession>()
    for (const s of sets as Array<{
      workout_id: string
      exercise_name: string
      weight: number | null
      reps: number | null
      is_intensity_set: boolean | null
    }>) {
      if (s.is_intensity_set) continue
      const w = Number(s.weight)
      const r = Number(s.reps)
      if (!Number.isFinite(w) || !Number.isFinite(r) || w <= 0 || r <= 0) continue
      const date = dateOf[s.workout_id]
      const user = userOf[s.workout_id]
      if (!date || !user) continue
      const key = `${user}|${date}|${s.exercise_name}`
      const cur = best.get(key)
      if (!cur || w > cur.topWeight) {
        best.set(key, { date, exerciseName: s.exercise_name, topWeight: w, topReps: r })
      }
    }
    best.forEach((lift, key) => {
      const user = key.split('|')[0]
      const list = liftsByUser.get(user) ?? []
      list.push(lift)
      liftsByUser.set(user, list)
    })
  }

  return { sessionsByUser, liftsByUser }
}

/**
 * Every subscription row, for the duplicate-billing check.
 *
 * Read-only and deliberately narrow: the three fields findDuplicates needs
 * and nothing else. No Stripe customer id, no period dates, nothing that
 * invites this into becoming a billing screen. Cancelling and refunding stay
 * in Stripe, with the coach.
 */
export async function fetchAllSubscriptions(): Promise<
  Array<{ user_id: string; status: string | null; stripe_subscription_id: string | null }>
> {
  const { data, error } = await db
    .from('subscriptions')
    .select('user_id, status, stripe_subscription_id')
  if (error) throw error
  return (data ?? []) as Array<{
    user_id: string
    status: string | null
    stripe_subscription_id: string | null
  }>
}

/**
 * The last fortnight of cron runs, for the staleness check on the dashboard.
 *
 * Narrow on purpose: enough to tell "ran today" from "has not run since
 * October", and nothing more. See lib/cron-health.ts.
 */
/**
 * Buy-button clicks and what became of them, for the dashboard card.
 *
 * Through the server for the same reason fetchCronRuns is: see the note there,
 * and app/api/admin/checkout-funnel/route.ts for why the judgement is not made
 * on this side of the wire.
 *
 * Throws on failure rather than returning an empty array. An empty array means
 * nobody clicked Buy, which is a real answer the card renders differently, and
 * a failed fetch must not be able to pose as it.
 */
export async function fetchCheckoutAttempts(
  days = 30
): Promise<CheckoutAttemptRow[]> {
  const res = await fetch(`/api/admin/checkout-funnel?days=${days}`)
  if (!res.ok) throw new Error(`checkout-funnel: ${res.status}`)
  const body = (await res.json()) as { attempts?: CheckoutAttemptRow[] }
  return body.attempts ?? []
}

/** One allowed alternative for a single ingredient, worked out server-side. */
export interface IngredientOption {
  ref: string
  label: string
  caloriesDelta: number
  proteinDelta: number
}

export interface MealPlanResponse {
  clientName: string
  targets: MacroTargets
  plan?: DayPlan
  summary?: string
  shopping?: ShoppingItem[]
  refusal?: Refusal
  /**
   * Alternatives per meal position, keyed by ingredient ref.
   *
   * Filtered against the client's allergies and diet before it left the server,
   * because the portal is never given those. An empty list means no safe
   * alternative, which is a real answer -- water has no substitute and a vegan's
   * chicken has nowhere to go.
   */
  ingredientOptions?: Array<Record<string, IngredientOption[]>>
}

/**
 * A day of meals for one client.
 *
 * A refusal comes back as a 200 with a reason, not an error, because for a
 * client on placeholder targets the refusal IS the answer -- see
 * lib/meal-plan.ts. Only a genuine failure throws.
 */
/**
 * Who can have a plan built, across every active client at once.
 *
 * Returns ids and booleans, nothing else. The names come from fetchClients,
 * which this portal already loads, and are joined on the page -- so a client's
 * targets and allergens are read on the server, answered there, and never
 * travel to the browser.
 */
export interface MealPlanReadinessResponse {
  rows: ReadinessRow[]
  counts: ReadinessCounts
}

export async function fetchMealPlanReadiness(): Promise<MealPlanReadinessResponse> {
  const res = await fetch('/api/admin/meal-plan/readiness')
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string }
    throw new Error(body.error ?? `meal-plan readiness: ${res.status}`)
  }
  return (await res.json()) as MealPlanReadinessResponse
}

export async function fetchMealPlan(userId: string, variant = 0): Promise<MealPlanResponse> {
  const res = await fetch(`/api/admin/meal-plan?userId=${encodeURIComponent(userId)}&variant=${variant}`)
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string }
    throw new Error(body.error ?? `meal-plan: ${res.status}`)
  }
  return (await res.json()) as MealPlanResponse
}

/**
 * Record a client's food preferences on their behalf.
 *
 * `asked` is not a formality -- the route refuses without it, because the only
 * thing this record is worth is that somebody actually asked. A client who
 * answered the form themselves comes back as a 409 and is not overwritten.
 */
export async function saveClientFoodPreferences(input: {
  userId: string
  eatingPattern: EatingPattern
  allergens: Allergen[]
  allergenNotes: string
  dislikes: string
}): Promise<void> {
  const res = await fetch('/api/admin/food-preferences', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, asked: true }),
  })
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string }
    throw new Error(body.error ?? `food-preferences: ${res.status}`)
  }
}

export async function fetchCronRuns(): Promise<Array<{ job: string; ran_at: string; ok: boolean | null }>> {
  /* Through the server, not straight at the table. `cron_runs` has RLS on
     with no policy, so this client reads zero rows no matter who is signed
     in — and zero rows is not 'no data' to cronHealth(), it is 'nothing has
     ever run'. The dashboard showed that red banner continuously while all
     three jobs ran on schedule. /api/admin/cron-runs does the read with the
     service key behind a trainer check; the RLS policy stays as it is. */
  const res = await fetch('/api/admin/cron-runs')
  if (!res.ok) throw new Error(`cron-runs: ${res.status}`)
  const body = (await res.json()) as { runs?: Array<{ job: string; ran_at: string; ok: boolean | null }> }
  return body.runs ?? []
}

/**
 * Every logged set for one client, newest session first.
 *
 * The table has 1,371 rows and no coach screen has ever displayed one. Two
 * functions read it — the stall detector and the brief builder — and both
 * reduce it to a verdict, so there was no way to open Monday and see what
 * somebody benched.
 *
 * Paginated: PostgREST caps a page at 1,000 rows whatever limit you ask for,
 * and a silent truncation here would quietly drop a client's earliest
 * sessions from the history.
 */
export async function fetchClientSessions(
  userId: string,
  limitWorkouts = 20
): Promise<CoachSession[]> {
  const { data: workouts, error: workoutsErr } = await db
    .from('workouts')
    .select('id, date, day_name, duration_seconds, started_at')
    .eq('user_id', userId)
    .order('started_at', { ascending: false })
    .limit(limitWorkouts)
  if (workoutsErr) throw workoutsErr

  const wRows = (workouts ?? []) as Array<{
    id: string
    date: string | null
    day_name: string | null
    duration_seconds: number | null
    started_at: string
  }>
  if (wRows.length === 0) return []

  const meta: Record<string, { date: string; dayName: string | null; durationSeconds: number | null }> = {}
  for (const w of wRows) {
    meta[w.id] = {
      date: w.date || w.started_at.slice(0, 10),
      dayName: w.day_name,
      durationSeconds: w.duration_seconds,
    }
  }

  const ids = wRows.map((w) => w.id)
  const sets = await readAllRows<Record<string, unknown>>('logged sets', (from, to) =>
    db
      .from('workout_sets')
      .select('workout_id, exercise_name, original_exercise_name, weight, reps, rir, set_number, is_intensity_set, completed')
      .eq('is_warmup', false)
      .in('workout_id', ids)
      .order('set_number', { ascending: true })
      .order('id')
      .range(from, to)
  )

  const rows = sets
    .filter((s) => s.completed !== false)
    .map((s) => ({
      workoutId: String(s.workout_id),
      date: meta[String(s.workout_id)]?.date ?? '',
      dayName: meta[String(s.workout_id)]?.dayName ?? null,
      durationSeconds: meta[String(s.workout_id)]?.durationSeconds ?? null,
      exerciseName: String(s.exercise_name),
      swappedFrom: s.original_exercise_name ? String(s.original_exercise_name) : null,
      weight: s.weight == null ? null : Number(s.weight),
      reps: s.reps == null ? null : Number(s.reps),
      rir: s.rir == null ? null : Number(s.rir),
      setNumber: Number(s.set_number) || 0,
      isIntensitySet: Boolean(s.is_intensity_set),
    }))
    .filter((r) => r.date)

  return buildSessions(rows)
}

/* ───────────────────────────── private coach notes ─────────────────────── */

export interface CoachNote {
  id: string
  user_id: string
  body: string
  pinned: boolean
  created_at: string
}

/** Pinned first, then newest. Trainer-only by RLS; the client never sees these. */
export async function fetchCoachNotes(userId: string): Promise<CoachNote[]> {
  const { data, error } = await db
    .from('coach_notes')
    .select('id, user_id, body, pinned, created_at')
    .eq('user_id', userId)
    .order('pinned', { ascending: false })
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as CoachNote[]
}

export async function addCoachNote(userId: string, body: string): Promise<CoachNote> {
  const text = body.trim()
  if (!text) throw new Error('A note needs something in it.')
  const { data, error } = await db
    .from('coach_notes')
    .insert({ user_id: userId, body: text })
    .select('id, user_id, body, pinned, created_at')
    .single()
  if (error) throw error
  return data as CoachNote
}

/**
 * Pin one note, unpinning the rest.
 *
 * At most one pinned note per client, enforced here rather than in the
 * schema: a partial unique index would turn "pin this one instead" into a
 * two-step write that can half-fail.
 */
export async function pinCoachNote(userId: string, noteId: string): Promise<void> {
  await db.from('coach_notes').update({ pinned: false }).eq('user_id', userId).eq('pinned', true)
  const { data, error } = await db
    .from('coach_notes')
    .update({ pinned: true, updated_at: new Date().toISOString() })
    .eq('id', noteId)
    .select('id')
  if (error) throw error
  // PostgREST reports an RLS-filtered update as a success with zero rows.
  if (!data || data.length === 0) throw new Error('Could not pin that note.')
}

export async function unpinCoachNote(noteId: string): Promise<void> {
  await db.from('coach_notes').update({ pinned: false }).eq('id', noteId)
}

export async function deleteCoachNote(noteId: string): Promise<void> {
  const { error } = await db.from('coach_notes').delete().eq('id', noteId)
  if (error) throw error
}
