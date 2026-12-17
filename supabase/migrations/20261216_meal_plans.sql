-- ============================================================================
-- AJM FIT — Somewhere for a meal plan to live
--
-- WHY. The generator can assemble a day that lands on a client's own numbers,
-- and until now that day existed only for as long as the screen was open.
-- "Save a plan", "view my current plan" and "reuse a previous one" all need a
-- row. This is that row, and nothing more: there is no plan-management system
-- here, because the question the feature answers is "what should I eat today?"
-- and the newest row answers it.
--
-- WHAT IS STORED, AND WHY BOTH.
--
-- The meal ids, so the plan stays ACTIONABLE: swap a meal, log one, rebuild
-- the day, regenerate while honouring the same constraints. And a snapshot of
-- each meal's name and macros as they were at save time, so the plan stays
-- READABLE: a meal renamed, re-costed or retired from lib/meal-library.ts must
-- not silently change or blank out a day a client already decided to eat. The
-- brief asks that saved plans retain their original nutrition data, and ids
-- alone would not -- they would retain a pointer to whatever the data becomes.
--
-- Storing both means the two can disagree, which is the point. A saved plan
-- whose stored totals no longer match what its meals now produce is a fact
-- worth surfacing, not a conflict worth hiding. lib/meal-plan-store.ts reports
-- it rather than silently preferring one.
--
-- THE TARGETS IT WAS BUILT AGAINST are stored for the same reason. When a
-- client recalculates their macros, "your targets changed -- update your meal
-- plan?" is only answerable against the numbers the plan was actually built
-- for. Reading today's targets and comparing them to themselves would always
-- say nothing changed.
--
-- WHAT IT WAS FILTERED ON. built_for_pattern and built_for_allergens record
-- which diet and which allergies the plan was assembled under. They are NOT
-- the source used when regenerating -- that reads the live preferences, so a
-- correction takes effect immediately. They are provenance, and they exist for
-- one situation that would otherwise be dangerous: a client declares a new
-- allergy, and a plan saved last week is still sitting there, filtered on the
-- old list, looking exactly as safe as it did before. With these columns the
-- app can tell the difference. Without them it cannot.
-- ============================================================================

begin;

create table if not exists public.meal_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,

  -- The targets this plan was built to hit. See the note above: phase 6's
  -- "your targets changed" is unanswerable without them.
  target_calories integer not null,
  target_protein integer not null,
  target_carbs integer not null,
  target_fats integer not null,

  -- One object per meal, in the order they are eaten:
  --   { mealId, slot, servingFactor, name, calories, protein, carbs, fats }
  -- Ids to act on, the rest to read. lib/meal-plan-store.ts owns the shape and
  -- a verifier pins it.
  meals jsonb not null,

  -- The day's totals AS COMPUTED AT SAVE TIME, from the snapshot above. Not a
  -- convenience: this is the number the client agreed to eat, and it has to
  -- survive the library changing underneath it.
  total_calories integer not null,
  total_protein integer not null,
  total_carbs integer not null,
  total_fats integer not null,

  -- Provenance of the filtering. Null pattern means no restriction recorded.
  built_for_pattern text,
  built_for_allergens text[] not null default '{}',

  -- Null unless the plan was assembled for the client by the coach rather than
  -- by the client themselves, matching users.food_prefs_recorded_by. A plan
  -- built on a coach-recorded allergy answer inherits that caveat.
  built_by text,

  created_at timestamptz not null default now(),

  -- Guards. Each of these has been a real bug in something: a zero target
  -- divides by zero in the tolerance maths, a negative total is a sign error,
  -- and an empty meals array renders as a day with nothing in it rather than
  -- as the failure it is.
  constraint meal_plans_targets_positive check (
    target_calories > 0 and target_protein >= 0 and target_carbs >= 0 and target_fats >= 0
  ),
  constraint meal_plans_totals_sane check (
    total_calories >= 0 and total_protein >= 0 and total_carbs >= 0 and total_fats >= 0
  ),
  constraint meal_plans_has_meals check (
    jsonb_typeof(meals) = 'array' and jsonb_array_length(meals) > 0
  ),
  constraint meal_plans_built_by_known check (
    built_by is null or built_by = 'coach'
  )
);

-- The current plan is the newest row; history reads the same way.
create index if not exists meal_plans_user_idx
  on public.meal_plans (user_id, created_at desc);

comment on table public.meal_plans is
  'A saved day of food. Newest row per user is their current plan. Stores meal ids to act on and a snapshot of each meal to read, because the library changes and a saved plan must not.';
comment on column public.meal_plans.meals is
  'Array of { mealId, slot, servingFactor, name, calories, protein, carbs, fats }. Ids stay actionable, the snapshot stays readable.';
comment on column public.meal_plans.built_for_allergens is
  'What the plan was filtered against, not what to filter by now. Exists so a plan saved before a new allergy was declared can be identified as such.';

alter table public.meal_plans enable row level security;

-- A client's own plans are theirs: they save them, reload them and replace
-- them. Same shape as meals and food_logs in 0001, which is the established
-- pattern for a table keyed by user_id, and the trainer can see them because
-- building a plan for a client is a thing the coach portal already does.
drop policy if exists meal_plans_owner_all on public.meal_plans;
create policy meal_plans_owner_all on public.meal_plans
  for all
  using (public.current_user_id() = user_id or public.is_trainer())
  with check (public.current_user_id() = user_id or public.is_trainer());

-- NOTHING IS DELETED HERE, and no pruning job is added. A meal plan is a
-- nutrition record, and the standing rule is that members keep their
-- nutrition records -- including when they downgrade. History that grows is a
-- smaller problem than history that disappears; if it ever needs capping, cap
-- what is DISPLAYED.

commit;
