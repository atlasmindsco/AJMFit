-- WHAT A MEMBER HAS ALREADY ANNOUNCED.
--
-- WHY A TABLE AT ALL. Milestones are DERIVED -- lib/milestones.ts recomputes
-- them from workouts, records and weigh-ins on every Progress load, which is
-- why they can never drift out of sync with the training. The cost of that
-- is that nothing remembers whether one has been shared, so an auto-share
-- would post "50 sessions" again on every single page load. The brief asks
-- for exactly this: prevent duplicate posts and duplicate achievement
-- events.
--
-- THE PRIMARY KEY IS THE GUARANTEE. (user_id, milestone_key) means a second
-- insert for the same milestone is refused by the database, not by whatever
-- the application happened to check first. A race between two tabs cannot
-- produce two posts.
--
-- post_id IS NULLABLE ON PURPOSE, and a null is meaningful: it marks a
-- milestone that is recorded as known but was never announced. That is what
-- opting in does to everything a member had already earned -- turning the
-- setting on starts from today and does not narrate their history to the
-- feed. See lib/achievements.ts.

create table if not exists public.community_achievements (
  user_id uuid not null references public.users(id) on delete cascade,
  milestone_key text not null,
  shared_at timestamptz not null default now(),
  -- set null, not cascade: deleting the post must not make the achievement
  -- eligible to be announced all over again.
  post_id uuid references public.posts(id) on delete set null,
  primary key (user_id, milestone_key)
);

comment on table public.community_achievements is
  'One row per milestone a member has already announced, or that was recorded as known when they opted in. The primary key is what makes a duplicate post impossible.';
comment on column public.community_achievements.post_id is
  'Null means recorded but never posted -- the backfill written when a member first opts in.';

alter table public.community_achievements enable row level security;

-- A member sees and writes only their own. Nothing here is interesting to
-- anybody else: the POST is the public artefact, not the ledger of it.
drop policy if exists community_achievements_own on public.community_achievements;
create policy community_achievements_own on public.community_achievements
  for all using (current_user_id() = user_id) with check (current_user_id() = user_id);

create index if not exists community_achievements_by_user
  on public.community_achievements (user_id);
