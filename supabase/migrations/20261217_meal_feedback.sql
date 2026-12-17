-- What a client has told us about a meal, by pressing a button.
--
-- EXPLICIT ACTIONS ONLY. The brief is specific: do not infer allergies or
-- medical restrictions from behaviour, and do not treat missing data as
-- evidence of anything. So nothing writes to this table except a deliberate
-- press, and two things that look like signals are deliberately NOT recorded:
--
--   * Not logging a meal. A client who did not log breakfast may have eaten it
--     and not opened the app. Reading that as a dislike would be inventing a
--     preference out of silence.
--   * Pressing "show me another". That rejects a whole day, not any one meal
--     in it, and attributing it to five meals at once would be guessing which.
--
-- A SWAP is recorded, because choosing meal B over meal A is a real choice --
-- but it is weighted at a fraction of a button press, because it is ambiguous.
-- "Not today" and "never" look identical from here, and the stronger reading is
-- the one that quietly degrades somebody's plan.
--
-- WHAT THIS TABLE MAY NEVER DO. It never filters. A verdict of 'less' makes a
-- meal rank lower and nothing else -- it cannot hide a meal, and it cannot
-- empty a pool. Four vegan breakfasts exist; a client who presses "not for me"
-- on all four still gets one, ranked worst, rather than a refusal. The route to
-- "never show me this again" is the dislikes field in the preferences form,
-- which the client can see and undo. A button press is not allowed to become a
-- permanent invisible filter.
--
-- IT IS ALSO NOT AN ALLERGY. Nothing here is ever read as a restriction, shown
-- as one, or merged into the allergen list. Those come from the allergy
-- question and from nowhere else.

create table if not exists public.meal_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,

  -- The library meal id, as text rather than a foreign key: lib/meal-library.ts
  -- is code, not a table. A retired meal leaves a row that matches nothing,
  -- which is harmless and is why nothing cascades from here.
  meal_id text not null,

  -- 'more' or 'less'. No scale, no stars. A five-point rating invites a client
  -- to express a confidence they do not have about a meal they ate once.
  verdict text not null,

  -- 'button' = they pressed it about this meal. 'swap' = they chose a different
  -- meal over it. The second is weighted lower in lib/meal-feedback.ts.
  source text not null,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint meal_feedback_verdict_known check (verdict in ('more', 'less')),
  constraint meal_feedback_source_known check (source in ('button', 'swap')),
  constraint meal_feedback_meal_id_present check (length(trim(meal_id)) > 0),

  -- One verdict per meal per client. Pressing again replaces it, so a client
  -- cannot accumulate nine quiet votes against a meal they pressed once and
  -- then swapped past eight times.
  constraint meal_feedback_one_per_meal unique (user_id, meal_id)
);

create index if not exists meal_feedback_user_idx
  on public.meal_feedback (user_id, updated_at desc);

alter table public.meal_feedback enable row level security;

-- Same shape as meal_plans: the client, or a trainer acting for them.
drop policy if exists meal_feedback_owner_all on public.meal_feedback;
create policy meal_feedback_owner_all on public.meal_feedback
  for all
  using (public.current_user_id() = user_id or public.is_trainer())
  with check (public.current_user_id() = user_id or public.is_trainer());

comment on table public.meal_feedback is
  'Explicit per-meal preferences. Ranking only -- never a filter, never an allergy.';
comment on column public.meal_feedback.source is
  'button = pressed about this meal; swap = chose another over it, weighted lower';
