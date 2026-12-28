'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { getCurrentUserId } from '@/lib/current-user'
import EmptyState from '@/components/ui/EmptyState'
import {
  fetchPRs,
  fetchWorkoutDetail,
  fetchWorkoutHistory,
  fetchWeekStreak,
  type PRRow,
  type WorkoutDetailRow,
  type WorkoutHistoryRow,
} from '@/lib/workout'
import WorkoutDetailSheet from '@/components/studio/WorkoutDetailSheet'
import { milestones, type Milestone } from '@/lib/milestones'
import { formatRecord } from '@/lib/records'
import { measureOf } from '@/lib/record-measures'
import ProgressPhotos from '@/components/studio/ProgressPhotos'
import WeeklyReport from '@/components/studio/WeeklyReport'
import { buildWeeklyReport, nextWeekPriority, type ReportSection } from '@/lib/weekly-report'
import { loadWeeklyReportInput } from '@/lib/weekly-report-store'
import { fetchScheduledPerWeek } from '@/lib/scheduled-training'
import { fetchMyProfile } from '@/lib/community'
import { shareNewAchievements } from '@/lib/achievements-store'
import { weekOf } from '@/lib/check-ins'
import {
  fetchBodyMetrics,
  saveBodyMetric,
  weightTrend,
  type BodyMetric,
} from '@/lib/body-metrics'

const inputCls =
  'min-h-tap w-full px-3 py-3 rounded-control bg-white/[0.04] border border-white/[0.08] text-white text-base font-body text-center placeholder:text-ink-4 focus:outline-none focus:border-brand-blueink transition-colors duration-200 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none'

const labelCls = 'text-ink-4 text-caption font-display font-bold uppercase tracking-[0.15em]'
const cardCls = 'bg-surface-raised rounded-card border border-white/[0.10] p-5'

const SECTIONS = ['Overview', 'Strength', 'History', 'Body', 'Photos'] as const
type Section = (typeof SECTIONS)[number]

const RANGES = [
  { key: '30', label: '30 days', days: 30 },
  { key: '90', label: '90 days', days: 90 },
  { key: 'all', label: 'All time', days: null },
] as const
type RangeKey = (typeof RANGES)[number]['key']

/** Sections where the range filter changes what you see. */
const RANGED: Section[] = ['Overview', 'Strength', 'History', 'Body']

/**
 * Where a client sees whether anything is moving.
 *
 * This screen held one thing: bodyweight. Personal records were fetched on
 * every load and used only to decide which milestone sentences to print --
 * 122 records across eight clients, the richest training data in the app,
 * and not one of them was ever drawn. The workout history was fetched too,
 * three hundred rows of it, and used for `.length`.
 *
 * So the five sections the brief asks for are five sections that already had
 * their data sitting in memory.
 *
 * WHAT IS NOT HERE, AND WHY. No body-fat percentage, no lean mass, no
 * "percent to goal": body_metrics has six rows in it, all of them bodyweight,
 * and not one waist, chest, hip, arm or thigh measurement has ever been
 * recorded by anybody. A composition figure would have to be invented. No
 * projection of where the weight is heading either -- one client has three
 * weigh-ins and the rest have one, which is not a trend, and a line drawn
 * through it would be a guess wearing a chart's clothes.
 */
export default function ProgressPage() {
  const [userId, setUserId] = useState<string | null>(null)
  const [report, setReport] = useState<ReportSection[] | null>(null)
  const [reportPriority, setReportPriority] = useState('')
  const [rows, setRows] = useState<BodyMetric[]>([])
  const [prs, setPRs] = useState<PRRow[]>([])
  const [history, setHistory] = useState<WorkoutHistoryRow[]>([])
  const [streak, setStreak] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [showMeasurements, setShowMeasurements] = useState(false)
  const [form, setForm] = useState({ weight: '', waist: '', hips: '', chest: '', arm: '', thigh: '' })
  const [earned, setEarned] = useState<Milestone[]>([])
  const [section, setSection] = useState<Section>('Overview')
  const [detail, setDetail] = useState<WorkoutDetailRow | null>(null)
  const [detailBusy, setDetailBusy] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)

  /* Loaded on tap rather than with the list: a client opens one session out
     of twelve, and pulling every set for all of them would be most of the
     table for a screen that usually shows none of it. */
  const openDetail = useCallback(async (workoutId: string) => {
    setDetailBusy(true)
    setDetailError(null)
    try {
      const id = await getCurrentUserId()
      if (!id) throw new Error('no session')
      const d = await fetchWorkoutDetail(id, workoutId)
      if (!d) throw new Error('not found')
      setDetail(d)
    } catch {
      setDetailError('That session would not open. Pull down to refresh and try again.')
    } finally {
      setDetailBusy(false)
    }
  }, [])
  const [range, setRange] = useState<RangeKey>('90')

  useEffect(() => {
    let active = true
    ;(async () => {
      const id = await getCurrentUserId()
      if (!active) return
      setUserId(id)
      if (!id) {
        setLoading(false)
        return
      }
      try {
        /* The week’s report. Built from its own query rather than from the
           300 rows of history above, because it needs sets, food days and
           readiness, which that history does not carry.

           The target comes from the client's live program assignment. It
           is NULL for the five clients who have no live assignment, and
           that null has to survive: buildWeeklyReport already drops the
           denominator and reads "3 sessions" when it has nothing real to
           measure against. Inventing a number there would tell somebody
           they missed sessions nobody asked them to do. */
        const thisWeek = weekOf()
        fetchScheduledPerWeek(id)
          .catch(() => null)
          .then((scheduled) => loadWeeklyReportInput(id, thisWeek, scheduled))
          .then((input) => {
            if (!active) return
            const built = buildWeeklyReport(input)
            setReport(built)
            setReportPriority(nextWeekPriority(built, input))
          })
          .catch((err) => console.error('[Progress] weekly report failed:', err))

        const [data, prRows, hist, wk] = await Promise.all([
          fetchBodyMetrics(id),
          fetchPRs(id).catch(() => [] as PRRow[]),
          fetchWorkoutHistory(id, 300).catch(() => [] as WorkoutHistoryRow[]),
          fetchWeekStreak(id).catch(() => 0),
        ])
        if (!active) return
        setRows(data)
        setPRs(prRows)
        /*
         * A workout row is created the moment a session is OPENED, so this
         * list arrives with sessions that were started and abandoned in it.
         * Counting those as training is how 18 of 171 "completed" workouts
         * turned out to have no sets. Ended, and at least one set -- the same
         * bar the leaderboard and the week streak use.
         */
        const real = hist.filter((w) => w.ended_at != null && w.set_count > 0)
        setHistory(real)
        setStreak(wk)
        const earnedNow = milestones({
          workoutCount: real.length,
          firstWorkoutAt: real.length ? real[real.length - 1].date ?? null : null,
          prs: prRows,
          weekStreak: wk,
          metrics: data,
        })
        setEarned(earnedNow)

        /*
         * ANNOUNCE ANYTHING NEW, if the member asked for that.
         *
         * Here rather than in a background job because this is the one
         * place the milestones are already computed, and because a member
         * looking at their own progress is the honest moment to post about
         * it. It is silent: nothing on this screen changes, and the common
         * case by far is that there is nothing new to say.
         *
         * Everything that could go wrong -- no display name, restricted,
         * offline -- ends in posting nothing. It must never end in posting
         * twice, and the primary key on community_achievements is what
         * guarantees that rather than this call site.
         *
         * Weight milestones are excluded inside the rules, not here, so a
         * future caller cannot reintroduce them by forgetting.
         */
        fetchMyProfile(id)
          .then((p) => {
            if (!p?.autoShareAchievements || !p.visible || p.restrictedAt) return
            return shareNewAchievements(id, earnedNow)
          })
          .catch(() => undefined)
      } catch (e) {
        console.error('[Progress] load failed', e)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const reload = async () => {
    if (userId) setRows(await fetchBodyMetrics(userId))
  }

  const days = RANGES.find((r) => r.key === range)?.days ?? null
  const cutoff = useMemo(() => {
    if (days == null) return null
    const d = new Date()
    d.setDate(d.getDate() - days)
    return d
  }, [days])

  const inRange = (iso: string | null | undefined) => {
    if (cutoff == null) return true
    if (!iso) return false
    return new Date(iso) >= cutoff
  }

  const prsShown = useMemo(
    () => prs.filter((p) => inRange(p.set_at)).sort((a, b) => (a.set_at < b.set_at ? 1 : -1)),
    [prs, cutoff] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const historyShown = useMemo(
    () => history.filter((w) => inRange(w.date)),
    [history, cutoff] // eslint-disable-line react-hooks/exhaustive-deps
  )
  const metricsShown = useMemo(
    () => rows.filter((r) => inRange(r.recorded_on)),
    [rows, cutoff] // eslint-disable-line react-hooks/exhaustive-deps
  )

  const trend = weightTrend(rows)
  const num = (v: string) => (v.trim() === '' ? null : Number(v))
  const hasSomething = Object.keys(form).some((k) => form[k as keyof typeof form].trim() !== '')

  /** Has anyone ever recorded a tape measure? Six rows in, nobody has. */
  const anyMeasurement = rows.some(
    (r) => r.waist_in != null || r.hips_in != null || r.chest_in != null || r.arm_in != null || r.thigh_in != null
  )

  const save = async () => {
    if (!userId || !hasSomething) return
    setSaving(true)
    try {
      await saveBodyMetric(userId, {
        weight_lb: num(form.weight),
        waist_in: num(form.waist),
        hips_in: num(form.hips),
        chest_in: num(form.chest),
        arm_in: num(form.arm),
        thigh_in: num(form.thigh),
      })
      setRows(await fetchBodyMetrics(userId))
      setForm({ weight: '', waist: '', hips: '', chest: '', arm: '', thigh: '' })
      setSaved(true)
      setTimeout(() => setSaved(false), 2200)
    } catch (e) {
      console.error('[Progress] save failed', e)
    } finally {
      setSaving(false)
    }
  }

  /** The last twelve weigh-ins as a line. Two points minimum, or nothing. */
  const spark = () => {
    const pts = trend.points.slice(-12)
    if (pts.length < 2) return null
    const w = 280
    const h = 56
    const min = Math.min(...pts.map((p) => p.weight))
    const max = Math.max(...pts.map((p) => p.weight))
    const span = max - min || 1
    const d = pts
      .map((p, i) => {
        const x = (i / (pts.length - 1)) * w
        const y = h - ((p.weight - min) / span) * h
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
      })
      .join(' ')
    return (
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-14 mt-3" preserveAspectRatio="none" aria-hidden="true">
        <path d={d} fill="none" stroke="#FF7825" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      </svg>
    )
  }

  const dayLabel = (iso: string) =>
    new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

  if (loading) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-white/10 border-t-white/40 rounded-full animate-spin" />
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto">
      <header className="mb-4">
        <h1 className="font-display font-extrabold text-2xl text-white tracking-tight">Progress</h1>
        <p className="text-ink-3 text-body font-body mt-1">
          Weigh in once a week, same day, same time. One number on its own means nothing &mdash; the direction is what counts.
        </p>
      </header>

      {/* Five places to look, rather than one scroll. */}
      <div className="flex gap-2 overflow-x-auto -mx-4 px-4 pb-1 mb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {SECTIONS.map((s) => (
          <button
            key={s}
            onClick={() => setSection(s)}
            aria-pressed={section === s}
            className={`min-h-tap inline-flex items-center justify-center shrink-0 px-4 rounded-control text-label font-display font-bold uppercase tracking-wide transition-colors duration-200 ${
              section === s
                ? 'bg-brand-bluefill text-white'
                : 'bg-white/[0.05] text-ink-3 hover:bg-white/[0.08] hover:text-ink-2'
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {RANGED.includes(section) && (
        <div className="flex gap-2 mb-4">
          {RANGES.map((r) => (
            <button
              key={r.key}
              onClick={() => setRange(r.key)}
              aria-pressed={range === r.key}
              className={`min-h-tap inline-flex items-center justify-center px-3 rounded-control text-label font-body transition-colors duration-200 ${
                range === r.key
                  ? 'bg-white/[0.12] text-white'
                  : 'bg-white/[0.04] text-ink-3 hover:bg-white/[0.08]'
              }`}
            >
              {r.label}
            </button>
          ))}
        </div>
      )}

      {/* The week, first on Overview rather than behind a sixth tab. The
          one thing this app has proved about tabs is that a feature behind
          one nobody presses may as well not exist -- Kid Striker has a tab
          and has never been opened. */}
      {section === 'Overview' && report && (
        <div className="mb-4">
          <WeeklyReport
            sections={report}
            priority={reportPriority}
            weekLabel={new Date(`${weekOf()}T00:00:00`).toLocaleDateString(undefined, {
              month: 'short',
              day: 'numeric',
            })}
          />
        </div>
      )}

      {section === 'Overview' && (
        <>
          <div className={`${cardCls} mb-4`}>
            {trend.latest == null ? (
              <EmptyState
                title="No weigh-ins yet"
                line="Log your first under Body. After a few weeks this turns into a line you can actually read."
              />
            ) : (
              <>
                <div className="flex items-end gap-6">
                  <div>
                    <p className={labelCls}>Current</p>
                    <p className="font-display font-extrabold text-3xl text-white tabular-nums mt-1">
                      {trend.latest}
                      <span className="text-ink-4 text-base font-body ml-1">lbs</span>
                    </p>
                  </div>
                  {trend.change28dLb != null && (
                    <div>
                      <p className={labelCls}>Last 28 days</p>
                      <p
                        className={`font-display font-extrabold text-2xl tabular-nums mt-1 ${
                          trend.change28dLb === 0 ? 'text-ink-2' : 'text-brand-orange'
                        }`}
                      >
                        {trend.change28dLb > 0 ? '+' : ''}
                        {trend.change28dLb}
                        <span className="text-ink-4 text-body font-body ml-1">lbs</span>
                      </p>
                    </div>
                  )}
                </div>
                {spark()}
                {trend.points.length < 2 && (
                  <p className="text-ink-4 text-body font-body mt-3">
                    One weigh-in so far. A second one is what turns this into a direction.
                  </p>
                )}
              </>
            )}
          </div>

          {/* Counted, not estimated. Every figure here is a row someone logged. */}
          <div className="grid grid-cols-3 gap-3 mb-4">
            {[
              { label: 'Workouts', value: historyShown.length },
              { label: 'Records', value: prsShown.length },
              { label: 'Week streak', value: streak },
            ].map((s) => (
              <div key={s.label} className="bg-surface-raised rounded-card border border-white/[0.10] px-4 py-4 text-center">
                <p className="font-display font-extrabold text-2xl text-white tabular-nums">{s.value}</p>
                <p className={`${labelCls} mt-1`}>{s.label}</p>
              </div>
            ))}
          </div>

          {earned.length > 0 && (
            <div className={cardCls}>
              <p className="font-display font-bold text-white text-label mb-3">What you&rsquo;ve done so far</p>
              <div className="space-y-2.5">
                {earned.map((m) => (
                  <div key={m.key} className="flex items-start gap-3">
                    <span className="mt-1 w-1.5 h-1.5 rounded-full bg-brand-orange shrink-0" />
                    <div className="min-w-0">
                      <p className="text-white text-label font-display font-bold">{m.label}</p>
                      <p className="text-ink-3 text-label font-body mt-0.5 leading-relaxed">{m.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {section === 'Strength' && (
        <div className="bg-surface-raised rounded-card border border-white/[0.10] overflow-hidden">
          {prsShown.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title={prs.length === 0 ? 'No records yet' : 'None in this stretch'}
                line={
                  prs.length === 0
                    ? 'Beat a logged set on any movement and it lands here. Nothing counts on the first attempt — there is nothing to beat yet.'
                    : 'You have records, just none set in this window. Try All time.'
                }
              />
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {prsShown.map((p) => {
                const measure = measureOf(p.exercise_name)
                const { headline, detail } = formatRecord(p, measure)
                return (
                  <div key={`${p.exercise_name}-${p.set_at}`} className="px-5 py-3.5 flex items-center gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-white text-body font-body truncate">{p.exercise_name}</p>
                      <p className="text-ink-4 text-label font-body mt-0.5">
                        {new Date(p.set_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                        {measure === 'hold' && <span className="ml-2">held</span>}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      {/* Gold, and only here. A record is the one thing on this
                          screen that is unambiguously an achievement. */}
                      <p className="font-display font-extrabold text-brand-gold text-lg tabular-nums">{headline}</p>
                      {detail && <p className="text-ink-4 text-label font-body tabular-nums">{detail}</p>}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {section === 'History' && (
        <div className="bg-surface-raised rounded-card border border-white/[0.10] overflow-hidden">
          {historyShown.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title={history.length === 0 ? 'No finished sessions yet' : 'Nothing in this stretch'}
                line={
                  history.length === 0
                    ? 'A session shows up here once it is finished with at least one set logged. Opening one does not count.'
                    : 'You have finished sessions, just none in this window. Try All time.'
                }
              />
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {historyShown.map((w) => (
                <button
                  key={w.id}
                  onClick={() => openDetail(w.id)}
                  aria-label={`${w.day_name}, ${dayLabel(w.date)}, see every set`}
                  className="w-full text-left px-5 py-3.5 flex items-center gap-4 min-h-tap active:bg-white/[0.04] transition-colors motion-reduce:transition-none"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-white text-body font-body truncate">{w.day_name}</p>
                    <p className="text-ink-4 text-label font-body mt-0.5">{dayLabel(w.date)}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-ink-2 text-label font-body tabular-nums">
                      {w.set_count} {w.set_count === 1 ? 'set' : 'sets'}
                    </p>
                    {w.duration_seconds != null && w.duration_seconds > 0 && (
                      <p className="text-ink-4 text-label font-body tabular-nums">
                        {Math.round(w.duration_seconds / 60)} min
                      </p>
                    )}
                  </div>
                  {/* The only thing on the row that says it opens. Without it
                      a client has to guess that a list item is a door. */}
                  <svg
                    className="w-4 h-4 text-ink-4 shrink-0"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                    aria-hidden="true"
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" />
                  </svg>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {section === 'Body' && (
        <>
          <div className={`${cardCls} mb-4`}>
            <p className="font-display font-bold text-white text-label mb-3">Log today</p>
            <div>
              <p className={`${labelCls} mb-1.5`}>Weight (lbs)</p>
              <input
                type="number"
                inputMode="decimal"
                value={form.weight}
                onChange={(e) => setForm({ ...form, weight: e.target.value })}
                placeholder={trend.latest != null ? String(trend.latest) : '185'}
                className={inputCls}
              />
            </div>

            <button
              onClick={() => setShowMeasurements((v) => !v)}
              className="min-h-tap inline-flex items-center justify-center text-ink-3 hover:text-ink-2 text-label font-body mt-3 transition-colors duration-200"
            >
              {showMeasurements ? '− Hide measurements' : '+ Add measurements (optional)'}
            </button>

            {showMeasurements && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 overflow-hidden"
              >
                {(['waist', 'hips', 'chest', 'arm', 'thigh'] as const).map((k) => (
                  <div key={k}>
                    <p className={`${labelCls} mb-1.5`}>{k} (in)</p>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={form[k]}
                      onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                      className={inputCls}
                    />
                  </div>
                ))}
              </motion.div>
            )}

            <button
              onClick={save}
              disabled={saving || !hasSomething}
              className="min-h-tap flex items-center justify-center w-full mt-4 py-3.5 bg-brand-orangefill text-white text-label font-display font-bold uppercase tracking-[0.12em] rounded-control hover:bg-brand-orangefillhover active:scale-[0.98] transition-all duration-200 disabled:opacity-40"
            >
              {saving ? 'Saving…' : saved ? 'Saved' : 'Save'}
            </button>
          </div>

          {/* Said plainly rather than drawn as an empty chart. */}
          {!anyMeasurement && (
            <div className={`${cardCls} mb-4`}>
              <p className="text-ink-2 text-body font-body leading-relaxed">
                No tape-measure readings recorded yet. Waist carries most of the signal on its own &mdash; the scale can sit
                still for a month while your waist keeps moving.
              </p>
            </div>
          )}

          {metricsShown.length > 0 && (
            <div className="bg-surface-raised rounded-card border border-white/[0.10] overflow-hidden">
              <div className="px-5 py-4 border-b border-white/[0.10]">
                <p className="font-display font-bold text-white text-label">History</p>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {metricsShown.slice(0, 24).map((r) => (
                  <div key={r.id} className="px-5 py-3 flex items-center justify-between gap-4">
                    <span className="text-ink-2 text-body font-body">{dayLabel(r.recorded_on)}</span>
                    <span className="text-white text-body font-body tabular-nums text-right">
                      {r.weight_lb != null && <>{Number(r.weight_lb)} lbs</>}
                      {r.waist_in != null && <span className="text-ink-3 ml-3">waist {Number(r.waist_in)}&quot;</span>}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {section === 'Photos' && userId && (
        <ProgressPhotos userId={userId} latest={rows[0] ?? null} onSaved={reload} />
      )}

      {/* A tap that does nothing for a second looks broken on a phone, so the
          wait is said out loud rather than left to a spinner nobody sees. */}
      {detailBusy && (
        <div className="fixed inset-0 z-[71] flex items-center justify-center bg-black/60">
          <p className="text-ink text-body font-body">Opening your session…</p>
        </div>
      )}

      {detailError && !detailBusy && (
        <div className="fixed inset-0 z-[71] flex items-end sm:items-center sm:justify-center">
          <div
            className="absolute inset-0 bg-black/80"
            onClick={() => setDetailError(null)}
            aria-hidden="true"
          />
          <div
            className="relative w-full sm:max-w-sm bg-surface-raised border-t sm:border border-white/[0.12] rounded-t-card sm:rounded-card px-card py-5"
            style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
            role="alert"
          >
            <p className="text-ink text-body font-body">{detailError}</p>
            <button
              onClick={() => setDetailError(null)}
              className="mt-4 w-full min-h-tap rounded-xl bg-white/[0.06] text-ink text-label font-display font-bold"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {detail && <WorkoutDetailSheet detail={detail} onClose={() => setDetail(null)} />}
    </div>
  )
}
