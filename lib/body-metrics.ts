import { supabase } from '@/lib/supabase'
import { localDate } from '@/lib/dates'
import { implausibleWeight } from '@/lib/weight-plausibility'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

/**
 * Bodyweight, measurements and progress photos over time.
 *
 * Weight used to live on users.current_weight, a single column that was
 * overwritten on every update — so no trend existed for either the client or
 * the coach to look at. These rows are the history.
 */
export interface BodyMetric {
  id: string
  user_id: string
  recorded_on: string
  weight_lb: number | null
  waist_in: number | null
  hips_in: number | null
  chest_in: number | null
  arm_in: number | null
  thigh_in: number | null
  photo_front_url: string | null
  photo_side_url: string | null
  photo_back_url: string | null
  notes: string | null
  created_at: string
}

export type BodyMetricInput = Partial<
  Pick<
    BodyMetric,
    | 'weight_lb'
    | 'waist_in'
    | 'hips_in'
    | 'chest_in'
    | 'arm_in'
    | 'thigh_in'
    | 'photo_front_url'
    | 'photo_side_url'
    | 'photo_back_url'
    | 'notes'
  >
> & { recorded_on?: string }

/** Newest first. */
/**
 * Days since this client last took a progress photo, or null if never.
 *
 * Its own query rather than a scan of the recent metrics the dashboard
 * already holds: that list is capped at five entries, so someone who logs
 * their weight weekly and photographed themselves two months ago would look
 * like they had never taken one — and be told to "take a starting photo"
 * when they have a set already.
 */
export async function daysSinceLastPhoto(userId: string): Promise<number | null> {
  const { data } = await db
    .from('body_metrics')
    .select('recorded_on, photo_front_url, photo_side_url, photo_back_url')
    .eq('user_id', userId)
    .or('photo_front_url.not.is.null,photo_side_url.not.is.null,photo_back_url.not.is.null')
    .order('recorded_on', { ascending: false })
    .limit(1)
  const row = (data ?? [])[0] as { recorded_on: string } | undefined
  if (!row?.recorded_on) return null
  const t = Date.parse(`${row.recorded_on}T00:00:00`)
  if (Number.isNaN(t)) return null
  return Math.max(0, Math.floor((Date.now() - t) / 86400000))
}

export async function fetchBodyMetrics(userId: string, limit = 60): Promise<BodyMetric[]> {
  const { data, error } = await db
    .from('body_metrics')
    .select('*')
    .eq('user_id', userId)
    .order('recorded_on', { ascending: false })
    .limit(limit)
  if (error) throw error
  return (data ?? []) as BodyMetric[]
}

/**
 * One row per client per day, so logging twice in a day corrects the entry
 * rather than creating a second conflicting one.
 */
/**
 * The most recent bodyweight on record, or null.
 *
 * Used to spot a client typing their own weight into a load field — an
 * Inverted Row logged at 160 lb, a glute bridge at 175 — and to say "add a
 * rep" instead of "add 5 lb" on a movement the body loads.
 *
 * That guard has never once fired. It read `onboarding.answers.currentWeight`
 * and Blueprint clients never fill in onboarding, so the weight was always
 * null and the check always declined. One client is currently being told to
 * put another 5 lb on a Butt Lift (Bridge) he logs at his own bodyweight.
 *
 * This reads the weigh-in instead, which the end of a workout now asks for.
 */
export async function latestBodyWeight(userId: string): Promise<number | null> {
  const { data } = await db
    .from('body_metrics')
    .select('weight_lb')
    .eq('user_id', userId)
    .not('weight_lb', 'is', null)
    .order('recorded_on', { ascending: false })
    .limit(1)
    .maybeSingle()
  const w = Number((data as { weight_lb?: number | null } | null)?.weight_lb)
  return Number.isFinite(w) && w > 0 ? w : null
}

/**
 * Recording a weigh-in FROM THE SERVER lives in lib/weigh-ins.ts, not here.
 *
 * This module opens with a browser Supabase client built at import time,
 * because everything else in it is called from a React component. An API
 * route reaching one function here would pull that client into the server
 * bundle, so the server-side path has its own module with no client import.
 * That file also carries the reason it exists: the nutrition routes wrote
 * users.current_weight and never a body_metrics row, so the adjustment engine
 * could not see a single weight any client had entered.
 */

export async function saveBodyMetric(userId: string, input: BodyMetricInput): Promise<BodyMetric> {
  /* Defence in depth, the same shape upsertPR uses for personal records: the
     form checks this too, but this is a path to the table, so the rule is
     enforced where the write happens and not only where the input is drawn.
     The weekly check-in wrote a bare Number() here for months. */
  if (input.weight_lb != null) {
    const why = implausibleWeight(input.weight_lb)
    if (why) throw new Error(why)
  }
  const recorded_on = input.recorded_on ?? localDate()
  const { data, error } = await db
    .from('body_metrics')
    .upsert({ ...input, user_id: userId, recorded_on }, { onConflict: 'user_id,recorded_on' })
    .select('*')
    .single()
  if (error) throw error
  return data as BodyMetric
}

export interface WeightTrend {
  latest: number | null
  previous: number | null
  /** Positive means heavier than the comparison point. */
  changeLb: number | null
  /** Change over the last 28 days, the window a coach actually acts on. */
  change28dLb: number | null
  points: Array<{ date: string; weight: number }>
}

/**
 * Weight movement for the client's own view and the coach's review screen.
 * A single weigh-in is noisy, so the 28-day figure is what decisions should
 * hang on, not the week-to-week difference.
 */
export function weightTrend(rows: BodyMetric[]): WeightTrend {
  const weighed = rows
    .filter((r) => r.weight_lb != null)
    .map((r) => ({ date: r.recorded_on, weight: Number(r.weight_lb) }))
  if (weighed.length === 0) {
    return { latest: null, previous: null, changeLb: null, change28dLb: null, points: [] }
  }
  // fetch returns newest first
  const latest = weighed[0]
  const previous = weighed[1] ?? null

  const cutoff = new Date(latest.date)
  cutoff.setDate(cutoff.getDate() - 28)
  const older = weighed.find((w) => new Date(w.date) <= cutoff) ?? weighed[weighed.length - 1]

  return {
    latest: latest.weight,
    previous: previous ? previous.weight : null,
    changeLb: previous ? Math.round((latest.weight - previous.weight) * 10) / 10 : null,
    change28dLb:
      older && older.date !== latest.date
        ? Math.round((latest.weight - older.weight) * 10) / 10
        : null,
    points: [...weighed].reverse(),
  }
}

export type PhotoPose = 'front' | 'side' | 'back'

const BUCKET = 'progress-photos'

/**
 * Uploads a progress photo and returns its storage path.
 *
 * The bucket is private and keyed by {users.id}/..., which is what the storage
 * policies check — a client can only ever write into their own folder. The
 * path, not a URL, is what gets stored on the row: a public URL to a photo of
 * someone's body should not exist, so display goes through a short-lived
 * signed URL instead.
 */
export async function uploadProgressPhoto(
  userId: string,
  recordedOn: string,
  pose: PhotoPose,
  file: File
): Promise<string> {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase()
  const path = `${userId}/${recordedOn}-${pose}.${ext}`
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    upsert: true,
    contentType: file.type || undefined,
  })
  if (error) throw error
  return path
}

/** Short-lived read URL. Null when there is no photo or the sign fails. */
export async function signedPhotoUrl(path: string | null, seconds = 3600): Promise<string | null> {
  if (!path) return null
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, seconds)
  if (error) return null
  return data?.signedUrl ?? null
}

export async function deleteProgressPhoto(path: string): Promise<void> {
  const { error } = await supabase.storage.from(BUCKET).remove([path])
  if (error) throw error
}
