import { readAllRows, readOrThrow } from '@/lib/read-rows'
import type { Tier } from '@/lib/stripe/catalog'
import { isCoached } from '@/lib/tiers'
import { NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/cron-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendReminder, type ReminderOutcome } from '@/lib/notify-client'
import {
  dueReminder,
  localDateFor,
  localHourFor,
  DEFAULT_PREFS,
  type ClientSnapshot,
  type ReminderPrefs,
} from '@/lib/reminders'
import { rotationState } from '@/lib/rotation'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * The first scheduled job in this app that speaks to a CLIENT.
 *
 * Every other cron writes to the database or emails the coach. Seven of eleven
 * clients are drifting — four have never started, three last trained between
 * 21 and 51 days ago — and not one has ever received a message from the app,
 * because nothing could send one.
 *
 * Runs hourly and sends to whoever is at their chosen local hour, so a client
 * five timezones away is nudged at six in the evening rather than at two in
 * the afternoon. Most hours send nothing, which is the intended behaviour
 * rather than a sign it is broken.
 *
 * `?dry=1` decides everything and sends nothing.
 */
export async function GET(request: Request) {
  try {
    return await run(request)
  } catch (err) {
    /* A read failed three times. Guessing from half the facts is how somebody
       who trained yesterday gets told they have gone quiet, so nothing goes
       out, and the next hourly run tries again. */
    console.error('[cron/reminders] stopped:', err)
    if (new URL(request.url).searchParams.get('dry') !== '1') {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const admin = createAdminClient() as any
        await admin.from('cron_runs').insert({ job: 'reminders', summary: `stopped, nothing sent: ${String(err)}`, ok: false })
      } catch {
        // The error is already logged.
      }
    }
    return NextResponse.json({ ok: false, error: 'Could not read everything needed' }, { status: 500 })
  }
}

async function run(request: Request) {
  /* One door, in lib/cron-auth. Every route used to carry its own copy of
     this, and every copy fell back to the x-vercel-cron header when
     CRON_SECRET was unset - which is how production actually stood, so all
     four were reachable by anyone who sent that header. */
  const auth = authoriseCron({
    secret: process.env.CRON_SECRET,
    authorization: request.headers.get('authorization'),
  })
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const url = new URL(request.url)
  const dryRun = url.searchParams.get('dry') === '1'

  // `?dry=1&hour=N` answers "who would this send to at 6pm" without waiting
  // until 6pm. Dry run only, so it can never cause a real send at the wrong
  // time. Without it the only way to check this job was to be awake when it
  // ran, which is how it went months without anyone noticing it sent nothing.
  const now = new Date()
  const hourOverride = dryRun ? Number(url.searchParams.get('hour')) : NaN
  if (Number.isInteger(hourOverride) && hourOverride >= 0 && hourOverride <= 23) {
    now.setUTCHours(now.getUTCHours() + (hourOverride - Number(
      new Intl.DateTimeFormat('en-GB', { timeZone: 'America/New_York', hour: '2-digit', hour12: false }).format(now)
    ) % 24))
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any

  type Page = [number, number]
  const [users, apps, prefRows, checkIns, assignments] = await Promise.all([
    readAllRows('clients', (...r: Page) => admin.from('users').select('id, name, status, timezone, created_at').order('id').range(...r)),
    readAllRows('plans', (...r: Page) =>
      admin.from('applications').select('user_id, tier').order('created_at', { ascending: false }).order('id').range(...r)
    ),
    // One row per client, and somebody who opted out must never be missed.
    readAllRows('reminder settings', (...r: Page) => admin.from('notification_prefs').select('*').order('user_id').range(...r)),
    readAllRows('check-ins', (...r: Page) => admin.from('check_ins').select('user_id, week_of').order('id').range(...r)),
    readAllRows('programs', (...r: Page) =>
      admin
        .from('program_assignments')
        .select('user_id, training_days, assigned_at')
        .is('ended_at', null)
        .order('assigned_at', { ascending: false })
        .order('id')
        .range(...r)
    ),
  ])

  const active = ((users ?? []) as Array<{ id: string; status: string; timezone: string | null; created_at: string }>)
    .filter((u) => u.status === 'active')
  if (active.length === 0) {
    return NextResponse.json({ ok: true, considered: 0, sent: 0 })
  }

  const tierOf: Record<string, string> = {}
  for (const a of (apps ?? []) as Array<{ user_id: string; tier: string }>) {
    // Rows arrive newest first, so the first seen per client is current.
    if (!(a.user_id in tierOf)) tierOf[a.user_id] = a.tier
  }

  const prefsOf: Record<string, ReminderPrefs> = {}
  for (const p of (prefRows ?? []) as Array<ReminderPrefs & { user_id: string }>) {
    prefsOf[p.user_id] = { training: p.training, check_ins: p.check_ins, progress: p.progress, send_hour: p.send_hour }
  }

  const trainingDaysOf: Record<string, number[] | null> = {}
  for (const a of (assignments ?? []) as Array<{ user_id: string; training_days: number[] | null }>) {
    // Newest first, so the first seen per client is their current program.
    if (!(a.user_id in trainingDaysOf)) trainingDaysOf[a.user_id] = a.training_days ?? null
  }

  const weeksOf: Record<string, string[]> = {}
  for (const c of (checkIns ?? []) as Array<{ user_id: string; week_of: string }>) {
    ;(weeksOf[c.user_id] ??= []).push(c.week_of)
  }

  // Last logged workout per client, counting only sessions they actually
  // logged against — an opened-and-abandoned session is not training, and
  // treating it as such would silence the nudge for someone who needs it.
  //
  // The database does that test. Fetching every set to do it here hit the
  // 1,000-row limit after about sixty sessions; see lib/read-rows.ts.
  const workoutRows = await readAllRows<{ user_id: string; date: string | null; started_at: string }>(
    'workouts',
    (from, to) =>
      admin
        .from('workouts')
        .select('id, user_id, date, started_at, workout_sets!inner(id)')
        .not('ended_at', 'is', null)
        .order('started_at', { ascending: false })
        .order('id')
        .limit(1, { foreignTable: 'workout_sets' })
        .range(from, to)
  )

  const lastWorkout: Record<string, string> = {}
  // Sessions in the last 7 days and the 7 before that, for the weekly
  // summary's comparison — which is the only thing that makes it worth
  // sending at all.
  const sessionCounts: Record<string, { now: number; before: number }> = {}
  const dayAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)
  const weekAgo = dayAgo(7)
  const fortnightAgo = dayAgo(14)

  for (const w of workoutRows) {
    const d = w.date || w.started_at.slice(0, 10)
    if (!lastWorkout[w.user_id] || d > lastWorkout[w.user_id]) lastWorkout[w.user_id] = d
    const c = (sessionCounts[w.user_id] ??= { now: 0, before: 0 })
    if (d >= weekAgo) c.now++
    else if (d >= fortnightAgo) c.before++
  }

  const results: Array<{ user: string; kind: string; outcome: ReminderOutcome | 'would_send' }> = []
  let considered = 0

  for (const u of active) {
    const prefs = prefsOf[u.id] ?? DEFAULT_PREFS
    // At or after their hour, not exactly on it.
    //
    // An equality test means one specific hour a day is the only moment a
    // reminder can go out, so a run that is late, retried, or scheduled daily
    // rather than hourly reaches nobody at all. Vercel only guarantees an
    // approximate time, and on the Hobby plan a cron runs once a day at an
    // hour it chooses — against `!==` that is a system that almost never
    // fires. Sending at or after their hour works on either plan.
    //
    // Nobody gets two: sendReminder claims the occurrence key in
    // notifications_sent before it sends, so a later run the same day finds
    // the claim taken and stops.
    if (localHourFor(u.timezone, now) < prefs.send_hour) continue
    considered++

    const tier = tierOf[u.id]
    const snapshot: ClientSnapshot = {
      userId: u.id,
      /* isCoached, not a typed-out list. The list omitted momentum, which
         sells a weekly written check-in answered within 72 hours -- so a
         paying Momentum client counted as self-guided here and was skipped
         wherever coaching is handled. isCoached's own comment predicted
         exactly this and named this file; the function was written and the
         typed list was left behind. */
      coached: isCoached(tier as Tier),
      lastWorkoutDate: lastWorkout[u.id] ?? null,
      hasProgram: u.id in trainingDaysOf,
      signedUpAt: u.created_at,
      checkInWeeks: weeksOf[u.id] ?? [],
      trainingDays: trainingDaysOf[u.id] ?? null,
      sessionsThisWeek: sessionCounts[u.id]?.now ?? 0,
      sessionsLastWeek: sessionCounts[u.id]?.before ?? 0,
      prefs,
    }

    const due = dueReminder(snapshot, localDateFor(u.timezone, now))
    if (!due) continue

    if (dryRun) {
      results.push({ user: u.id.slice(0, 8), kind: due.kind, outcome: 'would_send' })
      continue
    }

    // What they are coming back to, so the message names a session rather than
    // saying "a workout". Best-effort: a nudge without it is still worth more
    // than no nudge.
    let nextSession: string | null = null
    let lastLift: { exercise: string; weight: number; reps: number } | null = null
    try {
      const context = await sessionContext(admin, u.id, due.kind === 'quiet_7d')
      nextSession = context.nextSession
      lastLift = context.lastLift
    } catch {
      // Carry on without it.
    }

    const outcome = await sendReminder({
      userId: u.id,
      kind: due.kind,
      occurrenceKey: due.occurrenceKey,
      daysQuiet: due.daysQuiet,
      nextSession,
      lastLift,
      sessionsThisWeek: sessionCounts[u.id]?.now ?? 0,
      sessionsLastWeek: sessionCounts[u.id]?.before ?? 0,
    })
    results.push({ user: u.id.slice(0, 8), kind: due.kind, outcome })
  }

  /* Name every outcome, so this line cannot read the same whether the job
     worked or reached nobody. close-workouts already does this -- it writes
     ok: closed === rows.length rather than a flat true -- and this is the
     same idea: ok is earned, not assumed. */
  const tally = { sent: 0, already_sent: 0, no_email: 0, failed: 0, would_send: 0 }
  for (const r of results) tally[r.outcome]++
  const parts = [considered + ' at their hour', tally.sent + ' sent']
  if (tally.already_sent) parts.push(tally.already_sent + ' already had one today')
  if (tally.no_email) parts.push(tally.no_email + ' with no email address')
  if (tally.failed) parts.push(tally.failed + ' FAILED to send')
  if (tally.would_send) parts.push(tally.would_send + ' would be sent')
  const summary = parts.join(', ')
  /* A client with no address is a real problem that nobody can see from the
     app, so it counts against the run too, not just a hard failure. */
  const ranClean = tally.failed === 0 && tally.no_email === 0
  if (!dryRun) {
    try {
      await admin.from('cron_runs').insert({ job: 'reminders', summary, ok: ranClean })
    } catch {
      // The log is for us; never fail a run over it.
    }
  }

  return NextResponse.json({ ok: ranClean, dryRun, considered, summary, results })
}

/**
 * The next session's name and their best set last time out.
 *
 * Reuses the rotation engine so the name in the email is the same one the
 * dashboard will show them when they open it.
 */
async function sessionContext(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  userId: string,
  wantLift: boolean
): Promise<{ nextSession: string | null; lastLift: { exercise: string; weight: number; reps: number } | null }> {
  const short = (n: string) => n.replace(/^day\s*\d+\s*[—–-]\s*/i, '').trim() || n

  const assignment = await readOrThrow<any>('program', () =>
      admin
      .from('program_assignments')
      .select('program_id')
      .eq('user_id', userId)
      .is('ended_at', null)
      .order('assigned_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    )

  let nextSession: string | null = null
  if (assignment?.program_id) {
    const days = await readOrThrow<any>('program days', () =>
      admin
        .from('program_days')
        .select('id, day_index, name')
        .eq('program_id', assignment.program_id)
        .order('day_index', { ascending: true })
    )
    const dayRows = (days ?? []) as Array<{ id: string; name: string }>

    if (dayRows.length) {
      const exCounts = await readOrThrow<any>('exercises', () =>
      admin
          .from('program_exercises')
          .select('program_day_id')
          .in('program_day_id', dayRows.map((d) => d.id))
    )
      const counts: Record<string, number> = {}
      for (const e of (exCounts ?? []) as Array<{ program_day_id: string }>) {
        counts[e.program_day_id] = (counts[e.program_day_id] ?? 0) + 1
      }

      const trained = await readOrThrow<any>('workouts', () =>
      admin
          .from('workouts')
          .select('day_name, ended_at')
          .eq('user_id', userId)
          .not('ended_at', 'is', null)
          .not('day_name', 'is', null)
          .order('ended_at', { ascending: false })
          .limit(60)
    )

      const state = rotationState(
        dayRows.map((d) => short(d.name)),
        dayRows.map((d) => (counts[d.id] ?? 0) > 0),
        ((trained ?? []) as Array<{ day_name: string; ended_at: string }>).map((w) => ({
          dayName: w.day_name,
          at: w.ended_at,
        }))
      )
      if (state.todayIndex >= 0) nextSession = short(dayRows[state.todayIndex].name)
    }
  }

  let lastLift: { exercise: string; weight: number; reps: number } | null = null
  if (wantLift) {
    const recent = await readOrThrow<any>('last workout', () =>
      admin
        .from('workouts')
        .select('id')
        .eq('user_id', userId)
        .not('ended_at', 'is', null)
        .order('started_at', { ascending: false })
        .limit(1)
        .maybeSingle()
    )
    if (recent?.id) {
      const rows = await readOrThrow<any>('last sets', () =>
      admin
          .from('workout_sets')
          .select('exercise_name, weight, reps')
          .eq('workout_id', recent.id)
          .eq('is_intensity_set', false)
          .not('weight', 'is', null)
          .not('reps', 'is', null)
    )
      const best = ((rows ?? []) as Array<{ exercise_name: string; weight: number; reps: number }>)
        .filter((r) => Number(r.weight) > 0 && Number(r.reps) > 0)
        .sort((a, b) => Number(b.weight) - Number(a.weight))[0]
      if (best) {
        lastLift = { exercise: best.exercise_name, weight: Number(best.weight), reps: Number(best.reps) }
      }
    }
  }

  return { nextSession, lastLift }
}
