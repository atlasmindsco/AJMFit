-- A SET CAN BE A WARM-UP.
--
-- WHY. Nothing in this app has ever distinguished a warm-up from a working
-- set, so every set counted: toward volume, toward "last time", toward
-- progression, and toward personal records. The community brief says not to
-- count warm-up sets as achievements, and that was not possible to honour
-- because the fact was not recorded.
--
-- It also quietly distorted what was already here. An empty-bar set of 10
-- before a heavy triple is a third of the session's set count and none of
-- its work, and "your last top set was 45" is the wrong thing to beat.
--
-- EVERY EXISTING ROW IS false, AND THAT IS NOT A GUESS ABOUT THEM. There is
-- no way to tell retroactively which of the 2,589 sets already logged
-- were warm-ups; inferring it from a light weight would be inventing data
-- about real people's training. So the flag starts false everywhere and only
-- becomes true when somebody ticks it. History stays exactly as it reads
-- today, and the distinction starts from here.
--
-- WHAT A WARM-UP STILL DOES. It is recorded, it shows in the session
-- history marked as a warm-up, and it is evidence the client trained. What
-- it never does is count toward a record, a total, a target or a
-- leaderboard. That is the whole promise, and every read that aggregates
-- sets was changed in the same commit -- a flag the app ignores is worse
-- than no flag, because the tick says it will not count and it does.

alter table public.workout_sets
  add column if not exists is_warmup boolean not null default false;

comment on column public.workout_sets.is_warmup is
  'Ticked by the client while logging. Excluded from volume, totals, records, progression targets and the leaderboard; still shown in history and still proof the session happened.';

-- The aggregating reads filter on it alongside completed and
-- is_intensity_set, so it belongs in the same index shape those use.
create index if not exists workout_sets_counting
  on public.workout_sets (user_id, exercise_name)
  where completed = true and is_intensity_set = false and is_warmup = false;
