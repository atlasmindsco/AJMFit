-- ============================================================================
-- AJM FIT — Foods a client actually likes
--
-- WHY. food_dislikes has existed since the preferences form; there has never
-- been a place to say what somebody WANTS. For a meal planner that is the
-- difference between a day that is nutritionally correct and a day somebody
-- eats, which is the only kind that works.
--
-- HOW IT IS USED, AND THE LIMIT ON IT. Likes are a RANKING BONUS, never a
-- filter. They can only reorder days that already hit the client's calories
-- and protein inside tolerance -- a day that misses the targets can never be
-- promoted over one that hits them because the client likes the chicken in it.
-- lib/meal-plan.ts enforces that and a verifier breaks if it stops being true.
--
-- This is deliberately weaker than dislikes, which hide a meal outright. A
-- preference for something is a reason to choose between equals; it is not a
-- reason to feed somebody the wrong amount of food.
--
-- Free text, matched the same way dislikes are: comma or newline separated,
-- terms of three characters or more. Nothing is parsed into a vocabulary,
-- because a client writing "the chicken and rice one" should not have to pick
-- from a list to be understood.
-- ============================================================================

begin;

alter table public.users
  add column if not exists food_likes text;

comment on column public.users.food_likes is
  'Free text, foods the client likes. A ranking bonus among days that already hit their targets -- never a filter, and never able to promote a day that misses them.';

commit;
