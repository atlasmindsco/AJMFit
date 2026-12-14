-- ============================================================================
-- AJM FIT — What happened AFTER somebody clicked Buy
--
-- WHY. public.checkout_attempts records every click on a buy button and keeps
-- the Stripe session id "so outcomes can be joined later" (its own comment).
-- Later never came. Thirteen months in, the only thing that can answer "did
-- this person pay" is tools/ops/checkout-funnel-report.mjs, which retrieves
-- each session from Stripe one at a time — and therefore needs a live secret
-- key, which the coach does not have and would not know what to do with. The
-- report has, as far as anything here can tell, never been run.
--
-- So on 13 Dec 2026 the measured position was: 62 sessions created in 30 days,
-- 53 of them not obviously a robot, and exactly one new subscription. 17 of
-- those clicks were for The Momentum, which has never been bought by anybody.
-- Nobody could say whether that is seventeen people changing their minds or a
-- checkout that does not work, because the outcome was never written down.
--
-- WHAT THIS CHANGES. Two columns, so the answer lives in our own database and
-- can be read by the dashboard with no Stripe key in the loop.
--
--   outcome     'open'    the session was created and Stripe has not yet said
--                         what became of it. NOT a synonym for abandoned.
--               'paid'    checkout.session.completed arrived for it.
--               'expired' checkout.session.expired arrived for it. THIS is
--                         abandonment, and it is the event nobody was
--                         listening for. Stripe expires an unpaid session
--                         about 24 hours after it is created and sends this,
--                         which means the whole funnel can be known without
--                         polling Stripe for anything.
--   outcome_at  when that event arrived.
--
-- WHY 'open' IS THE DEFAULT AND NOT 'abandoned'. A click made ten minutes ago
-- has not been abandoned; it is in progress. Defaulting to a failure would
-- have every report overstate abandonment by however many sessions are live
-- at the moment it runs, and the number would change depending on the hour it
-- was read. A row stays 'open' until Stripe says otherwise. The 62 rows that
-- already exist stay 'open' too — their outcome was genuinely never recorded,
-- and writing a guess into them would be inventing data. They can be
-- reconciled from Stripe by whoever has the key; see
-- tools/ops/reconcile-checkout-outcomes.mjs.
--
-- WHAT IS NOT STORED. No amount, no card details, no customer id, no email.
-- Whether a stranger finished paying is all this is for, and the paid ones
-- already appear in public.subscriptions with everything else about them.
-- ============================================================================
begin;

alter table public.checkout_attempts
  add column if not exists outcome text not null default 'open',
  add column if not exists outcome_at timestamptz;

-- Added separately and guarded, because `add column if not exists` does not
-- re-add a constraint to a column that is already there.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.checkout_attempts'::regclass
      and conname = 'checkout_attempts_outcome_known'
  ) then
    alter table public.checkout_attempts
      add constraint checkout_attempts_outcome_known
      check (outcome in ('open', 'paid', 'expired'));
  end if;
end $$;

-- The dashboard asks "the last N days, grouped by outcome", every time it
-- loads. Without this that is a sequential scan of the whole table.
create index if not exists checkout_attempts_outcome_idx
  on public.checkout_attempts (outcome, created_at desc);

-- RLS is unchanged: the trainer-only read policy already covers these columns,
-- and the webhook writes with the service role. A visitor must never be able
-- to read how many people are abandoning checkout.

commit;
