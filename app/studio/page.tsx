'use client'

/**
 * Home answers one question: what am I doing today?
 *
 * It used to answer eight. At its fullest it carried a greeting, three
 * attention cards, a five-item setup checklist, today's session, four stat
 * tiles, a weekly calorie chart, a list of personal records, upcoming calls
 * and a macro breakdown — eleven things competing for the first five seconds,
 * with the one people opened the app for sitting fourth.
 *
 * Nothing was deleted in the clear-out. Every card that came off exists on
 * the screen it belongs to: calories and macros on Food, calls on Schedule,
 * personal records on Train beside the workout history. What is left here is
 * the session, how the week is going, and at most one thing that genuinely
 * needs attention.
 */
import { motion } from 'framer-motion'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import OnboardingChecklist from '@/components/studio/OnboardingChecklist'
import PlanPanel from '@/components/studio/PlanPanel'
import BillingPanel from '@/components/studio/BillingPanel'
import { isCoached, TIER_EXPERIENCE } from '@/lib/tiers'
import AttentionStack from '@/components/studio/AttentionStack'
import InstallHint from '@/components/studio/InstallHint'
import { topAttention } from '@/lib/attention'
import { fetchMyBlock, blockProgressDaysLeft } from '@/lib/programs'
import { fetchCheckInForWeek, replyOverdueHours, weekOf } from '@/lib/check-ins'
import type { Tier } from '@/lib/stripe/catalog'
import { fadeIn } from '@/lib/animations'
import { getCurrentUserId, getSignedInAuthId } from '@/lib/current-user'
import { createClient } from '@/lib/supabase/client'
import { todayShape, weeklyTarget, weekLine } from '@/lib/today'
import { bestLift, liftLine } from '@/lib/progress-lines'
import { fetchPRs, fetchWorkoutsThisWeek, fetchWorkoutHistory, fetchWeekStreak, fetchTrainedDays, fetchLiftHistory, type PRRow } from '@/lib/workout'
import { loadAssignedProgram, type PlanDay } from '@/lib/blueprint'
import { rotationState } from '@/lib/rotation'
import { fetchMyProgram, type Program } from '@/lib/programs'
import { fetchMyTier } from '@/lib/scheduling'
import { fetchMyOnboarding } from '@/lib/onboarding'
import { fetchBodyMetrics, daysSinceLastPhoto } from '@/lib/body-metrics'
import {
  fetchDailyLog,
  fetchNutritionSetup,
  fetchTargets,
  fetchTodaysLogs,
  setWater,
  sumTotals,
} from '@/lib/nutrition'
import LoadFailed from '@/components/ui/LoadFailed'
import MacroRing from '@/components/ui/MacroRing'
import Image from 'next/image'
import ReadinessCheck from '@/components/studio/ReadinessCheck'
import GamePlan from '@/components/studio/GamePlan'
import { hasAnyAnswer } from '@/lib/readiness'
import { WATER_GOAL_OZ } from '@/lib/nutrition-goals'
import { fetchTodaysReadiness } from '@/lib/readiness-store'
import type { ReadinessInput } from '@/lib/readiness'
import { localDate, localWeekStart } from '@/lib/dates'
import { hasBookedOnboarding } from '@/lib/scheduling'

export default function ClientDashboard() {
  const [firstName, setFirstName] = useState('')
  const [loading, setLoading] = useState(true)
  const [workoutsThisWeek, setWorkoutsThisWeek] = useState(0)
  /**
   * Kept only to decide whether a record is worth mentioning in the attention
   * card. The list of records itself lives on Train now, beside the workout
   * history, which is where somebody goes when they wonder what they have
   * lifted — a different question from "what am I doing today".
   */
  const [prs, setPrs] = useState<PRRow[]>([])
  /* Workout Details, from the mockup's three buttons. It opens the rest of
     the lifts in place rather than navigating, because the two addresses
     this screen can link to (?day=N and ?view=preview) are Start Workout and
     My Plan -- a third button pointing at either would be a door to a room
     you are already being offered. */
  const [showAllExercises, setShowAllExercises] = useState(false)
  /**
   * One sentence about a lift that really moved, or null.
   *
   * Null for most clients most of the time and that is correct: it needs a
   * loaded movement with four sessions behind it that actually went up. Two
   * of the six clients on the platform qualify today. An empty slot is better
   * than a padded one.
   */
  /**
   * Sent here by the checkout link because they already subscribe.
   *
   * /api/stripe/checkout-blueprint used to create a second Stripe customer
   * and a second live subscription for anybody who clicked it twice. It now
   * declines and lands them here, and this says why — a silent redirect to a
   * screen they did not ask for reads as the payment failing, which is the
   * thing that made people pay again in the first place.
   */
  const alreadySubscribed = useSearchParams().get('already') === '1'

  const [lift, setLift] = useState<string | null>(null)
  const [myProgram, setMyProgram] = useState<Program | null>(null)
  /** The session to offer, and where it sits in the program. */
  const [today, setToday] = useState<{ index: number; day: PlanDay } | null>(null)
  /** The load failed, so nothing on this screen can be claimed either way. */
  const [loadFailed, setLoadFailed] = useState(false)
  const [needsOnboarding, setNeedsOnboarding] = useState(false)
  const [tier, setTier] = useState<string | null>(null)
  // Whether this client has ever logged a workout. Defaults to true so the
  // first-run nudge never flashes at an established client while data loads.
  const [hasEverTrained, setHasEverTrained] = useState(true)
  const [weekStreak, setWeekStreak] = useState(0)
  const [checkInDone, setCheckInDone] = useState(false)
  // The block, for 'your block ends in N days' and for whether they have ever
  // said which days they train. The only input the homepage did not already
  // have — everything else the stack needs was being fetched already.
  const [blockDaysLeft, setBlockDaysLeft] = useState<number | null>(null)
  /**
   * Which weekdays they train, 0 = Sunday, or null if never answered.
   *
   * Newly useful: it is what lets the screen say "rest day" instead of
   * offering the next session every day of the week, which quietly implies
   * you are behind whenever you are not training.
   */
  const [trainingDays, setTrainingDays] = useState<number[] | null>(null)
  /**
   * Where they are in the block, as "week 3 of 8".
   *
   * Already computed for the AI assistant and never shown to the client, who
   * is the person it is about. Section 3 asks for training block progress and
   * the number was sitting there the whole time.
   */
  const [blockWeek, setBlockWeek] = useState<{ n: number; of: number | null } | null>(null)
  /** ISO dates trained this week, for the consistency strip. */
  const [trainedDates, setTrainedDates] = useState<string[]>([])
  /**
   * Today's intake against target, and nothing else.
   *
   * Calories came OFF this screen in the clear-out and that was right: it was
   * four tiles, a weekly chart and a macro breakdown, competing with the
   * session. Section 3 asks for a nutrition summary, so it comes back as one
   * line that links to Food -- a summary, not the dashboard again.
   */
  const [fuel, setFuel] = useState<{
    kcal: number
    target: number
    protein: number
    proteinTarget: number
    carbs: number
    carbsTarget: number
    fats: number
    fatsTarget: number
  } | null>(null)
  /* Water, from the same daily_logs row the Food screen writes. The goal
     matches WATER_GOAL_OZ there; both are 100, and a client seeing 72/100 on
     one screen and 72/128 on the other would trust neither. */
  const [waterOz, setWaterOz] = useState<number | null>(null)
  const [savingWater, setSavingWater] = useState(false)
  /* undefined means not looked up yet, which keeps the card off the screen
     rather than flashing an empty form and then replacing it. */
  const [readiness, setReadiness] = useState<ReadinessInput | null | undefined>(undefined)
  // Hours past the reply this client's tier promised, so the app can say so
  // before they work it out from the silence.
  const [replyLateHours, setReplyLateHours] = useState<number | null>(null)
  // undefined means "not looked up yet", which keeps the photo card silent
  // rather than offering it on a guess.
  const [photoAgeDays, setPhotoAgeDays] = useState<number | null | undefined>(undefined)
  const [lastWorkoutDate, setLastWorkoutDate] = useState<string | null>(null)
  const [myUserId, setMyUserId] = useState<string | null>(null)
  const [setupState, setSetupState] = useState({ intakeDone: false, startingStatsDone: false, nutritionDone: false, welcomeCallBooked: false, programAssigned: false })

  useEffect(() => {
    let active = true
    ;(async () => {
      const id = await getCurrentUserId()
      setMyUserId(id)
      if (!id) {
        // The studio is behind a sign-in, so no id means the lookup failed.
        if (active) setLoadFailed(true)
        if (active) setLoading(false)
        return
      }
      try {
        // Booked calls are no longer read here — they live on Schedule, which
        // is also where you book them. One fewer query on the screen clients
        // open most often.
        /* Today's session needs the program's days, which need the block.
           Started here so that chain runs beside everything else; it used to
           begin only once all of it had arrived. Caught here so that a failed
           plan leaves the rest of the screen standing. */
        const block = fetchMyBlock(id)
        const session = Promise.all([
          block.then((b) => (b ? loadAssignedProgram(b.program_id) : null)),
          fetchTrainedDays(id),
        ]).catch((err) => {
          console.error('[Dashboard] Could not work out today’s session:', err)
          return null
        })
        const [workouts, prRows, program, onboarding, myTier, history, streak, metrics, nutri, welcomeBooked, thisWeekCheckIn, myBlock, photoAge, macroTargets, todaysFood, ready, dayLog] =
          await Promise.all([
            fetchWorkoutsThisWeek(id),
            fetchPRs(id),
            fetchMyProgram(id),
            fetchMyOnboarding(id),
            fetchMyTier(id),
            fetchWorkoutHistory(id, 1),
            fetchWeekStreak(id),
            fetchBodyMetrics(id, 5).catch(() => []),
            fetchNutritionSetup(id).catch(() => null),
            hasBookedOnboarding(id).catch(() => false),
            fetchCheckInForWeek(id, weekOf()).catch(() => null),
            block.catch(() => null),
            daysSinceLastPhoto(id).catch(() => undefined),
            fetchTargets(id).catch(() => null),
            fetchTodaysLogs(id).catch(() => []),
            /* Both from today's daily_logs row, which usually does not exist.
               Each has its own catch so neither can take the screen down. */
            fetchTodaysReadiness(id).catch((err) => {
              console.error('[Today] readiness could not be read:', err)
              return null
            }),
            fetchDailyLog(id).catch((err) => {
              console.error('[Today] water could not be read:', err)
              return null
            }),
          ])
        if (!active) return
        setPhotoAgeDays(photoAge)
        // Deliberately outside the batch above. It reads every set this
        // client has ever logged, and nothing on this screen should wait on
        // a progress sentence — the session card is what they opened the app
        // for. It arrives when it arrives.
        void (async () => {
          const history = await fetchLiftHistory(id).catch(() => ({}))
          if (active) setLift(liftLine(bestLift(history)))
        })()
        // Needs the tier, which only resolves inside this call, so it runs
        // after the batch rather than inside it.
        void (async () => {
          const hrs = TIER_EXPERIENCE[myTier as Tier]?.responseHours ?? null
          const over = await replyOverdueHours(id, hrs).catch(() => null)
          if (active) setReplyLateHours(over)
        })()
        setWorkoutsThisWeek(workouts)
        setPrs(prRows)
        setMyProgram(program)
        setNeedsOnboarding(!onboarding)
        setTier(myTier)
        setHasEverTrained(history.length > 0)
        setWeekStreak(streak)
        setCheckInDone(!!thisWeekCheckIn)
        setBlockDaysLeft(blockProgressDaysLeft(myBlock))
        /* Same arithmetic lib/assistant-context.ts already does for the
           assistant: whole weeks since the block was assigned, plus one, so
           the first seven days read as "week 1" rather than "week 0". */
        if (myBlock?.assigned_at) {
          const elapsed = Math.floor(
            (Date.now() - new Date(myBlock.assigned_at as string).getTime()) / 86400000
          )
          if (elapsed >= 0) {
            setBlockWeek({ n: Math.floor(elapsed / 7) + 1, of: (myBlock.block_weeks as number | null) ?? null })
          }
        }
        /* Target without intake is a tile that says "0 / 2575" to somebody who
           has simply not eaten yet, so both have to be present. */
        setReadiness(ready)
        setWaterOz(dayLog?.water_oz ?? 0)

        if (macroTargets && macroTargets.calories > 0) {
          const eaten = sumTotals(todaysFood ?? [])
          setFuel({
            kcal: Math.round(eaten.calories),
            target: Math.round(macroTargets.calories),
            protein: Math.round(eaten.protein),
            proteinTarget: Math.round(macroTargets.protein),
            carbs: Math.round(eaten.carbs),
            carbsTarget: Math.round(macroTargets.carbs),
            fats: Math.round(eaten.fats),
            fatsTarget: Math.round(macroTargets.fats),
          })
        }
        setTrainingDays(myBlock?.training_days ?? null)
        setLastWorkoutDate(history[0]?.date ?? null)
        setSetupState({
          intakeDone: !!onboarding,
          startingStatsDone: (metrics ?? []).some((m) => m.weight_lb != null),
          nutritionDone: !!nutri?.nutrition_goal_setup_complete,
          welcomeCallBooked: !!welcomeBooked,
          programAssigned: !!program,
        })

        // Which session is actually next.
        //
        // The card used to show the PROGRAM name and a generic "Start
        // Training" link into the program browser — so the one question a
        // client opens the app to ask, "what am I doing today", was the one
        // thing the home screen would not answer.
        if (program) {
          const [loaded, trained] = (await session) ?? [null, []]
          if (!active) return
          if (loaded) {
            setTrainedDates(trained.map((t) => t.at))
            const state = rotationState(
              loaded.weeklyPlan.map((d) => d.name),
              loaded.weeklyPlan.map((d) => d.exercises.length > 0),
              trained
            )
            const day = state.todayIndex >= 0 ? loaded.weeklyPlan[state.todayIndex] : null
            if (day) setToday({ index: state.todayIndex, day })
          }
        }
      } catch (err) {
        console.error('[Dashboard] Failed to load:', err)
        if (active) setLoadFailed(true)
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    const supabase = createClient()
    getSignedInAuthId().then(async (authId) => {
      if (!authId || !active) return
      const { data: u } = await supabase
        .from('users')
        .select('name')
        .eq('auth_id', authId)
        .maybeSingle<{ name: string | null }>()
      if (active && u?.name) setFirstName(u.name.trim().split(/\s+/)[0])
    })
    return () => {
      active = false
    }
  }, [])

  const recentPRs = [...prs].sort((a, b) => +new Date(b.set_at) - +new Date(a.set_at)).slice(0, 5)
  /* The mockup’s RECENT ACHIEVEMENT card. Recent has to mean something:
     a gold banner celebrating a lift from March is not an achievement, it is
     a reminder of how long it has been. Fourteen days. */
  const freshPR =
    recentPRs[0] && Date.now() - new Date(recentPRs[0].set_at).getTime() < 14 * 86400000
      ? recentPRs[0]
      : null
  const shape = todayShape(trainingDays)
  const week = weekLine(workoutsThisWeek, weeklyTarget(trainingDays, myProgram?.days_per_week ?? null))

  /* Monday-first, matching localWeekStart. Three states, not two: TRAINED is
     a fact, SCHEDULED is a plan, and everything else is a rest day. Drawing
     only trained-or-not would make a rest day look like a missed one, which
     is the quiet accusation the rest-day copy on the session card was written
     to avoid. localDate() is the browser's day here, which is the client's
     own day and therefore right -- this is a 'use client' screen. */
  const todayIso = localDate()
  const weekStart = new Date(`${localWeekStart()}T00:00:00`)
  const trainedSet = new Set(trainedDates.map((iso) => localDate(new Date(iso))))
  const weekCells = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(weekStart)
    d.setDate(weekStart.getDate() + i)
    const iso = localDate(d)
    return {
      iso,
      /* Three letters, not one. M T W T F S S has two Ts and two Ss, which
         on a strip meant to be read at a glance is a puzzle; at 375px a cell
         is ~45px and MON fits in ~30. */
      letter: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'][i],
      trained: trainedSet.has(iso),
      scheduled: trainingDays ? trainingDays.includes(d.getDay()) : false,
      isToday: iso === todayIso,
    }
  })
  /* Trained days this week, for the count beside the circles. A fact, not
     a plan: a scheduled day that nobody turned up for must not be in it. */
  const trainedThisWeek = weekCells.filter((c) => c.trained).length

  const totalSetsToday = today
    ? today.day.exercises.reduce((n, ex) => n + (Number(ex.sets) || 0), 0)
    : 0

  if (loadFailed) return <LoadFailed title="Could not load your day" />

  return (
    <div className="max-w-2xl mx-auto">
      {/* Greeting. The streak sits here rather than in a stat row because it
          is status, not a metric — and it carries the marketing hero's outline
          numerals into the studio, which is the one piece of the brand that
          previously stopped at the login screen. */}
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-white tracking-tight">
            {firstName ? `Hey, ${firstName}` : 'Hey'}
          </h1>
          {!loading && week && <p className="text-ink-3 text-body font-body mt-1">{week}</p>}
        </div>
        {!loading && weekStreak > 0 && (
          <div className="shrink-0 text-right">
            <span className="font-display font-extrabold text-4xl sm:text-5xl leading-none text-outline-light tabular-nums">
              {weekStreak}
            </span>
            <p className="text-brand-orange text-caption font-display font-bold uppercase tracking-[0.18em] mt-1">
              {weekStreak === 1 ? 'Week streak' : 'Weeks straight'}
            </p>
          </div>
        )}
      </div>

      {/* Why the rest timer cannot reach a locked iPhone, and the one thing
          that fixes it. Renders nothing for anyone already installed, anyone
          who has dismissed it, and every desktop — which is almost everyone,
          almost always. Above the attention stack because it is about the
          device rather than about them, and it goes away for good on a tap. */}
      <InstallHint />

      {/* Anything worth knowing before they start.
          Above Today's Training because it is context for the session, and
          never about the session itself — that card is directly below and is
          better than anything this could say about it. Renders nothing at all
          when there is nothing to say, which for half the active clients is
          the honest answer, and then the start button moves back up.

          One card, not three. Three things that all need attention is a list
          of chores above the thing they came to do, and the stack is already
          ranked — so the second and third were, by its own reckoning, less
          important than the session underneath them. */}
      {!loading && (
        <AttentionStack
          cards={topAttention(
            {
            coached: isCoached(tier as Tier),
            // Not loaded on this screen yet, so the card simply never fires.
            // Better an absent card than one driven by a guess.
            unreadFromCoach: 0,
            checkInDoneThisWeek: isCoached(tier as Tier) ? checkInDone : null,
            hasProgram: !!myProgram,
            blockDaysLeft,
            daysSinceLastWorkout: lastWorkoutDate
              ? Math.floor((Date.now() - new Date(`${lastWorkoutDate}T00:00:00`).getTime()) / 86400000)
              : null,
            trainingDaysSet: trainingDays != null,
            lastPr: recentPRs[0]
              ? {
                  exercise: recentPRs[0].exercise_name,
                  weight: Number(recentPRs[0].weight),
                  reps: Number(recentPRs[0].reps),
                  daysAgo: Math.floor((Date.now() - new Date(recentPRs[0].set_at).getTime()) / 86400000),
                }
              : null,
            // A week of logged food is needed and this screen holds one day.
            replyOverdueHours: replyLateHours,
            daysSinceLastPhoto: photoAgeDays,
            proteinRatio: null,
            recommendation: null,
            },
            1
          )}
        />
      )}

      {/* Today's plan: what to do, in order.
          BELOW the attention stack and ABOVE the session, which is the order
          the two actually belong in -- the stack is news and this is routine,
          and the session card underneath is the first step's destination.

          It renders nothing at all when there are no steps to give, so a
          client with no program and nothing logged does not meet an empty card
          headed "Today". See lib/game-plan.ts on why it is a short list and
          not a dashboard. */}
      {!loading && myUserId && (
        <GamePlan
          input={{
            hasProgram: !!myProgram,
            restDay: shape.rest,
            nextLabel: shape.nextLabel,
            /* lastWorkoutDate is a local calendar date, same as localDate(). */
            trainedToday: lastWorkoutDate === localDate(),
            /* undefined means the readiness row has not been read yet; null
               means there is no row. Neither is an answer. */
            readinessAnswered: !!readiness && hasAnyAnswer(readiness),
            /* A boolean on purpose -- lib/game-plan.ts refuses to report how
               much anybody has eaten. null while fuel has not loaded, so no
               eating step is claimed before the read lands. */
            foodLoggedToday: fuel ? fuel.kcal > 0 : null,
            waterOz,
            waterGoalOz: WATER_GOAL_OZ,
            coached: isCoached(tier as Tier),
            checkInDoneThisWeek: isCoached(tier as Tier) ? checkInDone : null,
          }}
        />
      )}

      {/* The session. This is the screen.
          It used to sit fourth, below calories, records and calls, and name
          the program rather than the day. It is now the only thing competing
          for attention, which is the whole point of the page. */}
      <motion.div custom={0} variants={fadeIn} initial="hidden" animate="visible" className="mb-5 bg-surface-raised rounded-card border border-white/[0.10] p-6">
        {loading ? (
          <p className="text-ink-4 text-body font-body py-6 text-center">Loading…</p>
        ) : today && shape.rest ? (
          /* A rest day is a planned part of the week, not an absence.
             Offering the next session every single day quietly implies you
             are behind whenever you are not training — so when they have told
             us which days they train, the screen says so plainly and gets out
             of the way. Training anyway stays one tap away and is phrased as
             a choice, never as catching up. */
          <>
            <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-[0.18em]">
              Rest day
            </p>
            <p className="font-display font-extrabold text-2xl text-white mt-2 leading-tight">
              Nothing scheduled
            </p>
            <p className="text-ink-2 text-body font-body mt-2 leading-relaxed">
              {shape.nextLabel
                ? `Next session ${shape.nextLabel} — ${today.day.name}.`
                : `Next session is ${today.day.name}.`}
            </p>
            <Link
              href={`/studio/programs?day=${today.index}`}
              className="inline-block mt-5 text-ink-3 hover:text-white text-body font-body transition-colors duration-200"
            >
              Train anyway →
            </Link>
          </>
        ) : today ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-[0.18em]">
                Today
              </p>
              {blockWeek && (
                <p className="text-ink-4 text-caption font-body shrink-0 tabular-nums">
                  Week {blockWeek.n}
                  {blockWeek.of ? ` of ${blockWeek.of}` : ''}
                </p>
              )}
            </div>
            <p className="font-display font-extrabold text-3xl text-white mt-1.5 leading-tight">
              {today.day.name}
            </p>
            <p className="text-ink-2 text-body font-body mt-1.5">{today.day.muscles}</p>

            {/* The mockup’s meta row: an icon per fact instead of a run of
                middle dots. Same figures as before, sets included -- the
                mockup drops sets, but it is the one number that says how long
                this will actually take. */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-3 text-ink-3 text-label font-body">
              {today.day.exercises.length > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                    <path strokeLinecap="round" d="M6.5 7.5v9M4 9.5v5M17.5 7.5v9M20 9.5v5M6.5 12h11" />
                  </svg>
                  <span className="tabular-nums">
                    {today.day.exercises.length} {today.day.exercises.length === 1 ? 'exercise' : 'exercises'}
                    {totalSetsToday > 0 ? ` \u00b7 ${totalSetsToday} sets` : ''}
                  </span>
                </span>
              )}
              {today.day.duration && (
                <span className="inline-flex items-center gap-1.5">
                  <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                    <circle cx="12" cy="12" r="8.5" />
                    <path strokeLinecap="round" d="M12 7.5V12l3 2" />
                  </svg>
                  <span className="tabular-nums">{today.day.duration}</span>
                </span>
              )}
            </div>

            {/* START SITS ABOVE THE LIFTS NOW, as in the mockup.

                It used to come after the exercise list, which pushed it down
                a phone screen on a five-lift day. The old note on that list
                said the primary action has to be reachable without
                scrolling; moving the button up serves that better than
                keeping the list short did. */}
            <Link
              href={`/studio/programs?day=${today.index}`}
              className="flex items-center justify-center gap-2.5 w-full mt-5 py-4 bg-brand-bluefill text-white text-base font-display font-bold uppercase tracking-[0.1em] rounded-control hover:bg-brand-bluefillhover active:scale-[0.98] transition-transform duration-200"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5.5v13a1 1 0 0 0 1.53.85l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5Z" />
              </svg>
              Start Workout
            </Link>

            {/* The mockup’s three secondary buttons. Two navigate; the third
                opens the rest of the list in place. All three are a full tap
                target tall -- see tools/verify-touch-targets.ts. */}
            <div className="grid grid-cols-3 gap-2 mt-2.5">
              <Link
                href="/studio/programs"
                className="flex items-center justify-center gap-1.5 min-h-tap px-2 rounded-control bg-white/[0.06] border border-white/[0.08] text-ink-2 text-label font-body hover:bg-white/[0.10] transition-colors duration-200"
              >
                <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                  <rect x="3.5" y="5" width="17" height="15" rx="2" />
                  <path strokeLinecap="round" d="M8 3.5v3M16 3.5v3M3.5 10h17" />
                </svg>
                <span className="truncate">My Plan</span>
              </Link>
              <Link
                href={`/studio/programs?view=exercise&day=${today.index}&ex=${encodeURIComponent(
                  today.day.exercises[0]?.name ?? '',
                )}`}
                aria-disabled={today.day.exercises.length === 0}
                className={`flex items-center justify-center gap-1.5 min-h-tap px-2 rounded-control bg-white/[0.06] border border-white/[0.08] text-ink-2 text-label font-body transition-colors duration-200 ${
                  today.day.exercises.length === 0
                    ? 'pointer-events-none opacity-40'
                    : 'hover:bg-white/[0.10]'
                }`}
              >
                <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 8h12l-3-3M20 16H8l3 3" />
                </svg>
                <span className="truncate">Swap</span>
              </Link>
              <button
                type="button"
                onClick={() => setShowAllExercises((v) => !v)}
                aria-expanded={showAllExercises}
                className="flex items-center justify-center gap-1.5 min-h-tap px-2 rounded-control bg-white/[0.06] border border-white/[0.08] text-ink-2 text-label font-body hover:bg-white/[0.10] transition-colors duration-200"
              >
                <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                  <path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h10" />
                </svg>
                <span className="truncate">Details</span>
              </button>
            </div>

            {/* The lifts. Three by default -- enough to know whether to bring
                chalk -- and all of them once Details is pressed. */}
            <div className="space-y-1.5 mt-4">
              {(showAllExercises ? today.day.exercises : today.day.exercises.slice(0, 3)).map((ex) => (
                <div key={ex.name} className="flex items-baseline gap-2 text-body font-body">
                  <span className="text-ink-2 truncate">{ex.name}</span>
                  <span className="text-ink-4 text-label ml-auto shrink-0 tabular-nums">
                    {ex.sets} × {ex.reps}
                  </span>
                </div>
              ))}
              {!showAllExercises && today.day.exercises.length > 3 && (
                <p className="text-ink-4 text-label font-body">
                  + {today.day.exercises.length - 3} more
                </p>
              )}
            </div>
          </>
        ) : myProgram ? (
          <>
            <p className="font-display font-extrabold text-lg text-white mt-2 leading-tight">{myProgram.name}</p>
            <Link
              href="/studio/programs"
              className="block w-full text-center mt-4 py-3 bg-brand-bluefill text-white text-label font-display font-bold uppercase tracking-[0.1em] rounded-control hover:bg-brand-bluefillhover active:scale-[0.98] transition-transform duration-200"
            >
              Start Training
            </Link>
          </>
        ) : tier === 'blueprint' ? (
          <>
            <p className="text-ink-2 text-body font-body mt-1 mb-4">
              Pick your program: goal, days per week, gym or home. Ready in seconds.
            </p>
            <Link
              href="/studio/programs"
              className="block w-full text-center py-3 bg-brand-bluefill text-white text-label font-display font-bold uppercase tracking-[0.1em] rounded-control hover:bg-brand-bluefillhover active:scale-[0.98] transition-transform duration-200"
            >
              Pick Your Program
            </Link>
          </>
        ) : (
          <>
            <p className="text-ink-2 text-body font-body mt-1 mb-4">
              Coach Anthony hasn&rsquo;t assigned your program yet. Browse the exercise library in the meantime.
            </p>
            <Link
              href="/studio/programs"
              className="block w-full text-center py-3 bg-white/[0.06] text-white text-label font-display font-bold uppercase tracking-[0.1em] rounded-control hover:bg-white/[0.10] active:scale-[0.98] transition-transform duration-200"
            >
              Browse Exercises
            </Link>
          </>
        )}
      </motion.div>

      {/* The daily check. After the session card on purpose: Start Workout
          stays the first thing on the screen, and this is read on the way
          past it rather than standing in front of it. */}
      {!loading && myUserId && readiness !== undefined && (
        <ReadinessCheck userId={myUserId} existing={readiness} onSaved={setReadiness} />
      )}

      {/* How the week is going, as seven marks.
          Deliberately under the session card: section 3 asks for the primary
          action to be reachable without scrolling, and anything added above
          the card pushes Start Workout down a phone screen. */}
      {!loading && (trainedDates.length > 0 || trainingDays) && (
        <div className="mb-5 px-5 py-4 rounded-card bg-surface-raised border border-white/[0.06]">
          <div className="flex items-baseline justify-between mb-3">
            <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-[0.18em]">
              Weekly consistency
            </p>
            <p className="text-ink-4 text-caption font-body tabular-nums">{week}</p>
          </div>

          {/* Circles with the letter above, and the count beside them, as in
              the mockup. The three states are unchanged and still mean what
              they meant: TRAINED is a fact, SCHEDULED is a plan, and a plain
              ring is a rest day. Only the shape changed.

              The count is trained days, not scheduled ones -- "4 / 7" has to
              be something that happened. */}
          <div className="flex items-center gap-4">
            <div className="grid grid-cols-7 gap-1.5 flex-1 min-w-0">
              {weekCells.map((c, i) => (
                <div key={`${c.iso}-${i}`} className="flex flex-col items-center gap-1.5">
                  <span className={`text-badge font-body ${c.isToday ? 'text-ink-2' : 'text-ink-4'}`}>
                    {c.letter}
                  </span>
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center ${
                      c.trained
                        ? 'bg-state-success/20 border border-state-success/50'
                        : c.scheduled
                          ? 'border border-dashed border-white/20'
                          : 'border border-white/[0.10]'
                    } ${c.isToday && !c.trained ? 'ring-2 ring-brand-orange/70' : ''}`}
                  >
                    {c.trained && (
                      <svg
                        className="w-4 h-4 text-state-success"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={3}
                        aria-hidden="true"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
                      </svg>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="shrink-0 pl-4 border-l border-white/[0.08] text-center">
              <p className="font-display font-extrabold text-metric text-brand-orange leading-none tabular-nums">
                {trainedThisWeek}
                <span className="text-ink-4 text-title"> / 7</span>
              </p>
              <p className="text-ink-3 text-caption font-body mt-1">
                {trainedThisWeek === 1 ? 'Workout' : 'Workouts'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* NUTRITION AND HYDRATION, as the mockup lays them out.

          This was one line -- calories and protein -- and the note here said
          it was a summary and would stay one, so that Today did not become
          the Food dashboard a second time. The mockup asks for the three
          rings and water beside them, so that is what this is now. The card
          still LINKS to Food and still logs nothing but water: the meal list,
          the weekly chart and the editing all remain over there.

          Fats is green here. It was #64748B, the one colour left over from
          the 1.0 palette, which is why it looked washed out next to the
          other two. */}
      {!loading && fuel && (
        <div className="mb-5 grid grid-cols-[1.7fr_1fr] gap-3">
          <Link
            href="/studio/nutrition"
            className="px-4 py-4 rounded-card bg-surface-raised border border-white/[0.06] hover:border-white/[0.12] transition-colors duration-200"
          >
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-[0.18em]">
                Nutrition
              </p>
              <p className="text-ink-3 text-caption font-body tabular-nums shrink-0">
                <span className="text-white font-display font-bold">{fuel.kcal.toLocaleString()}</span>
                {' / '}
                {fuel.target.toLocaleString()} kcal
              </p>
            </div>
            <div className="mt-2 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-brand-orange rounded-full transition-[width] duration-700"
                style={{
                  width: `${Math.min(100, Math.round((fuel.kcal / Math.max(1, fuel.target)) * 100))}%`,
                }}
              />
            </div>
            <div className="mt-4 flex items-start justify-between gap-1">
              {[
                { label: 'Protein', current: fuel.protein, goal: fuel.proteinTarget, color: '#3478F6' },
                { label: 'Carbs', current: fuel.carbs, goal: fuel.carbsTarget, color: '#FF7825' },
                { label: 'Fats', current: fuel.fats, goal: fuel.fatsTarget, color: '#32D583' },
              ].map((m) => (
                <div key={m.label} className="flex flex-col items-center min-w-0">
                  <div className="relative">
                    <MacroRing current={m.current} goal={m.goal} color={m.color} size={58} />
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-white text-label font-display font-bold tabular-nums leading-none">
                        {m.current}
                        <span className="text-badge">g</span>
                      </span>
                      <span className="text-ink-4 text-badge font-body tabular-nums leading-none mt-0.5">
                        /{m.goal}
                      </span>
                    </div>
                  </div>
                  <span className="text-ink-3 text-badge font-body mt-1.5">{m.label}</span>
                </div>
              ))}
            </div>
          </Link>

          {/* Water. The only thing on this screen that writes anything, and
              it writes the same daily_logs row the Food screen does. Nobody
              has ever logged a single ounce, which the Food screen’s own
              note blames on it having been the last block on a 1,650-line
              page. Here it is above the fold. */}
          <div className="px-4 py-4 rounded-card bg-surface-raised border border-white/[0.06] flex flex-col">
            <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-[0.18em]">
              Water
            </p>
            <p className="text-white text-body font-body mt-2 tabular-nums">
              <span className="font-display font-bold text-heading">{waterOz ?? 0}</span>
              <span className="text-ink-3 text-label"> / {WATER_GOAL_OZ} oz</span>
            </p>
            <div className="mt-2 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-brand-blue rounded-full transition-[width] duration-700"
                style={{ width: `${Math.min(100, Math.round(((waterOz ?? 0) / WATER_GOAL_OZ) * 100))}%` }}
              />
            </div>
            <button
              type="button"
              disabled={waterOz === null || savingWater}
              onClick={async () => {
                if (!myUserId || waterOz === null) return
                const next = waterOz + 8
                setWaterOz(next)
                setSavingWater(true)
                try {
                  await setWater(myUserId, next)
                } catch (err) {
                  /* Put it back. A glass the app forgot is worse than one it
                     never offered, because the number stays wrong all day. */
                  console.error('[Today] water could not be saved:', err)
                  setWaterOz(waterOz)
                } finally {
                  setSavingWater(false)
                }
              }}
              className="mt-auto w-full min-h-tap flex items-center justify-center gap-1.5 rounded-control bg-brand-bluefill/15 border border-brand-blueink/30 text-brand-blueink text-label font-display font-bold hover:bg-brand-bluefill/25 active:scale-[0.98] transition-all duration-200 disabled:opacity-40"
            >
              <span aria-hidden="true">+</span> 8 oz
            </button>
          </div>
        </div>
      )}

      {alreadySubscribed && (
        <div className="mb-5 px-5 py-4 rounded-card bg-state-success/[0.08] border border-state-success/25">
          <p className="font-display font-bold text-label text-white">You&rsquo;re already subscribed</p>
          <p className="text-ink-2 text-body font-body mt-1 leading-relaxed">
            No need to pay again &mdash; your membership is active and everything below is yours. If something
            looks wrong, message Anthony on the Coach tab rather than signing up a second time.
          </p>
        </div>
      )}

      {/* One line about a lift that moved.
          Not a chart and not a Progress tab. A chart invites study; this is
          read on the way past. It needs a LOADED movement with four sessions
          behind it that genuinely went up, which is why it is usually absent
          — the unfiltered version of this feature wanted to congratulate a
          client on gaining 145 lbs at the Inverted Row, which is a row you do
          hanging under a bar. See lib/progress-lines.ts.
          The week streak is not repeated here: it is already in the greeting
          at the top of this screen. */}
      {!loading && lift && (
        <p className="mb-5 px-5 py-3.5 rounded-card bg-white/[0.03] border border-white/[0.08] text-ink-2 text-body font-body">
          {lift}
        </p>
      )}

      {/* RECENT ACHIEVEMENT, from the mockup. Gold, because it is the one
          thing on this screen that is purely good news.

          It shows only a real row from exercise_prs. The mockup’s own figure
          is an illustration -- its two screens disagree with each other about
          the same lift -- so nothing here is seeded or rounded up. No PR in
          the last fortnight means no card. */}
      {!loading && freshPR && (
        <Link
          href="/studio/progress"
          className="mb-5 flex items-center gap-3.5 px-5 py-4 rounded-card bg-brand-gold/[0.07] border border-brand-gold/35 hover:border-brand-gold/55 transition-colors duration-200"
        >
          <svg className="w-8 h-8 shrink-0 text-brand-gold" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M6 3h12v2h3v3a4 4 0 0 1-4 4h-.35A6 6 0 0 1 13 15.9V18h3v3H8v-3h3v-2.1A6 6 0 0 1 7.35 12H7a4 4 0 0 1-4-4V5h3V3Zm0 4H5v1a2 2 0 0 0 1 1.73V7Zm12 0v2.73A2 2 0 0 0 19 8V7h-1Z" />
          </svg>
          <div className="min-w-0 flex-1">
            <p className="text-brand-gold text-caption font-display font-bold uppercase tracking-[0.18em]">
              Recent achievement
            </p>
            <p className="text-white text-body font-display font-bold mt-0.5 truncate">
              New personal record
            </p>
            <p className="text-ink-2 text-label font-body mt-0.5 truncate tabular-nums">
              {freshPR.exercise_name} &mdash; {Number(freshPR.weight)} lbs × {Number(freshPR.reps)}
            </p>
          </div>
          <svg className="w-5 h-5 shrink-0 text-ink-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m9 5 7 7-7 7" />
          </svg>
        </Link>
      )}

      {/* KID STRIKER, from the mockup. He is also a tab, so this is a second
          door to the same room -- which the mockup asks for, and which is
          defensible here for one reason: in five months not one client has
          ever started a conversation with him. Nobody is finding the tab.

          The line is an invitation, not an insight. A generated "here is what
          to focus on" would have to come from somewhere, and inventing one
          would be the app telling a client something no coach said. */}
      {!loading && (
        <div className="mb-5 flex items-center gap-3.5 px-4 py-4 rounded-card bg-surface-raised border border-white/[0.06]">
          <Image
            src="/kid-striker.webp"
            alt=""
            width={224}
            height={262}
            className="w-[52px] h-auto shrink-0 select-none"
          />
          <div className="min-w-0 flex-1">
            <p className="text-brand-orange text-label font-display font-bold">Kid Striker</p>
            <p className="text-ink-2 text-body font-body mt-0.5 leading-snug">
              Ask about your program, your targets, or why a lift was picked.
            </p>
          </div>
          <Link
            href="/studio/messages"
            className="shrink-0 min-h-tap px-4 flex items-center rounded-control bg-brand-bluefill text-white text-label font-display font-bold hover:bg-brand-bluefillhover active:scale-[0.98] transition-all duration-200"
          >
            Ask
          </Link>
        </div>
      )}

      {/* My Plan. The third question this screen answers.
          Today says what to do now and the card above says what is next; this
          is "where is my training plan", and until the Train tab came off the
          bar it was the only one of the three with a destination of its own.
          It goes to exactly where that tab went — /studio/programs, same six
          views, same back behaviour — so nothing was moved, only renamed to
          what a client would call it.
          Only shown once there IS a plan. Without one the card above is
          already a Pick Your Program button, and two of those is a choice
          about nothing. */}
      {!loading && myProgram && (
        <Link
          href="/studio/programs"
          className="group flex items-center justify-between gap-4 mb-5 px-5 py-4 rounded-card bg-surface-raised border border-white/[0.10] hover:border-white/[0.18] transition-colors duration-200"
        >
          <div className="min-w-0">
            <p className="font-display font-bold text-label text-white">My Plan</p>
            <p className="text-ink-3 text-label font-body mt-0.5 truncate">{myProgram.name}</p>
            {/* What is actually through this door.
                The card named the program and nothing else, so the only
                advertised way into training was the big Start button above —
                which goes straight into TODAY's session. A client who wanted
                legs instead, because the bench was busy, had no signposted way
                to choose: the week picker was through here, unmentioned.
                One line, because the gap was never the feature. */}
            <p className="text-ink-4 text-body font-body mt-1">
              Your week &middot; start any session
            </p>
          </div>
          <span className="shrink-0 text-ink-3 group-hover:text-white text-lg leading-none transition-colors duration-200" aria-hidden="true">
            &rsaquo;
          </span>
        </Link>
      )}

      {!loading && myUserId && <BillingPanel userId={myUserId} />}

      {!loading && isCoached(tier as Tier) && (
        <PlanPanel tier={tier as Tier} checkInDone={checkInDone} />
      )}

      {/* Coached tiers get a setup checklist. One of its steps is the coach
          assigning a program, which the client cannot do — without saying so,
          someone who has finished their half is left on an empty dashboard. */}
      {!loading && tier !== null && tier !== 'blueprint' && (
        <OnboardingChecklist state={setupState} />
      )}

      {/* Blueprint is self-serve: no onboarding form, no call. Point them
          straight at the program picker until they've chosen one. */}
      {!loading && tier === 'blueprint' && !myProgram && (
        <Link
          href="/studio/programs"
          className="group flex items-center justify-between gap-4 mb-6 px-5 py-4 rounded-card bg-brand-blue/10 border border-brand-blue/25 hover:bg-brand-blue/15 transition-colors duration-200"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-control bg-brand-blue/15 flex items-center justify-center shrink-0">
              <svg className="w-5 h-5 text-brand-blueink" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="m3.75 13.5 10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75Z" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="font-display font-bold text-label text-white">Pick your training program</p>
              <p className="text-ink-3 text-body font-body mt-0.5">Choose your goal, days per week, and gym or home. Your program is ready in seconds.</p>
            </div>
          </div>
          <span className="shrink-0 text-brand-blueink font-display font-bold text-label uppercase tracking-[0.12em] group-hover:translate-x-0.5 transition-transform">
            Choose →
          </span>
        </Link>
      )}

      {/* First-run nudge. A client who has a program but has never logged a
          session lands on a dashboard of zeros with nothing telling them what
          to do — which is where most of the ones who never started got stuck. */}
      {!loading && myProgram && !hasEverTrained && (
        <Link
          href="/studio/programs"
          className="group flex items-center justify-between gap-4 mb-6 px-5 py-4 rounded-card bg-brand-orange/10 border border-brand-orange/30 hover:bg-brand-orange/15 transition-colors duration-200"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-control bg-brand-orange/15 flex items-center justify-center shrink-0">
              <svg className="w-5 h-5 text-brand-orange" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 12h12M6 9v6m12-6v6M3.75 10.5v3m16.5-3v3" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="font-display font-bold text-label text-white">Start your first workout</p>
              <p className="text-ink-3 text-body font-body mt-0.5">
                Your program is ready. Open it, pick today&rsquo;s session, and log your first set — that&rsquo;s the whole thing.
              </p>
            </div>
          </div>
          <span className="shrink-0 text-brand-orange font-display font-bold text-label uppercase tracking-[0.12em] group-hover:translate-x-0.5 transition-transform">
            Start →
          </span>
        </Link>
      )}

      {/* Onboarding nudge (coaching tiers only): shown until the pre-call form
          is filled. Blueprint skips onboarding entirely. */}
      {!loading && needsOnboarding && tier !== 'blueprint' && (
        <Link
          href="/studio/onboarding"
          className="group flex items-center justify-between gap-4 mb-6 px-5 py-4 rounded-card bg-brand-orange/10 border border-brand-orange/25 hover:bg-brand-orange/15 transition-colors duration-200"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-control bg-brand-orange/15 flex items-center justify-center shrink-0">
              <svg className="w-5 h-5 text-brand-orange" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m2.25 12 3 3m0 0 3-3m-3 3v-6m-1.5-9H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="font-display font-bold text-label text-white">Fill out your onboarding form</p>
              <p className="text-ink-3 text-body font-body mt-0.5">Coach Anthony uses it to build your plan and prep your onboarding call. About 3 minutes.</p>
            </div>
          </div>
          <span className="shrink-0 text-brand-orange font-display font-bold text-label uppercase tracking-[0.12em] group-hover:translate-x-0.5 transition-transform">
            Start →
          </span>
        </Link>
      )}

    </div>
  )
}
