-- A WEEKLY CHECK-IN IS SOMETHING THREE PLANS SELL, AND ONE DOES NOT
--
-- check_ins_insert read:
--     with check (public.current_user_id() = user_id or public.is_trainer())
--
-- Any signed-in customer could file a weekly check-in. The Blueprint is
-- $19.97 and promises no check-in; The Momentum is $154 and is sold on one.
-- The app hides the button for Blueprint, and nothing behind it said no, so
-- the boundary between a $19.97 plan and a $154 plan lived entirely in the
-- front end -- where anyone holding the public anon key can step around it.
--
-- WHY THIS FAILS OPEN
--
-- The dangerous mistake here is not letting a Blueprint client through. It is
-- blocking a client who IS paying. Six people are on expired blocks, a
-- webhook can be missed, and somebody onboarded by hand may have no
-- subscription row at all. A gate that stops a paying customer from using the
-- one thing their plan is sold on is worse than the leak it closes.
--
-- So this blocks ONLY on positive evidence: there is an active or trialing
-- subscription on a self-guided plan, AND no active or trialing subscription
-- on a plan that sells check-ins. Every other state -- no subscription row, a
-- coached subscription, both at once mid-upgrade, an unrecognised tier -- is
-- allowed through.
--
-- SELECT IS NOT TOUCHED. Someone who downgrades keeps every check-in they
-- ever filed; they simply cannot file new ones.
--
-- THE LIST BELOW IS TYPED OUT, AND THAT IS A LIABILITY
--
-- Postgres cannot import isCoached() from lib/tiers.ts, which derives the
-- answer from each plan's weeklyCheckIn promise. Typing the plans out here is
-- the same mistake that put a three-plan list in the application route and
-- another in four screens -- in the one place nobody reads.
--
-- verify-check-in-entitlement.ts therefore reads the list out of THIS FILE and
-- compares it against isCoached() for every plan in the catalog. If a fifth
-- plan is added, or a plan's promise changes, that check fails and names this
-- file. It is the only thing keeping the two in step.

create or replace function public.current_user_may_check_in()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not (
    exists (
      select 1
      from public.subscriptions s
      where s.user_id = public.current_user_id()
        and s.status in ('active', 'trialing')
        and s.tier = 'blueprint'
    )
    and not exists (
      select 1
      from public.subscriptions s
      where s.user_id = public.current_user_id()
        and s.status in ('active', 'trialing')
        and s.tier in ('momentum', 'accelerator', 'full-experience')
    )
  );
$$;

comment on function public.current_user_may_check_in() is
  'True unless the signed-in user is positively known to be on a self-guided plan. Fails open: no subscription row, a coached plan, or an unrecognised tier all return true. Kept in step with isCoached() by verify-check-in-entitlement.ts.';

revoke all on function public.current_user_may_check_in() from public;
grant execute on function public.current_user_may_check_in() to authenticated;

drop policy if exists check_ins_insert on public.check_ins;
create policy check_ins_insert on public.check_ins
  for insert
  with check (
    (public.current_user_id() = user_id and public.current_user_may_check_in())
    or public.is_trainer()
  );

-- submitCheckIn upserts on (user_id, week_of), so a correction takes the
-- UPDATE path. Gating insert alone would leave that path open the moment a
-- row existed.
drop policy if exists check_ins_update on public.check_ins;
create policy check_ins_update on public.check_ins
  for update
  using (
    (public.current_user_id() = user_id and public.current_user_may_check_in())
    or public.is_trainer()
  )
  with check (
    (public.current_user_id() = user_id and public.current_user_may_check_in())
    or public.is_trainer()
  );
