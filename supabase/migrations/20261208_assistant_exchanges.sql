-- ============================================================================
-- AJM FIT — What Kid Striker was asked, what it answered, and what the gate said
--
-- WHY. Brief section 17 ends its controlled recommendation workflow with
-- "record the decision", and there was nowhere to record one. Assistant
-- conversations lived entirely in React state in components/chat/CheaChat.tsx:
-- they existed while the panel was open and were gone when it closed. Nothing
-- was persisted, by design or otherwise.
--
-- THE SECOND REASON, which turned out to matter more. Usage of Kid Striker was
-- completely unmeasurable. The panel is not a route, so public.screen_views
-- never recorded it, and no table held a message. On 7 Dec 2026 a whole phase
-- of work was built on top of an assistant without being able to answer
-- "has anybody ever used this". That is the question this table answers first.
--
-- WHAT IS STORED AND WHAT IS NOT. The question and the answer, because the
-- decision is not auditable without them, and because what clients actually
-- ask is the most useful thing here for a coach. Alongside them: the gate's
-- verdict and codes from lib/assistant-validate.ts, which categories of the
-- client's own data were missing at the time, and which research findings were
-- retrieved. NOT stored: the full prompt, the rendered client-data block, or
-- any copy of the client's records. Those are reconstructible from the rows
-- they came from, and duplicating a client's training history into a second
-- table so a chatbot log can be self-contained is the wrong trade.
--
-- RETENTION IS NOT HANDLED HERE. Rows accumulate indefinitely and nothing
-- prunes them. That is a deliberate omission rather than an oversight: how
-- long a client's questions should be kept is Anthony's decision and belongs
-- in a privacy notice before it belongs in a cron job.
-- ============================================================================

begin;

create table if not exists public.assistant_exchanges (
  id uuid primary key default gen_random_uuid(),
  -- Whose conversation this is. For a coach-portal exchange this is Anthony's
  -- own users row, which is why asked_by_role exists rather than being
  -- inferred from the id.
  user_id uuid not null references public.users(id) on delete cascade,
  asked_by_role text not null default 'client',

  question text not null,
  -- What the client was actually shown. When the gate blocked the answer this
  -- holds the replacement, and model_answer holds what the model produced --
  -- otherwise a blocked answer would be unreviewable, which defeats the point
  -- of blocking it.
  answer text not null,
  model_answer text,

  -- lib/assistant-validate.ts. 'ok' | 'flag' | 'block'.
  verdict text not null default 'ok',
  validation_codes text[] not null default '{}',
  validation_notes text[] not null default '{}',

  -- Whether the client's own data reached the prompt at all, and what was
  -- absent. This is how "the assistant keeps saying it does not know" becomes
  -- a measurable fact about the roster rather than an impression.
  facts_supplied boolean not null default false,
  missing_categories text[] not null default '{}',
  -- RES-nnn ids retrieved from lib/research.ts for this question.
  findings_retrieved text[] not null default '{}',

  model text,
  created_at timestamptz not null default now()
);

create index if not exists assistant_exchanges_user_idx
  on public.assistant_exchanges (user_id, created_at desc);

-- The coach's review queue: anything the gate did not pass, newest first.
create index if not exists assistant_exchanges_verdict_idx
  on public.assistant_exchanges (verdict, created_at desc)
  where verdict <> 'ok';

comment on table public.assistant_exchanges is
  'One row per Kid Striker question and answer, with the safety gate verdict. Brief section 17 "record the decision", and the only measure of whether the assistant is used at all.';
comment on column public.assistant_exchanges.model_answer is
  'What the model produced when the gate blocked it. Null when nothing was blocked and answer is the model output as sent.';
comment on column public.assistant_exchanges.missing_categories is
  'Categories of section 17 customer information that were NOT RECORDED for this client at the time of asking.';

alter table public.assistant_exchanges enable row level security;

-- A client may read their own conversation: these are their own words and the
-- replies they were shown. Nothing in the app surfaces them yet, so this
-- policy is here for the day a "your questions" screen exists rather than
-- because something needs it now.
drop policy if exists assistant_exchanges_select_own on public.assistant_exchanges;
create policy assistant_exchanges_select_own on public.assistant_exchanges
  for select using (user_id = public.current_user_id() or public.is_trainer());

-- No insert, update or delete policy for anybody. Rows are written by the
-- chat route with the service role, which bypasses RLS; a client being able to
-- write their own audit trail would make it useless as one.

commit;
