-- ============================================================================
-- AJM FIT: members may change only their own preferences on public.users
--
-- FOUND 31 December 2026. The users_update policy in 0001_auth_foundation.sql
-- lets a signed-in member update their own row, and RLS has no way to say
-- WHICH columns. So from the browser console, with nothing but their own
-- session, a member could run
--
--     supabase.from('users').update({ status: 'active' }).eq('id', myId)
--
-- and walk past the paywall, which is checked only in app/studio/layout.tsx.
-- The same call could set is_beta, email, nutrition_block_code (the health
-- screen's block), stripe_customer_id, is_internal, auth_id, their calorie
-- targets, or any other column on the row.
--
-- THE RULE, enforced here rather than in the UI: a request that arrives
-- through the API as a member (role `authenticated`) or as a visitor
-- (`anon`) may change only the columns the member's own screens write. Every
-- other column is protected, including columns added later, so a new column
-- is safe by default and has to be opted in on purpose.
--
-- What members legitimately write from the browser, found by reading every
-- client-side update to `users` on 31 Dec 2026:
--
--   timezone                         app/studio/settings/page.tsx
--   avatar_path                      lib/avatar.ts (ProfilePhoto)
--   eating_pattern, allergens,       lib/food-preferences.ts (FoodGuide)
--   allergen_notes, food_dislikes,
--   food_likes, food_prefs_set_at
--   updated_at                       written alongside the above
--
-- Everything else members see is written by server routes with the service
-- role (nutrition setup, program picker, Stripe, the apply form), and those
-- are not affected.
--
-- WHO IS NOT RESTRICTED
--   service_role  every server route that uses createAdminClient()
--   the trainer   app_metadata.role = 'trainer', the same public.is_trainer()
--                 the RLS policies use; /luffy sets status and is_beta from
--                 the browser with the trainer's own session
--   no JWT at all direct database connections: the SQL editor, migrations,
--                 tools/ops scripts on DATABASE_URL, and Supabase Auth itself
--                 (link_auth_user, and the auth_id set-null when an auth user
--                 is deleted)
--
-- INSERT. There is no insert policy on public.users, so RLS already refuses
-- a member or a visitor creating a row; the apply form, the Blueprint claim
-- and the Stripe webhook insert with the service role. The trigger refuses it
-- as well, so a permissive policy added later cannot reopen the hole by
-- itself.
--
-- A no-op is allowed: sending a protected column with the value it already
-- has does not raise. Only a change does.
--
-- The error is SQLSTATE 42501, which PostgREST returns as HTTP 403.
--
-- Idempotent. Run in the Supabase SQL editor for project xsmxenpynyusmiihtuex.
-- ============================================================================
begin;

create or replace function public.users_guard_member_writes()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  -- Columns a member may change on their own row. Keep in step with
  -- tools/verify-users-column-guard.ts, which fails if the browser code
  -- writes a column that is not listed here.
  member_writable constant text[] := array[
    'timezone',
    'avatar_path',
    'eating_pattern',
    'allergens',
    'allergen_notes',
    'food_dislikes',
    'food_likes',
    'food_prefs_set_at',
    'updated_at'
  ];
  claims jsonb := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  jwt_role text := coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), claims ->> 'role');
  old_rest jsonb;
  new_rest jsonb;
  changed text;
begin
  -- No JWT (a direct database connection) or the service role: unrestricted.
  if jwt_role is null or jwt_role = 'service_role' then
    return new;
  end if;

  -- The trainer manages every client row.
  if public.is_trainer() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    raise exception 'Only the server can create rows in public.users'
      using errcode = '42501';
  end if;

  old_rest := to_jsonb(old) - member_writable;
  new_rest := to_jsonb(new) - member_writable;
  if new_rest is distinct from old_rest then
    select string_agg(n.key, ', ' order by n.key)
      into changed
      from jsonb_each(new_rest) as n
     where n.value is distinct from old_rest -> n.key;
    raise exception 'Members cannot change these columns on public.users: %', changed
      using errcode = '42501',
            hint = 'Protected by 20261231_users_protected_columns.sql. Write it from a server route with the service role, or add it to member_writable if members really own it.';
  end if;

  return new;
end;
$$;

comment on function public.users_guard_member_writes() is
  'BEFORE INSERT OR UPDATE on public.users. A member (authenticated) or visitor (anon) may change only the columns in member_writable; service_role, the trainer and direct connections are not restricted. See 20261231_users_protected_columns.sql.';

drop trigger if exists users_guard_member_writes on public.users;
create trigger users_guard_member_writes
  before insert or update on public.users
  for each row execute function public.users_guard_member_writes();

commit;

-- ----------------------------------------------------------------------------
-- After applying, check it in the SQL editor. Each block runs as a member
-- would and rolls back, so nothing is changed. Replace the uuid with the
-- auth_id of a real, non-trainer client.
--
--   begin;
--   select set_config('request.jwt.claims',
--     '{"role":"authenticated","sub":"00000000-0000-0000-0000-000000000000"}', true);
--   set local role authenticated;
--   update public.users set timezone = 'America/Chicago'
--    where auth_id = '00000000-0000-0000-0000-000000000000';      -- expect UPDATE 1
--   update public.users set status = 'active'
--    where auth_id = '00000000-0000-0000-0000-000000000000';      -- expect ERROR 42501
--   rollback;
-- ----------------------------------------------------------------------------
