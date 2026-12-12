-- THE APPLICATION FORM COULD NOT BE SUBMITTED FOR THE MOMENTUM
--
-- The Momentum went on sale and three layers validate the plan a person
-- picks. One of them was updated.
--
--   1. components/forms/IntakeForm.tsx  reads TIERS_ON_SALE   -- fixed
--   2. app/api/apply/route.ts           typed out three plans -- missed
--   3. this CHECK constraint            typed out three plans -- missed
--
-- So choosing The Momentum and pressing Submit returned 422 and showed the
-- customer "Please check your answers and try again." Nothing was wrong with
-- their answers. There was no answer that would work. A $154/month plan,
-- advertised on the pricing page, with an application form that could not be
-- completed.
--
-- Layer 2 is fixed in the same commit as this file. This is layer 3, and it
-- has to be applied BEFORE that commit deploys: with the route fixed and this
-- constraint still in place, the insert fails after the users row is already
-- written, which turns a dead end into a dead end plus an orphan record.
--
-- The constraint is found by what it does rather than by name, because an
-- inline CHECK is auto-named by Postgres and that name is not guaranteed.
-- verify-buy-paths now reads this file and fails if the plans listed here
-- ever disagree with TIERS_ON_SALE again.

do $$
declare
  c text;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.applications'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%tier%'
  loop
    execute format('alter table public.applications drop constraint %I', c);
  end loop;
end $$;

alter table public.applications
  add constraint applications_tier_check
  check (tier in ('blueprint', 'momentum', 'accelerator', 'full-experience'));
