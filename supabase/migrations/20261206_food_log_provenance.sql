-- ============================================================================
-- AJM FIT — Record where a logged food's numbers came from
--
-- WHY. lib/food-recognition.ts already works out provenance for every lookup:
-- it resolves a photo or typed phrase into components, looks each one up in
-- USDA FoodData Central, falls back to the model's own estimate only where the
-- lookup fails, and returns a source of usda / mixed / gpt / off plus a
-- confidence. The add form shows the client a badge saying which one.
--
-- None of it was ever stored. food_logs.source has existed since the base
-- schema and addFoodLog never set it, so all 214 rows in production are null.
-- A USDA-verified number and a number the model guessed became the same row
-- the moment the client tapped Add.
--
-- WHAT IT COSTS TO NOT KNOW, measured on those rows. Reconciling each one
-- against its own macros at 4/4/9, the median disagreement is 3.5% — but split
-- by whether the name looks like a model-composed dish or a looked-up food,
-- the dish rows average 26.1% off and everything else averages 6.9%. Four
-- times the error, in exactly the rows this column would have marked. The
-- worst states 450 calories against macros summing to 924.
--
-- THE EXISTING ROWS ARE LEFT NULL ON PURPOSE. A backfill would mean guessing
-- provenance from a food name, and a guessed provenance is worse than an
-- admitted blank: it would be indistinguishable from a recorded one. Null
-- means "written before this was recorded", lib/food-log-quality.ts reports it
-- as such, and the column stays nullable for that reason.
--
-- NO CHECK CONSTRAINT ON source. The vocabulary lives in
-- lib/food-log-quality.ts (FOOD_LOG_SOURCES) and tools/verify-food-log-quality.ts
-- holds the two in step. A database constraint would mean a migration every
-- time a logging path is added, and would reject the row rather than the
-- deploy — the wrong failure, at the wrong time, in front of a client trying
-- to log a sandwich.
-- ============================================================================

begin;

alter table public.food_logs
  add column if not exists confidence text;

comment on column public.food_logs.source is
  'Where the numbers came from: usda (FoodData Central), off (Open Food Facts barcode), mixed (components part looked up, part estimated), gpt (fully estimated), manual (typed, no lookup), edited (looked up then hand-changed), repeat (copied from an earlier log). Null means the row predates provenance recording — do not backfill. Vocabulary is defined in lib/food-log-quality.ts.';

comment on column public.food_logs.confidence is
  'high / medium / low, as reported by the recognition pipeline for an estimated or partly estimated row. Null for a database lookup, where confidence is not a meaningful question, and for anything typed by hand.';

comment on column public.food_logs.calories is
  'Stated calories. NOT guaranteed to equal protein*4 + carbs*4 + fats*9: 14 of the 205 live rows with calories disagree with their own macros by more than 25%. lib/food-log-quality.ts reconcile() reports the gap and deliberately does not resolve it, because which of the two numbers is wrong is a judgement about the food and not something to overwrite a client''s log for.';

commit;
