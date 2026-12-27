-- A DAILY READINESS CHECK, on the row that already exists for the day.
--
-- WHY HERE AND NOT A NEW TABLE. daily_logs already holds one row per client
-- per day and already carries water. Readiness is the same shape of fact --
-- something true of one person on one day -- so it belongs on the same row.
--
-- WHY NOT ON check_ins. That table is the WEEKLY coaching review: weight,
-- adherence, a win, an obstacle, and a reply from Anthony. "Should I go heavy
-- today" is a different question with a different lifetime, and answering it
-- once a week would make it useless.
--
-- WHAT THE RECORD SAYS BEFORE WE START. check_ins has existed for months and
-- holds ZERO rows. daily_logs holds ONE. So this is a bet that a five-tap
-- card on the Today screen gets answered where a weekly form did not, and the
-- honest way to settle it is to look at how many of these columns are still
-- null in a month. Nothing in the app assumes they will be filled in.
--
-- EVERY COLUMN IS NULLABLE, deliberately. The brief asks for the check to be
-- optional and quick, which means a client must be able to answer two
-- questions and leave the rest, and the scoring has to cope with that. A
-- NOT NULL here would quietly turn "I skipped it" into a number.

alter table public.daily_logs
  -- Hours, to one decimal. Sleep DURATION, which is a measurement.
  add column if not exists readiness_sleep_hours numeric(3,1),
  -- The five 1-5 scales. 1 is worst, 5 is best, for every one of them --
  -- including soreness and stress, where the plain-language direction is the
  -- opposite ("very sore" is bad). The UI labels each end so nobody has to
  -- work that out, and keeping the direction uniform means the score is a
  -- plain average rather than a mix of signs no one can check.
  add column if not exists readiness_sleep_quality smallint,
  add column if not exists readiness_energy smallint,
  add column if not exists readiness_soreness smallint,
  add column if not exists readiness_stress smallint,
  add column if not exists readiness_motivation smallint,
  -- Pain is NOT a 1-5 scale and is not averaged into anything. It is a flag
  -- that changes what the app is allowed to suggest: with pain reported, no
  -- advice to push, ever. Scales get averaged; this one gets obeyed.
  add column if not exists readiness_pain boolean,
  add column if not exists readiness_pain_note text,
  add column if not exists readiness_at timestamptz;

-- The scales are 1-5 and nothing else. Without this a typo or a bad client
-- write could put 50 in a column that the average then silently believes.
alter table public.daily_logs
  drop constraint if exists daily_logs_readiness_scales_1_5;
alter table public.daily_logs
  add constraint daily_logs_readiness_scales_1_5 check (
    (readiness_sleep_quality is null or readiness_sleep_quality between 1 and 5)
    and (readiness_energy is null or readiness_energy between 1 and 5)
    and (readiness_soreness is null or readiness_soreness between 1 and 5)
    and (readiness_stress is null or readiness_stress between 1 and 5)
    and (readiness_motivation is null or readiness_motivation between 1 and 5)
  );

-- Sleep in hours. 0 to 24 is not a judgement about what is healthy, it is the
-- range a number of hours in a day can occupy; 14 hours is unusual but real,
-- and 26 is a typo.
alter table public.daily_logs
  drop constraint if exists daily_logs_readiness_sleep_hours_range;
alter table public.daily_logs
  add constraint daily_logs_readiness_sleep_hours_range check (
    readiness_sleep_hours is null
    or (readiness_sleep_hours >= 0 and readiness_sleep_hours <= 24)
  );

comment on column public.daily_logs.readiness_pain is
  'Pain or discomfort reported. Never averaged into a score; suppresses any suggestion to push.';
