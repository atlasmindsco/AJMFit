/**
 * Programs a client builds for themselves.
 *
 * These live in the SAME tables as the 68 AJM Fit programs, flagged by
 * `source = 'custom'` and owned via `created_by`. That is the whole point of
 * the design: `loadAssignedProgram` reads a custom program without knowing it
 * is custom, so logging, previous performance, progression targets, demos,
 * cues, the rest timer, substitutions, records and the rotation all work with
 * no changes at all.
 *
 * Writes go through RLS rather than a service-role endpoint. The builder
 * writes on every edit, and routing each one through a server route would mean
 * every route re-implementing "is this really your program" in application
 * code. The policies answer it once, in the database.
 */

import { boundsFor, targetRirFor } from '@/lib/rep-ranges'
import { fetchTrainingGoal } from '@/lib/onboarding'
import { supabase } from '@/lib/supabase'
import { fetchAssignmentStart } from '@/lib/programs'
import { renamesFor, planRenameOps, nextCopyName, type Rename } from '@/lib/day-renames'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any

/** How many programs one client may keep. A shelf, not a drawer. */
export const MAX_CUSTOM_PROGRAMS = 5

export interface CustomProgramRow {
  id: string
  name: string
  days_per_week: number | null
  created_at: string
  created_by: string
}

export interface BuilderExercise {
  /** Canonical name from the exercise library. Never free text. */
  exerciseName: string
  sets: number
  /** A RANGE, e.g. "8-12". Double progression needs one. */
  reps: string
  restSeconds: number
  notes?: string | null
  /**
   * Shared id for everything in one superset, null when it stands alone.
   * Becomes the A1/A2 series letters the execution view already parses.
   */
  supersetGroup?: string | null
}

export interface BuilderDay {
  name: string
  exercises: BuilderExercise[]
  /**
   * Stable identity for a day that already exists in the database.
   *
   * Without it a rename is indistinguishable from deleting a day and adding
   * another, which matters because one of those should carry workout history
   * across and the other must not. Set only when EDITING a saved program —
   * a copy has no history of its own to carry.
   */
  key?: string
}

export interface BuilderProgram {
  name: string
  days: BuilderDay[]
  /**
   * Home or gym, carried across from the program this one was copied from.
   *
   * THE DEFECT THIS CLOSES. `programs.location` is set on all 68 seeded
   * programs, 34 each way, and every rule in the app that cares about
   * equipment reads it. The insert below never wrote it, so every custom
   * program in production has location null — three live assignments sit on
   * one named "… · Gym (my version)" whose location column says nothing — and
   * every location-gated check silently skipped them.
   *
   * Carried, never asked. Copying the home Upper/Lower keeps 'home' because
   * that is already true of the thing being copied; a program built from a
   * blank slate keeps null, and lib/program-health.ts stays quiet about its
   * equipment rather than guessing. Putting the question in the builder is a
   * UI change and Anthony's call.
   */
  location?: 'home' | 'gym' | null
  /**
   * What this program trains for, in the TRAINING vocabulary that
   * programs.goal holds: muscle | strength | lean_out.
   *
   * The same null as `location`, and found the same way. All 68 seeded
   * programs set it — 26 muscle, 24 strength, 18 lean_out — and the insert
   * below never wrote it, so three live assignments sit on a program whose
   * goal column is empty. Those three cannot be compared against the client's
   * own goal by anything, and app/api/studio/blueprint/assign cannot match a
   * template to them.
   *
   * Carried from the copy first, and only then from the client's own recorded
   * goal. That order matters: writing the client's goal unconditionally would
   * blank the goal of a program copied from a blueprint whenever the client
   * has no nutrition goal set, which is eleven of eighteen of them.
   */
  goal?: 'muscle' | 'strength' | 'lean_out' | null
}

export interface LibraryProgram {
  id: string
  name: string
  days_per_week: number | null
  split: string | null
}

/**
 * The AJM Fit programs, as starting points.
 *
 * Every signed-in client can read these — the policy rewrite in the custom
 * programs migration kept that deliberately, because copying one is the whole
 * point. Their own custom programs are excluded: those are reachable from My
 * programs, and listing them here would offer "copy" where "edit" is meant.
 */
export async function fetchLibraryPrograms(): Promise<LibraryProgram[]> {
  // eq('blueprint') rather than neq('custom'): a NULL source would slip
  // through a <> comparison in Postgres, and the ownership constraint added
  // with the custom-programs migration treats NULL source as not-custom.
  const { data, error } = await db
    .from('programs')
    .select('id, name, days_per_week, split')
    .eq('source', 'blueprint')
    .order('days_per_week', { ascending: true })
    .order('name', { ascending: true })
  if (error) throw error
  return (data ?? []) as LibraryProgram[]
}

/** The client's own programs, newest first. */
export async function fetchMyCustomPrograms(userId: string): Promise<CustomProgramRow[]> {
  const { data, error } = await db
    .from('programs')
    .select('id, name, days_per_week, created_at, created_by')
    .eq('created_by', userId)
    .eq('source', 'custom')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as CustomProgramRow[]
}

/**
 * Read a program into the builder's shape.
 *
 * Works on ANY program the client can see — their own, or one of the 68 AJM
 * Fit ones. That is what makes "customise this program" the same code path as
 * "edit my program".
 *
 * `keepKeys` marks each day with its database id, which is what lets a later
 * save tell a rename from a delete-and-add. Pass it when EDITING a saved
 * program; leave it off when copying one, because a copy shares its day names
 * with the original and migrating history on those names would rewrite the
 * past of a program the client is not even editing.
 */
export async function loadIntoBuilder(
  programId: string,
  opts: { keepKeys?: boolean } = {}
): Promise<BuilderProgram | null> {
  const { data: prog, error: progErr } = await db
    .from('programs')
    .select('id, name, location, goal')
    .eq('id', programId)
    .maybeSingle()
  if (progErr) throw progErr
  if (!prog) return null

  const { data: days, error: daysErr } = await db
    .from('program_days')
    .select('id, day_index, name')
    .eq('program_id', programId)
    .order('day_index', { ascending: true })
  if (daysErr) throw daysErr
  const dayRows = (days ?? []) as Array<{ id: string; name: string }>
  if (dayRows.length === 0)
    return {
      name: prog.name as string,
      location: (prog.location as BuilderProgram['location']) ?? null,
      goal: (prog.goal as BuilderProgram['goal']) ?? null,
      days: [],
    }

  const { data: exs, error: exsErr } = await db
    .from('program_exercises')
    .select('program_day_id, order_index, exercise_name, sets, reps, rest_seconds, notes, superset_group')
    .in('program_day_id', dayRows.map((d) => d.id))
    .order('order_index', { ascending: true })
  if (exsErr) throw exsErr

  const byDay = new Map<string, BuilderExercise[]>()
  for (const e of (exs ?? []) as Array<{
    program_day_id: string
    exercise_name: string
    sets: number | null
    reps: string | null
    rest_seconds: number | null
    notes: string | null
    superset_group: string | null
  }>) {
    const list = byDay.get(e.program_day_id) ?? []
    list.push({
      exerciseName: e.exercise_name,
      sets: e.sets ?? 3,
      reps: e.reps ?? '8-12',
      restSeconds: e.rest_seconds ?? 60,
      notes: e.notes,
      supersetGroup: e.superset_group,
    })
    byDay.set(e.program_day_id, list)
  }

  return {
    name: prog.name as string,
    location: (prog.location as BuilderProgram['location']) ?? null,
    goal: (prog.goal as BuilderProgram['goal']) ?? null,
    days: dayRows.map((d) => ({
      name: shortDayName(d.name),
      exercises: byDay.get(d.id) ?? [],
      ...(opts.keepKeys ? { key: d.id } : {}),
    })),
  }
}

/**
 * Carry workout history across a renamed day.
 *
 * Workout rows store the day's name, not its id, and the rotation matches on
 * that name — so a rename with no migration silently orphans every session
 * logged under the old one. The green ticks vanish, the lap restarts, and
 * "today" goes back to day one. Which is the whole reason renaming an active
 * program needed deciding before it could be allowed.
 *
 * Bounded to sessions from this program's first assignment onward. A client
 * who trained a Blueprint program with an "Upper A" day, then built their own
 * with an "Upper A" day, then renamed it, must not have the Blueprint sessions
 * relabelled — that would be rewriting the record of a program they are no
 * longer on. In production one client has exactly that shape: seven "Upper A"
 * sessions under a Lean Out program they left in September.
 *
 * Deliberately NOT bounded by `workouts.program_name`. That column holds a
 * display string snapshotted at log time, and it has already drifted in
 * production: one client's rows carry two different program names for a single
 * uninterrupted assignment. It cannot identify a program.
 */
export async function migrateDayNames(input: {
  userId: string
  programId: string
  renames: Rename[]
}): Promise<number> {
  const { userId, programId, renames } = input
  if (renames.length === 0) return 0

  // The earliest time this program was ever the client's. No assignment means
  // it was never trained, so there is no history to carry. Shared with the
  // rotation, which uses the same boundary for the same reason.
  const since = await fetchAssignmentStart(userId, programId)
  if (!since) return 0

  const touched = new Set<string>()
  for (const { from, to } of planRenameOps(renames)) {
    const { data, error } = await db
      .from('workouts')
      .update({ day_name: to })
      .eq('user_id', userId)
      .eq('day_name', from)
      .gte('started_at', since)
      .select('id')
    if (error) throw error
    // Counted as rows, not as updates: a sentinel hop touches the same row
    // twice and would otherwise be reported as two sessions moved.
    for (const row of (data ?? []) as Array<{ id: string }>) touched.add(row.id)
  }
  return touched.size
}

/**
 * Strip the "Day 1 — " prefix the library uses.
 *
 * Matches `shortName` in lib/blueprint.ts, because the name stored here is the
 * one the rotation will match workouts against. If the two disagreed, a copied
 * program would start with no history.
 */
function shortDayName(name: string): string {
  return name.replace(/^day\s*\d+\s*[—–-]\s*/i, '').trim() || name
}

/** Delete days, and with them their exercises, which cascade. */
async function removeDays(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  const { error } = await db.from('program_days').delete().in('id', ids)
  if (error) throw error
}

/**
 * Write a builder program to the database, replacing its content.
 *
 * Content is written afresh and the old then deleted, rather than diffed. A program
 * is at most six days of a handful of exercises, the delete cascades, and a diff would be
 * a lot of machinery to avoid writing forty small rows. Crucially this does
 * NOT touch workout history, which keys on exercise name rather than on these
 * rows.
 */
export async function saveCustomProgram(input: {
  userId: string
  program: BuilderProgram
  /** Omit to create; pass to overwrite an existing custom program. */
  programId?: string
  /**
   * The draft as it was loaded, so renamed days can carry their history.
   * Omit when creating — a new program has none.
   */
  original?: BuilderProgram
}): Promise<{ programId: string; sessionsMoved: number }> {
  const { userId, program } = input
  const trainable = program.days.filter((d) => d.exercises.length > 0).length

  /* The client's own goal, through the bridge in lib/goals.ts. Resolved here
     rather than further down, where it used to be, because the writes below
     now need it as well as the per-exercise effort target does. One fetch
     either way. */
  const trainingGoal = await fetchTrainingGoal(userId)

  /* What goes in programs.goal. The COPY's goal wins, and the client's own is
     only the fallback: a program copied from "Build Strength · Full Body"
     keeps strength even for the eleven of eighteen clients who have recorded
     no goal at all, where writing theirs would blank it. */
  const goalToWrite = program.goal ?? trainingGoal ?? null

  /* Old days stay until the new ones are safely in. This used to delete first
     and write second, so a connection lost between the two left the client
     with a program that had nothing in it. */
  let oldDayIds: string[] = []
  let indexBase = 0

  let programId = input.programId
  if (programId) {
    const { error } = await db
      .from('programs')
      .update({
        name: program.name,
        days_per_week: trainable,
        location: program.location ?? null,
        goal: goalToWrite,
      })
      .eq('id', programId)
    if (error) throw error
    const { data: oldDays, error: oldErr } = await db
      .from('program_days')
      .select('id, day_index')
      .eq('program_id', programId)
    if (oldErr) throw oldErr
    const old = (oldDays ?? []) as Array<{ id: string; day_index: number }>
    oldDayIds = old.map((d) => d.id)
    // (program_id, day_index) is unique, so the new days sit after the old.
    indexBase = old.reduce((m, d) => Math.max(m, d.day_index), 0)
  } else {
    const { data, error } = await db
      .from('programs')
      .insert({
        name: program.name,
        source: 'custom',
        created_by: userId,
        days_per_week: trainable,
        level: 'All Levels',
        split: 'Custom',
        // Carried from the program this was copied from. Null when built from
        // a blank slate, which keeps the equipment check quiet rather than
        // having it guess.
        location: program.location ?? null,
        goal: goalToWrite,
      })
      .select('id')
      .single()
    if (error || !data) throw error ?? new Error('Could not create program')
    programId = data.id as string
  }

  // History moves only after the program content is safely written. A rename
  // that succeeded against a save that then failed would leave history under a
  // name the program no longer has — the exact orphaning this exists to stop.
  const renames = input.original ? renamesFor(input.original.days, program.days) : []

  if (program.days.length === 0) {
    await removeDays(oldDayIds)
    const sessionsMoved = await migrateDayNames({ userId, programId, renames })
    return { programId, sessionsMoved }
  }

  let newDayIds: string[] = []
  try {
    const { data: dayRows, error: dErr } = await db
      .from('program_days')
      .insert(
        program.days.map((d, i) => ({
          program_id: programId,
          day_index: indexBase + i + 1,
          name: d.name,
          focus: null,
        }))
      )
      .select('id, day_index')
    if (dErr) throw dErr
    newDayIds = ((dayRows ?? []) as Array<{ id: string }>).map((d) => d.id)

    const idByIndex = new Map(
      ((dayRows ?? []) as Array<{ id: string; day_index: number }>).map((d) => [d.day_index, d.id])
    )

    /* The client's own goal, so the effort target is theirs rather than a
       middle value.

       targetRirFor has always branched on goal and has always been called with
       null, because this function had no goal in scope and the program itself
       does not carry one. The client does: users.nutrition_goal, which is the
       only place in the app a goal is actually recorded. It speaks the nutrition
       vocabulary, so fetchTrainingGoal puts it through the bridge in
       lib/goals.ts.

       It returns null for the client who said "maintain" and for the eleven of
       eighteen who have set no nutrition goal at all, and null is what
       targetRirFor already handles -- it falls back to 2, which is what every
       client got before this. So this can only make the number more specific,
       never less.

       Resolved at the top of this function now, because programs.goal needs it
       too. One fetch, two uses. */

    /* Record the rep range and effort target alongside the text.
       The seeded catalog carries these on all 1,400-odd prescriptions; a
       program built here did not, so the moment a client saved one they had a
       program the structured checks could not read. The text was right — the
       builder's presets are mostly ranges already — but the columns were
       empty, and anything that comes to rely on them would have been wrong
       about exactly the programs people made themselves.

       `boundsFor`, not `rangeFor`: this records what the client chose rather
       than widening it. Somebody who sets an exercise to 5 means 5. */
    const exerciseRows = program.days.flatMap((d, i) =>
      d.exercises.map((e, j) => {
        const bounds = boundsFor(e.reps)
        return {
          program_day_id: idByIndex.get(indexBase + i + 1),
          order_index: j + 1,
          exercise_name: e.exerciseName,
          sets: e.sets,
          reps: e.reps,
          rest_seconds: e.restSeconds,
          notes: e.notes ?? null,
          superset_group: e.supersetGroup ?? null,
          rep_min: bounds?.min ?? null,
          rep_max: bounds?.max ?? null,
          // The client's goal where they have one, the middle value where they
          // do not. It is a suggestion on a screen, not a rule.
          target_rir: bounds ? targetRirFor(trainingGoal) : null,
        }
      })
    )
    if (exerciseRows.length) {
      const { error: eErr } = await db.from('program_exercises').insert(exerciseRows)
      if (eErr) throw eErr
    }
  } catch (err) {
    // Put it back how it was. Best effort: if this fails too, the program
    // holds both copies, which the next Save tidies, and nothing is lost.
    if (input.programId) await removeDays(newDayIds).catch(() => {})
    else await db.from('programs').delete().eq('id', programId)
    throw err
  }

  /* Everything new is written, so the old content can go. Outside the block
     above on purpose: if the reply to this delete is lost, the old days may
     already be gone, and undoing the new ones would leave nothing at all. */
  await removeDays(oldDayIds)

  /* Back to 1..n. Only the order is ever read, so a failure here is cosmetic.
     Ascending, so each number is free by the time it is wanted. */
  if (indexBase > 0) {
    for (let i = 0; i < program.days.length; i++) {
      const { error: renumberErr } = await db
        .from('program_days')
        .update({ day_index: i + 1 })
        .eq('program_id', programId)
        .eq('day_index', indexBase + i + 1)
      if (renumberErr) break
    }
  }

  const sessionsMoved = await migrateDayNames({ userId, programId, renames })
  return { programId, sessionsMoved }
}

/**
 * Make a program the one the client is training on.
 *
 * Ends any open assignment first, which is how `program_assignments` has
 * always expressed "one active program".
 */
export async function activateCustomProgram(
  userId: string,
  programId: string,
  opts: {
    /**
     * True when this is the program they are already training, saved with
     * changes — not a move to a different program.
     *
     * It decides whether the block clock restarts. Activating used to insert
     * a bare row, so `assigned_at` defaulted to now and `block_weeks` to the
     * table default: editing the program you were six weeks into dropped you
     * back to week one for the crime of changing a rep range. Same bug the
     * travel switch was built to avoid, on the path people actually use.
     */
    continueBlock?: boolean
  } = {}
): Promise<void> {
  // What the current assignment knows, read BEFORE it is closed. Training
  // days come across either way: which days of the week someone trains is a
  // fact about their life, not a property of the program, and dropping them
  // silently re-opens the "which days do you train?" card they already
  // answered.
  const { data: current, error: currentErr } = await db
    .from('program_assignments')
    .select('assigned_at, block_weeks, training_days')
    .eq('user_id', userId)
    .is('ended_at', null)
    .order('assigned_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  // Unread, the client's training days and place in the block would be dropped.
  if (currentErr) throw currentErr
  const open = current as
    | { assigned_at: string; block_weeks: number | null; training_days: number[] | null }
    | null

  // `.select()` so the row count comes back. Without it this was a write that
  // could do nothing and say nothing: PostgREST reports an RLS-filtered update
  // as a successful update of zero rows, so for months starting a custom
  // program left the previous one open and returned cleanly. One client ended
  // up following two programs at once.
  const { data: ended, error: endErr } = await db
    .from('program_assignments')
    .update({ ended_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('ended_at', null)
    .select('id')
  if (endErr) throw endErr

  const { data: stillOpen, error: stillErr } = await db
    .from('program_assignments')
    .select('id')
    .eq('user_id', userId)
    .is('ended_at', null)
  if (stillErr) throw stillErr
  if ((stillOpen ?? []).length > 0) {
    // Refuse rather than add a second open program. Two live assignments make
    // block progress, the rotation boundary and the coach dashboard disagree
    // about what the client is even doing.
    throw new Error(
      `Could not end the current program (${(ended ?? []).length} ended, ${(stillOpen ?? []).length} still open).`
    )
  }

  const { error } = await db.from('program_assignments').insert({
    user_id: userId,
    program_id: programId,
    training_days: open?.training_days ?? null,
    ...(opts.continueBlock && open
      ? { assigned_at: open.assigned_at, block_weeks: open.block_weeks ?? undefined }
      : {}),
  })
  if (error) throw error
}

/**
 * Delete a custom program.
 *
 * Workout history is untouched: it keys on exercise name and day name, not on
 * these rows, so a client who deletes a program keeps every session they ever
 * logged against it.
 */
export async function deleteCustomProgram(programId: string): Promise<void> {
  const { error } = await db.from('programs').delete().eq('id', programId)
  if (error) throw error
}

/**
 * Copy one of the client's own programs.
 *
 * The honest way to try something without losing what works: duplicate the
 * 5-day, cut it to 4, keep both, train whichever suits the week. Deliberately
 * NOT a copy of the assignment — a duplicate is a program, not a switch, and
 * nothing changes about what they are training until they say so.
 *
 * The copy carries no day keys, so renaming a day on it migrates nothing. Its
 * history starts when it is first assigned, which is what the rename boundary
 * already assumes.
 */
export async function duplicateCustomProgram(userId: string, programId: string): Promise<string> {
  const source = await loadIntoBuilder(programId)
  if (!source) throw new Error('Could not read that program')
  // Their existing names, so a second duplicate becomes "(copy 2)" rather than
  // a second row with an identical name and no way to tell them apart.
  const mine = await fetchMyCustomPrograms(userId)
  const { programId: copy } = await saveCustomProgram({
    userId,
    program: { ...source, name: nextCopyName(source.name, mine.map((p) => p.name)) },
  })
  return copy
}

export async function renameCustomProgram(programId: string, name: string): Promise<void> {
  const { error } = await db.from('programs').update({ name }).eq('id', programId)
  if (error) throw error
}
