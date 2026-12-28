-- COMMUNITY CHALLENGES. Phase 3 of the community brief.
--
-- WHAT A CHALLENGE IS ALLOWED TO MEASURE, enforced by the database.
--
-- The brief lists what a community must never rank members by: lowest
-- calorie consumption, fastest weight loss, lowest body weight, longest
-- workout duration, excessive training volume, ignoring scheduled rest
-- days. It also says not to reward unnecessary additional workouts, and
-- not to reward eating less or extreme dietary behaviour.
--
-- Every one of those is an easy, obvious, tempting challenge to run in a
-- fitness app. "Who can lose the most this month" writes itself. So the
-- allowed goals are a CHECK constraint rather than a list in a comment or
-- a dropdown on a form: a weight-loss challenge cannot be STORED, whatever
-- a future screen, script or admin tool tries to put here. A rule that
-- lives only in the UI is one database insert away from being gone.
--
-- Both allowed goals measure a member against THEIR OWN prescribed plan,
-- which is the same metric the leaderboard moved to on 27 December and for
-- the same reason: a member training three days a week can complete a
-- challenge as fully as one training six, and nobody is rewarded for
-- training through a rest day.
--
--   plan_completion    -- what share of your own scheduled sessions you
--                         finished inside the window
--   weekly_consistency -- whether you trained in every week of the window
--
-- NOT A BADGE ECONOMY. The brief asks for "achievement badges" and
-- lib/milestones.ts says, deliberately, "No points, no badges". Those pull
-- in opposite directions and the existing principle wins: what is recorded
-- here is whether a member COMPLETED the challenge -- a fact, derived from
-- real sessions, the same as every other milestone in this app. There is
-- no points balance and no cosmetic to collect, because a reward for
-- something that did not matter teaches that none of the rewards mean
-- anything.

create table if not exists public.community_challenges (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 3 and 80),
  description text check (description is null or length(description) <= 500),
  -- Inclusive, both ends, and read as local dates the way every other date
  -- in this app is. See lib/dates.ts and localDateFor().
  starts_on date not null,
  ends_on date not null,
  goal_type text not null check (goal_type in ('plan_completion', 'weekly_consistency')),
  -- For plan_completion: the share of your own plan you must finish, as a
  -- percentage. Capped at 100 because more than your whole plan is not a
  -- thing to ask for -- that is the anti-volume rule again.
  goal_percent int check (goal_percent is null or goal_percent between 1 and 100),
  created_by uuid not null references public.users(id),
  created_at timestamptz not null default now(),
  -- NOT VISIBLE UNTIL PUBLISHED. The brief says to use feature flags where
  -- appropriate and not to release unfinished social functionality, so a
  -- challenge is drafted first and members see nothing until this is set.
  published_at timestamptz,
  check (ends_on >= starts_on),
  -- A window has to be long enough for a weekly measure to mean anything.
  check (ends_on - starts_on >= 6),
  -- plan_completion needs a target; weekly_consistency must not carry one.
  check (
    (goal_type = 'plan_completion' and goal_percent is not null)
    or (goal_type = 'weekly_consistency' and goal_percent is null)
  )
);

comment on table public.community_challenges is
  'Trainer-created challenges. goal_type is a CHECK constraint, not a convention: the metrics the brief forbids cannot be stored.';
comment on column public.community_challenges.published_at is
  'Null means drafted and invisible to members.';

-- WHO JOINS. Opting in, never automatic -- the same default as every other
-- community setting here.
create table if not exists public.challenge_participants (
  challenge_id uuid not null references public.community_challenges(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  -- Whether they finished, written once the window closes and derived from
  -- real sessions. Null means not yet decided.
  completed boolean,
  decided_at timestamptz,
  primary key (challenge_id, user_id)
);

comment on table public.challenge_participants is
  'Opt-in participation. The primary key makes a duplicate join impossible.';

alter table public.community_challenges enable row level security;
alter table public.challenge_participants enable row level security;

-- Members READ published challenges. Nobody but the trainer writes one:
-- "Do not allow ordinary members to impersonate administrators or coaches."
drop policy if exists community_challenges_read on public.community_challenges;
create policy community_challenges_read on public.community_challenges
  for select using (published_at is not null or public.is_trainer());

drop policy if exists community_challenges_write on public.community_challenges;
create policy community_challenges_write on public.community_challenges
  for all using (public.is_trainer()) with check (public.is_trainer());

-- A member joins and leaves their own entry, and reads who else is in a
-- challenge they can see. The trainer sees all of it.
drop policy if exists challenge_participants_own on public.challenge_participants;
create policy challenge_participants_own on public.challenge_participants
  for all using (public.current_user_id() = user_id or public.is_trainer())
  with check (public.current_user_id() = user_id or public.is_trainer());

drop policy if exists challenge_participants_read on public.challenge_participants;
create policy challenge_participants_read on public.challenge_participants
  for select using (
    public.is_trainer()
    or exists (
      select 1 from public.community_challenges c
      where c.id = challenge_id and c.published_at is not null
    )
  );

create index if not exists community_challenges_published
  on public.community_challenges (published_at, starts_on);
create index if not exists challenge_participants_by_user
  on public.challenge_participants (user_id);
