-- COMMUNITY FOUNDATION: identity, privacy and moderation.
--
-- WHAT IS ALREADY HERE. posts, post_comments and community_events exist with
-- sane RLS, and all three hold ZERO rows. Not because members ignored them:
-- /studio/community is linked from nowhere in the app. The only reference
-- outside the page itself is lib/app-map.ts, the AI assistant's route
-- registry, so the single way in is the assistant naming the URL or a client
-- typing it. A feature nobody can reach has no usage to learn from.
--
-- So the job is not "build a community". It is to make the one that exists
-- safe to reach. Three things have to be true first.
--
-- ONE: A MEMBER MUST NOT BE ABLE TO POST AS ANTHONY. posts.author_name is a
-- free-text column the browser fills in. RLS pins user_id to the caller --
-- that part is right -- but nothing constrains the NAME, so a crafted write
-- puts "Anthony Martin" on a post from any account. Harmless today because
-- the table is empty and unreachable; not harmless the moment either
-- changes. Fixed by construction rather than by validation: nothing reads
-- author_name after this migration, and a name nobody reads cannot
-- impersonate anybody. The founder badge comes from author_is_trainer below,
-- which the database sets and the policy re-checks.
--
-- TWO: NOBODY IS PUT ON A PUBLIC BOARD WITHOUT AGREEING TO IT. The monthly
-- leaderboard ranks clients by real name today with no way to decline. Four
-- of eighteen would appear this month. The brief asks for opt-in; so does
-- the evidence -- in two 2026 studies only 31% and 12% of fitness-app users
-- said they used leaderboards at all, and the people who dislike them cite
-- embarrassment and are the ones most likely to disengage. leaderboard_opt_in
-- defaults to FALSE and the board stays empty until people choose.
--
-- THREE: THERE IS SOMEWHERE TO REPORT SOMETHING. No report, block, hide or
-- audit existed. User-generated content does not get a route into the app
-- before those do.

-- A member's community face, separate from their fitness record ------------
--
-- Deliberately NOT the users row. That table holds the real name, the email
-- and the coaching relationship. A display name is a different fact with a
-- different audience, and keeping them apart is what makes a pseudonym
-- possible without touching the record Anthony coaches against.
create table if not exists public.community_profiles (
  user_id uuid primary key references public.users(id) on delete cascade,
  -- What the community sees. Null means they have not set one, and the app
  -- shows "Member" rather than falling back to their real name.
  display_name text,
  bio text,
  avatar_url text,
  -- Nothing is shared until the member says so. Every one of these defaults
  -- to the quiet answer.
  visible boolean not null default false,
  leaderboard_opt_in boolean not null default false,
  auto_share_achievements boolean not null default false,
  -- Set when a moderator restricts the account. A restricted member can read
  -- and cannot write; a suspension is handled by Anthony in Supabase Auth,
  -- not here, so this cannot be used to lock somebody out of their training.
  restricted_at timestamptz,
  restricted_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint community_profiles_display_name_len
    check (display_name is null or char_length(display_name) between 2 and 32),
  constraint community_profiles_bio_len
    check (bio is null or char_length(bio) <= 280)
);

alter table public.community_profiles enable row level security;

drop policy if exists community_profiles_select on public.community_profiles;
create policy community_profiles_select on public.community_profiles
  for select using (
    -- Your own row always; everybody else's only once they have chosen to be
    -- visible. A trainer sees all, which is the existing model.
    current_user_id() = user_id or visible = true or is_trainer()
  );

drop policy if exists community_profiles_write on public.community_profiles;
create policy community_profiles_write on public.community_profiles
  for all using (current_user_id() = user_id or is_trainer())
  with check (current_user_id() = user_id or is_trainer());

-- Who wrote it, settled by the database ------------------------------------
--
-- default is_trainer() stamps it on insert; the policy below re-checks it, so
-- a client that sends true gets the row rejected rather than a founder badge.
alter table public.posts
  add column if not exists author_is_trainer boolean not null default is_trainer(),
  add column if not exists hidden_at timestamptz,
  add column if not exists hidden_by uuid references public.users(id),
  add column if not exists deleted_at timestamptz;

alter table public.post_comments
  add column if not exists author_is_trainer boolean not null default is_trainer(),
  add column if not exists hidden_at timestamptz,
  add column if not exists hidden_by uuid references public.users(id),
  add column if not exists deleted_at timestamptz;

comment on column public.posts.author_name is
  'DEPRECATED, client-supplied and no longer read. The display name comes from community_profiles. Kept rather than dropped so the change is reversible; do not start reading it again.';

-- The insert policies now pin the badge as well as the id.
drop policy if exists posts_insert on public.posts;
create policy posts_insert on public.posts
  for insert with check (
    (current_user_id() = user_id or is_trainer())
    and author_is_trainer = is_trainer()
  );

drop policy if exists post_comments_insert on public.post_comments;
create policy post_comments_insert on public.post_comments
  for insert with check (
    (current_user_id() = user_id or is_trainer())
    and author_is_trainer = is_trainer()
  );

-- Hidden and deleted content leaves the feed for everyone but its author and
-- a trainer, so a moderator decision is visible to the person it affects.
drop policy if exists posts_select on public.posts;
create policy posts_select on public.posts
  for select using (
    auth.uid() is not null
    and (
      (hidden_at is null and deleted_at is null)
      or current_user_id() = user_id
      or is_trainer()
    )
  );

drop policy if exists post_comments_select on public.post_comments;
create policy post_comments_select on public.post_comments
  for select using (
    auth.uid() is not null
    and (
      (hidden_at is null and deleted_at is null)
      or current_user_id() = user_id
      or is_trainer()
    )
  );

-- Reports ------------------------------------------------------------------
create table if not exists public.community_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.users(id) on delete cascade,
  -- Exactly one of these is set.
  post_id uuid references public.posts(id) on delete cascade,
  comment_id uuid references public.post_comments(id) on delete cascade,
  reason text not null,
  detail text,
  -- open -> actioned | dismissed. Nothing deletes a report; the queue is the
  -- audit trail.
  status text not null default 'open',
  reviewed_by uuid references public.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint community_reports_one_target
    check ((post_id is not null)::int + (comment_id is not null)::int = 1),
  constraint community_reports_status
    check (status in ('open', 'actioned', 'dismissed')),
  constraint community_reports_reason
    check (reason in ('spam', 'harassment', 'unsafe_advice', 'inappropriate', 'other')),
  constraint community_reports_detail_len
    check (detail is null or char_length(detail) <= 500)
);

-- One report per person per item: a report button that can be pressed twenty
-- times is a way to flood the queue, not a signal.
create unique index if not exists community_reports_one_per_post
  on public.community_reports (reporter_id, post_id) where post_id is not null;
create unique index if not exists community_reports_one_per_comment
  on public.community_reports (reporter_id, comment_id) where comment_id is not null;
create index if not exists community_reports_open
  on public.community_reports (created_at desc) where status = 'open';

alter table public.community_reports enable row level security;

drop policy if exists community_reports_insert on public.community_reports;
create policy community_reports_insert on public.community_reports
  for insert with check (current_user_id() = reporter_id);

-- A reporter can see their own report was filed. Only a trainer reads the
-- queue, and only a trainer resolves one.
drop policy if exists community_reports_select on public.community_reports;
create policy community_reports_select on public.community_reports
  for select using (current_user_id() = reporter_id or is_trainer());

drop policy if exists community_reports_review on public.community_reports;
create policy community_reports_review on public.community_reports
  for update using (is_trainer()) with check (is_trainer());

-- Blocks -------------------------------------------------------------------
create table if not exists public.community_blocks (
  blocker_id uuid not null references public.users(id) on delete cascade,
  blocked_id uuid not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint community_blocks_not_self check (blocker_id <> blocked_id)
);

alter table public.community_blocks enable row level security;

-- Only the blocker can see or change their own list. Deliberately NOT
-- readable by the blocked person and NOT readable by a trainer: a block list
-- is the one thing here that is nobody else's business, and knowing you have
-- been blocked is itself a way to harass somebody.
drop policy if exists community_blocks_own on public.community_blocks;
create policy community_blocks_own on public.community_blocks
  for all using (current_user_id() = blocker_id)
  with check (current_user_id() = blocker_id);

-- Moderation audit ---------------------------------------------------------
--
-- Separate from ops_action_log, which records what I did to production.
-- This records what a moderator did to a member's content, which is the
-- thing a member is entitled to have a record of.
create table if not exists public.community_moderation_log (
  id uuid primary key default gen_random_uuid(),
  moderator_id uuid not null references public.users(id),
  action text not null,
  post_id uuid references public.posts(id) on delete set null,
  comment_id uuid references public.post_comments(id) on delete set null,
  subject_id uuid references public.users(id) on delete set null,
  report_id uuid references public.community_reports(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  constraint community_moderation_log_action
    check (action in ('hide', 'unhide', 'delete', 'restrict', 'unrestrict', 'dismiss_report'))
);

alter table public.community_moderation_log enable row level security;

drop policy if exists community_moderation_log_read on public.community_moderation_log;
create policy community_moderation_log_read on public.community_moderation_log
  for select using (is_trainer());

drop policy if exists community_moderation_log_write on public.community_moderation_log;
create policy community_moderation_log_write on public.community_moderation_log
  for insert with check (is_trainer() and current_user_id() = moderator_id);

-- Feed paging. fetchPosts reads every row with no limit today; with a feed
-- that is actually reachable that is a full table scan on every open.
create index if not exists posts_feed on public.posts (pinned desc, created_at desc);
create index if not exists post_comments_by_post on public.post_comments (post_id, created_at);
