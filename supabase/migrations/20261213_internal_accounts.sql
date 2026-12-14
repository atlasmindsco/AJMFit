-- ============================================================================
-- AJM FIT — Marking an account that is not a customer
--
-- WHY, and it is a reporting bug rather than a tidiness one. The digest now
-- separates "has never trained" from "has gone quiet" (see
-- lib/coach-digest.ts), and the first list it produced put the developer's own
-- account at the top: joined 240 days ago, never trained, nothing assigned.
-- True of the row and meaningless as a coaching signal. A demo account sits in
-- the quiet list for the same reason.
--
-- That matters more than it looks. This codebase has already written down what
-- happens to an alarm with a permanent false entry in it: "an alarm that is
-- always on teaches the only person who reads it to scroll past the one time
-- it means something" (app/api/admin/cron-runs/route.ts). A never-trained list
-- whose worst row is the developer is that alarm.
--
-- WHY A COLUMN AND NOT A LIST OF NAMES IN THE CODE. This repository is public
-- and has already had nine client names and six real email addresses readable
-- in it, redacted on 10 Dec 2026 and still in its history. Hard-coding whose
-- account is internal would put two more names there permanently. A flag on
-- the row keeps the answer in the database where the rest of the personal data
-- already lives.
--
-- WHAT THIS CHANGES BY ITSELF: nothing. Every existing row defaults to false,
-- so every account stays a client until somebody says otherwise. Which
-- accounts are internal is Anthony's call and nobody else's; the flag is set
-- with tools/ops/mark-internal-account.mjs, by email, on --confirm.
--
-- `lib/growth.ts` has wanted this since it was written -- its funnel takes an
-- `isTestAccount` per client and nothing in production has ever been able to
-- supply one, because there was no source of truth for it. This is that
-- source. Wiring growth.ts up to it is not part of this change.
-- ============================================================================
begin;

alter table public.users
  add column if not exists is_internal boolean not null default false;

comment on column public.users.is_internal is
  'True for staff, developer and demo accounts: real rows that are not customers. Excluded from coaching reports. Never set automatically.';

-- The reports filter on it on every run, alongside status.
create index if not exists users_is_internal_idx
  on public.users (is_internal) where is_internal;

commit;
