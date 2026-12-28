-- REACTIONS ON A POST.
--
-- ONE PER PERSON PER POST, enforced by the primary key rather than by the
-- interface. Somebody can change which one they picked; they cannot stack
-- three of them on one post, and a double-tap cannot inflate a count. The
-- brief asks to prevent duplicate events, and the cheapest place to prevent
-- one is the key.
--
-- THREE KINDS AND NO MORE, and all three mean the same thing in different
-- words: well done. There is deliberately no thumbs-down and no way to
-- express disapproval. A gym community where the feedback loop runs in both
-- directions is a place where a beginner posts once.
--
-- WHY NOT A COUNT COLUMN ON posts. A denormalised counter is a second thing
-- that can be wrong, and it goes wrong silently -- the number says 4 and the
-- rows say 3 and nobody notices for a month. With eighteen members and a
-- feed that pages twenty posts at a time, counting rows is free.
--
-- NOT ON COMMENTS, on purpose. A comment is already a reply; giving it its
-- own reactions adds a second scoreboard to a thread that has not had its
-- first conversation yet.

create table if not exists public.post_reactions (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id),
  constraint post_reactions_kind check (kind in ('respect', 'fired_up', 'congrats'))
);

create index if not exists post_reactions_by_post on public.post_reactions (post_id);

alter table public.post_reactions enable row level security;

-- Everybody signed in can see the counts; only you write your own.
drop policy if exists post_reactions_select on public.post_reactions;
create policy post_reactions_select on public.post_reactions
  for select using (auth.uid() is not null);

drop policy if exists post_reactions_write on public.post_reactions;
create policy post_reactions_write on public.post_reactions
  for all using (current_user_id() = user_id)
  with check (current_user_id() = user_id);
