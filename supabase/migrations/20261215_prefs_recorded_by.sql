-- Who answered the food preferences form.
--
-- WHY. Fourteen of sixteen active clients cannot be given a generated meal
-- plan, and seven of those are blocked on one thing: nobody has ever asked
-- them what they cannot eat. `food_prefs_set_at` being null is what the meal
-- plan builder refuses on, deliberately -- an empty `allergens` array means
-- either "nothing to avoid" or "never asked", and only that timestamp tells
-- them apart.
--
-- The practical answer is that the coach asks on a call and records it. That
-- unblocks those seven today. But a coach ticking "no allergies" on somebody's
-- behalf is NOT the same evidence as the client ticking it themselves, and
-- once food_prefs_set_at is written the two become indistinguishable forever.
-- So this column keeps them apart.
--
-- NULL means the client answered it themselves, which is every existing row
-- and the stronger of the two. 'coach' means it was taken down on their
-- behalf. The meal plan says which, on every day it builds, because a day
-- resting on a secondhand allergy answer should look different to the person
-- sending it.
--
-- Nothing is backfilled. The two clients who have answered did answer, and
-- writing 'coach' over them to make the column tidy would be inventing a fact.

alter table public.users
  add column if not exists food_prefs_recorded_by text;

comment on column public.users.food_prefs_recorded_by is
  'Null = the client answered the food preferences form themselves. ''coach'' = a coach recorded their answer on their behalf, which is weaker evidence and is shown as such on any meal plan built from it.';

-- A fixed vocabulary, for the same reason `allergens` has one: a free-text
-- provenance field cannot be reasoned about, and a typo would read as a third
-- kind of answer that nothing handles.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'users_food_prefs_recorded_by_known'
  ) then
    alter table public.users
      add constraint users_food_prefs_recorded_by_known
      check (food_prefs_recorded_by is null or food_prefs_recorded_by = 'coach');
  end if;
end $$;
