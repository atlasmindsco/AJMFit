/**
 * Reading and writing the daily readiness answers.
 *
 * Split from lib/readiness.ts on purpose: that file is the arithmetic and
 * imports nothing, so a verifier can exercise it with made-up numbers. This
 * one touches the database and cannot be exercised that way.
 */
import { supabase } from '@/lib/supabase'
import { localDate } from '@/lib/dates'
import { hasAnyAnswer, type ReadinessInput } from '@/lib/readiness'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

export interface StoredReadiness extends ReadinessInput {
  date: string
  answeredAt: string | null
  painNote: string | null
}

interface Row {
  date: string
  readiness_sleep_hours: number | string | null
  readiness_sleep_quality: number | null
  readiness_energy: number | null
  readiness_soreness: number | null
  readiness_stress: number | null
  readiness_motivation: number | null
  readiness_pain: boolean | null
  readiness_pain_note: string | null
  readiness_at: string | null
}

/* numeric(3,1) arrives from PostgREST as a string. Number('') is 0, which
   would read as "slept no hours", so empty is treated as absent. */
const num = (v: number | string | null): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const toReadiness = (r: Row): StoredReadiness => ({
  date: r.date,
  sleepHours: num(r.readiness_sleep_hours),
  sleepQuality: r.readiness_sleep_quality,
  energy: r.readiness_energy,
  soreness: r.readiness_soreness,
  stress: r.readiness_stress,
  motivation: r.readiness_motivation,
  pain: r.readiness_pain,
  painNote: r.readiness_pain_note,
  answeredAt: r.readiness_at,
})

const COLS =
  'date, readiness_sleep_hours, readiness_sleep_quality, readiness_energy, readiness_soreness, readiness_stress, readiness_motivation, readiness_pain, readiness_pain_note, readiness_at'

/** Today's answers, or null if the day has no row yet. */
export async function fetchTodaysReadiness(
  userId: string,
  date: string = localDate(),
): Promise<StoredReadiness | null> {
  const { data, error } = await db
    .from('daily_logs')
    .select(COLS)
    .eq('user_id', userId)
    .eq('date', date)
    .maybeSingle()
  if (error) throw error
  if (!data) return null
  const r = toReadiness(data as Row)
  /* A row exists for every day somebody logged water, so the row existing
     does not mean readiness was answered. readiness_at is what says that. */
  return r.answeredAt ? r : null
}

/** The week's answers, oldest first, for the weekly report. */
export async function fetchReadinessBetween(
  userId: string,
  fromDate: string,
  toDate: string,
): Promise<StoredReadiness[]> {
  const { data, error } = await db
    .from('daily_logs')
    .select(COLS)
    .eq('user_id', userId)
    .gte('date', fromDate)
    .lte('date', toDate)
    .order('date', { ascending: true })
  if (error) throw error
  return ((data ?? []) as Row[]).map(toReadiness).filter((r) => r.answeredAt)
}

/**
 * Save today's answers onto the day's row, creating it if needed.
 *
 * Upsert on (user_id, date) so that answering twice in a day corrects the
 * answer rather than making a second row -- and so that a day which already
 * has water on it keeps the water.
 */
export async function saveReadiness(
  userId: string,
  input: ReadinessInput & { painNote?: string | null },
  date: string = localDate(),
): Promise<void> {
  /*
   * NOTHING ANSWERED, NOTHING RECORDED.
   *
   * readiness_at used to be stamped unconditionally, so submitting an
   * untouched form wrote "answered at 14:22" against five null scales. Three
   * such rows existed on 28 December 2026. The screen now disables its button
   * too, but the screen is one layer and this is the layer that writes, so
   * the refusal lives here as well.
   */
  if (!hasAnyAnswer(input)) return

  const { error } = await db.from('daily_logs').upsert(
    {
      user_id: userId,
      date,
      readiness_sleep_hours: input.sleepHours,
      readiness_sleep_quality: input.sleepQuality,
      readiness_energy: input.energy,
      readiness_soreness: input.soreness,
      readiness_stress: input.stress,
      readiness_motivation: input.motivation,
      readiness_pain: input.pain,
      readiness_pain_note: input.painNote ?? null,
      readiness_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,date' },
  )
  if (error) throw error
}
