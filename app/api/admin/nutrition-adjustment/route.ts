import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isTrainer, roleOf } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { applyAdjustment } from '@/lib/nutrition-evaluate'
import { calorieFloorFor, calculateBMR, deriveMacros, type FitnessGoal, type Sex } from '@/lib/nutrition-goals'
import {
  explainEmptyQueue,
  type ClientEvidence,
} from '@/lib/coach-nutrition-readiness'

export const runtime = 'nodejs'

/**
 * Coach-only: approve or reject a proposed nutrition adjustment.
 *
 * Anthony can approve as proposed, approve with a different calorie number, or
 * reject. Approving with an edit recalculates the macros rather than keeping
 * the engine's, so the numbers always agree with each other.
 *
 * The floor is re-checked here and not only in the engine. A hand-typed number
 * is exactly where an unsafe target would otherwise get in, and "the coach
 * asked for it" is not a reason to write a target below someone's BMR without
 * saying so.
 */
async function requireTrainer() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const role = roleOf(user)
  return isTrainer(user, role) ? user : null
}

/**
 * Pending proposals for the review queue.
 *
 * Served from here rather than read directly by the page, because
 * nutrition_adjustments has no RLS policies and no grants for `authenticated`
 * by design: every read goes through the service role behind a trainer check.
 */
export async function GET() {
  const trainer = await requireTrainer()
  if (!trainer) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any
  const { data, error } = await admin
    .from('nutrition_adjustments')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })

  if (error) {
    console.error('[admin/nutrition-adjustment] list failed', error)
    return NextResponse.json({ error: 'Failed to load' }, { status: 500 })
  }

  const rows = data ?? []
  const ids = Array.from(new Set<string>(rows.map((r: { user_id: string }) => r.user_id)))
  const { data: people } = ids.length
    ? await admin.from('users').select('id, name, email').in('id', ids)
    : { data: [] }
  const nameOf = new Map(
    (people ?? []).map((p: { id: string; name: string | null; email: string | null }) => [
      p.id,
      p.name || p.email || 'Client',
    ])
  )

  /*
   * WHY AN EMPTY QUEUE NEEDS ITS OWN ANSWER.
   *
   * The page used to tell Anthony "Clients on track never appear here" when
   * the queue was empty. Measured 29 Dec 2026: nutrition_adjustments has never
   * held a single row, because the engine needs four weigh-ins per client and
   * the whole database holds seven. The queue was empty because nothing could
   * reach it, and the screen read that as everybody doing well.
   *
   * So the queue is served with the roster's readiness beside it. Counted here
   * rather than on the page because body_metrics and users are read through
   * the service role; lib/coach-nutrition-readiness.ts does the judging.
   */
  /* The macro columns ride along with the readiness read rather than taking a
     second round trip: the coach override needs exactly this roster, and the
     whole point of serving it here is that the page below has no service-role
     access of its own. */
  const { data: roster, error: rosterErr } = await admin
    .from('users')
    .select(
      'id, name, email, daily_cal_target, custom_cal_target, protein_target, carb_target, fat_target, custom_protein_target, custom_carb_target, custom_fat_target'
    )
  if (rosterErr) return NextResponse.json({ error: 'Failed to load' }, { status: 500 })
  const rosterIds = (roster ?? []).map((u: { id: string }) => u.id)

  const { data: metrics, error: metricsErr } = rosterIds.length
    ? await admin
        .from('body_metrics')
        .select('user_id, recorded_on, weight_lb')
        .in('user_id', rosterIds)
        .not('weight_lb', 'is', null)
    : { data: [], error: null }
  if (metricsErr) return NextResponse.json({ error: 'Failed to load' }, { status: 500 })

  const weighByUser = new Map<string, string[]>()
  for (const m of (metrics ?? []) as { user_id: string; recorded_on: string }[]) {
    const list = weighByUser.get(m.user_id) ?? []
    list.push(m.recorded_on)
    weighByUser.set(m.user_id, list)
  }

  const evidence: ClientEvidence[] = (roster ?? []).map(
    (u: { id: string; daily_cal_target: number | null; custom_cal_target: number | null }) => {
      const dates = (weighByUser.get(u.id) ?? []).slice().sort()
      const spanDays =
        dates.length >= 2
          ? Math.round((Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 86400000)
          : 0
      return {
        weighIns: dates.length,
        weighInSpanDays: spanDays,
        /* Not read here: check_ins has no bearing on whether the engine can
           form a view, only on how much colour the proposal carries. */
        checkIns: 0,
        substantialLogDays: 0,
        hasTarget: (u.custom_cal_target ?? u.daily_cal_target) != null,
      }
    }
  )

  /*
   * THE OVERRIDE PANEL'S DATA.
   *
   * CoachNutritionOverride was built with the nutrition goals system and
   * rendered nowhere for three months -- the component, its API route and its
   * eight database columns all existed and nothing imported it. It is served
   * from here because it belongs beside the readiness panel: when the weekly
   * review cannot run for anybody, setting a client's targets by hand is the
   * only thing left that actually changes their numbers.
   *
   * Only clients who HAVE a calculated target appear. Overriding a target that
   * was never worked out would write a number with nothing behind it, and the
   * panel exists to adjust a figure, not to invent one.
   */
  const clients = (roster ?? [])
    .filter(
      (u: { daily_cal_target: number | null }) =>
        u.daily_cal_target != null && u.daily_cal_target > 0
    )
    .map(
      (u: {
        id: string
        name: string | null
        email: string | null
        daily_cal_target: number | null
        protein_target: number | null
        carb_target: number | null
        fat_target: number | null
        custom_cal_target: number | null
        custom_protein_target: number | null
        custom_carb_target: number | null
        custom_fat_target: number | null
      }) => ({
        id: u.id,
        name: u.name || u.email || 'Client',
        current: {
          calories: u.daily_cal_target ?? 0,
          protein: u.protein_target ?? 0,
          carbs: u.carb_target ?? 0,
          fats: u.fat_target ?? 0,
        },
        custom: {
          calories: u.custom_cal_target,
          protein: u.custom_protein_target,
          carbs: u.custom_carb_target,
          fats: u.custom_fat_target,
        },
      })
    )
    .sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name))

  return NextResponse.json({
    rows: rows.map((r: { user_id: string }) => ({ ...r, client_name: nameOf.get(r.user_id) ?? 'Client' })),
    readiness: explainEmptyQueue(evidence),
    clients,
  })
}

export async function POST(request: Request) {
  try {
    const trainer = await requireTrainer()
    if (!trainer) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = (await request.json()) as {
      id: string
      action: 'approve' | 'reject'
      calories?: number
    }
    if (!body.id || !['approve', 'reject'].includes(body.action)) {
      return NextResponse.json({ error: 'Missing id or action' }, { status: 400 })
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = createAdminClient() as any

    const { data: adj } = await admin
      .from('nutrition_adjustments')
      .select('*')
      .eq('id', body.id)
      .maybeSingle()

    if (!adj) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    if (adj.status !== 'pending') {
      return NextResponse.json({ error: `Already ${adj.status}` }, { status: 409 })
    }

    const { data: coachRow } = await admin
      .from('users')
      .select('id')
      .eq('auth_id', trainer.id)
      .maybeSingle()

    if (body.action === 'reject') {
      const { error: rejectErr } = await admin
        .from('nutrition_adjustments')
        .update({
          status: 'rejected',
          decided_by: coachRow?.id ?? null,
          decided_at: new Date().toISOString(),
        })
        .eq('id', body.id)
      if (rejectErr) throw rejectErr
      return NextResponse.json({ ok: true, status: 'rejected' })
    }

    // --- Approve ---
    const { data: client } = await admin
      .from('users')
      .select('current_weight, goal_weight, height, age, sex, nutrition_goal')
      .eq('id', adj.user_id)
      .maybeSingle()

    if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 })

    let calories = Number(body.calories ?? adj.new_cal)
    const edited = body.calories !== undefined && Number(body.calories) !== Number(adj.new_cal)

    if (!Number.isFinite(calories) || calories <= 0) {
      return NextResponse.json({ error: 'Invalid calorie target' }, { status: 422 })
    }

    const bmr = calculateBMR(
      Number(client.current_weight),
      Number(client.height),
      Number(client.age),
      client.sex as Sex
    )
    const floor = calorieFloorFor(client.sex as Sex, bmr)
    let floored = false
    if (calories < floor) {
      calories = Math.ceil(floor / 25) * 25
      floored = true
    }

    const macros = deriveMacros(
      calories,
      Number(client.current_weight),
      Number(client.goal_weight),
      client.nutrition_goal as FitnessGoal
    )

    await applyAdjustment(
      admin,
      adj.user_id,
      {
        verdict: adj.verdict,
        newCalories: calories,
        newProtein: macros.proteinGrams,
        newCarbs: macros.carbGrams,
        newFats: macros.fatGrams,
        reason: adj.reason,
        evidence: { ...(adj.evidence ?? {}), approvedBy: 'coach', coachEdited: edited, floored },
      },
      'coach',
      coachRow?.id
    )

    const { error: approveErr } = await admin
      .from('nutrition_adjustments')
      .update({
        status: 'approved',
        new_cal: calories,
        new_protein: macros.proteinGrams,
        new_carbs: macros.carbGrams,
        new_fats: macros.fatGrams,
        coach_edited: edited,
        decided_by: coachRow?.id ?? null,
        decided_at: new Date().toISOString(),
      })
      .eq('id', body.id)
    if (approveErr) throw approveErr

    return NextResponse.json({ ok: true, status: 'approved', calories, floored })
  } catch (err) {
    console.error('[admin/nutrition-adjustment] error', err)
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
