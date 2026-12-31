import { readAllRows, readOrThrow } from '@/lib/read-rows'
import { NextResponse } from 'next/server'
import { authoriseCron } from '@/lib/cron-auth'
import { findDuplicates, duplicateHeadline } from '@/lib/duplicate-subs'
import { createAdminClient } from '@/lib/supabase/admin'
import { sendMail } from '@/lib/email'
import { runNutritionReview } from '@/lib/nutrition-review-run'
import { TIER_EXPERIENCE } from '@/lib/tiers'
import { splitQuiet, neverTrainedLabel, neverTrainedHeadline } from '@/lib/coach-digest'
import type { Tier } from '@/lib/stripe/catalog'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const FALLBACK_COACH_EMAIL = 'anthony@ajmfit.com'

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)
const waitLabel = (d: number) => (d === 0 ? 'today' : d === 1 ? '1 day' : `${d} days`)

/**
 * Daily digest of everyone waiting on the coach: client messages he has not
 * ANSWERED, and pending applications. The safety net behind the per-message
 * email — if that one gets missed, this keeps surfacing it until he replies.
 *
 * "until he replies", not "until the thread is opened". It said the latter and
 * did the latter until 23 Dec 2026, and opening a message is not answering it.
 *
 * Sends NOTHING when there is nothing waiting. A digest that arrives every day
 * saying "all clear" is one you stop opening.
 *
 * Scheduled by vercel.json and by .github/workflows/cron.yml. Both
 * authenticate with a bearer CRON_SECRET; see lib/cron-auth. There is no
 * header fallback any more - this used to say the worst an unauthorized
 * caller could do was make the coach's digest arrive early, which was true
 * here and false of the three routes that copied the same check.
 */
export async function GET(request: Request) {
  try {
    return await run(request)
  } catch (err) {
    /* A read failed three times. Guessing from half the facts is how somebody
       who trained yesterday gets told they have gone quiet, so nothing goes
       out. */
    console.error('[cron/digest] stopped:', err)
    if (new URL(request.url).searchParams.get('dry') !== '1') {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const admin = createAdminClient() as any
        await admin.from('cron_runs').insert({ job: 'digest', summary: `stopped, nothing sent: ${String(err)}`, ok: false })
      } catch {
        // The error is already logged.
      }
    }
    return NextResponse.json({ ok: false, error: 'Could not read everything needed' }, { status: 500 })
  }
}

async function run(request: Request) {
  /* One door, in lib/cron-auth. Every route used to carry its own copy of
     this, and every copy fell back to the x-vercel-cron header when
     CRON_SECRET was unset - which is how production actually stood, so all
     four were reachable by anyone who sent that header. */
  const auth = authoriseCron({
    secret: process.env.CRON_SECRET,
    authorization: request.headers.get('authorization'),
  })
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  // The other two crons have had a dry mode from the start; this one did
  // not, so the only way to check it was to send Anthony a real email — which
  // is exactly what happened the first time it was exercised.
  const dryRun = new URL(request.url).searchParams.get('dry') === '1'

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = createAdminClient() as any

  const [
    allMsgRows,
    pending,
    { data: settings },
    awaitingCi,
    activeUsers,
    staleCheckouts,
  ] =
    await Promise.all([
      /* ALL messages, both directions -- not just the unread ones.
         Until 23 Dec 2026 this asked `.is('read_at', null)`, which is "has he
         OPENED it", and reading a message silenced it for good. Measured that
         day: all seven client messages ever sent were marked read, so the
         digest reported nobody waiting, while one client's last message had
         sat 186 days without a reply. Opening a message is not answering it,
         and the version that counts "opened" goes quietest exactly when
         somebody has been ignored longest.
         The check-in query four lines below had this right all along --
         `.is('coach_response', null)` asks whether he ANSWERED. These two sat
         side by side asking different questions. */
      readAllRows('messages', (from, to) =>
        admin
          .from('messages')
          .select('user_id, body, created_at, from_trainer')
          .order('created_at', { ascending: true })
          .order('id')
          .range(from, to)
      ),
      readOrThrow('applications', () =>
        admin
          .from('applications')
          .select('user_id, tier, created_at')
          .eq('status', 'pending')
          .order('created_at', { ascending: true })
      ),
      admin.from('coach_settings').select('email').limit(1).maybeSingle(),
      // Check-ins the coach has not replied to yet.
      readOrThrow('check-ins', () =>
        admin
          .from('check_ins')
          .select('user_id, submitted_at, energy, nutrition_adherence')
          .is('coach_response', null)
          .order('submitted_at', { ascending: true })
      ),
      /* created_at as well as id: a client who has never trained is
         described by how long they have been here, and nothing else.
         is_internal excluded: the developer's own account and a demo account
         are both status 'active' and neither is a customer, and the first
         never-trained list this produced was topped by the former -- 240 days,
         nothing assigned. Nothing is flagged until Anthony flags it, so this
         filter is a no-op on a fresh database. See
         supabase/migrations/20261213_internal_accounts.sql. */
      readOrThrow('clients', () =>
        admin.from('users').select('id, created_at').eq('status', 'active').eq('is_internal', false)
      ),
      /* THE ALARM THAT WAS MISSING.
         Every click on a buy button is recorded, and the webhook marks each
         one 'paid' or 'expired'. A Stripe checkout session expires within 24
         hours, so a row still 'open' two days later means the outcome never
         came back -- which is a webhook that is not arriving, not a customer
         who hesitated.
         Measured 23 Dec 2026: 113 sessions older than 48h were still open,
         63 of them created after recordOutcome shipped on 13 December, and
         outcome_at had NEVER been written -- not one row, in ten days. The app
         recorded 109 real-browser buy clicks and had no way to notice that it
         had stopped hearing how any of them ended.
         Bots excluded: a crawler hitting the link is not a lost sale. */
      readOrThrow('buy clicks', () =>
        admin
          .from('checkout_attempts')
          .select('created_at')
          .eq('outcome', 'open')
          .eq('looks_like_bot', false)
          .lt('created_at', new Date(Date.now() - 48 * 3600 * 1000).toISOString())
          .order('created_at', { ascending: true })
      ),
    ])

  /* Who is actually waiting: a client whose newest message has no reply from
     Anthony after it. Read state is not consulted at all.
     Computed here rather than in the query because "no later row from the
     other party" is not a filter PostgREST can express. The whole table is 18
     rows; if it ever grows past a few thousand this becomes a view. */
  const allMessages = (allMsgRows ?? []) as Array<{
    user_id: string
    body: string
    created_at: string
    from_trainer: boolean
  }>
  const lastReplyAt = new Map<string, number>()
  for (const m of allMessages) {
    if (m.from_trainer) lastReplyAt.set(m.user_id, Date.parse(m.created_at))
  }
  const awaitingReplyRows = allMessages.filter(
    (m) => !m.from_trainer && Date.parse(m.created_at) > (lastReplyAt.get(m.user_id) ?? -Infinity),
  )
  const pendingRows = (pending ?? []) as Array<{ user_id: string; tier: string; created_at: string }>
  const staleCheckoutRows = (staleCheckouts ?? []) as Array<{ created_at: string }>
  const checkInRows = (awaitingCi ?? []) as Array<{
    user_id: string
    submitted_at: string
    energy: number | null
    nutrition_adherence: number | null
  }>

  // Clients who have gone quiet. This is the piece the coach cannot spot without
  // opening every profile, which is exactly what the digest should remove.
  const activeRows = (activeUsers ?? []) as Array<{ id: string; created_at: string }>
  const activeIds = activeRows.map((u) => u.id)
  const joinedOf = new Map(activeRows.map((u) => [u.id, u.created_at]))
  const cutoff = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10)
  const recentWorkouts = await readAllRows<{ user_id: string }>('recent workouts', (from, to) =>
    admin
      .from('workouts')
      .select('user_id, date')
      .in('user_id', activeIds.length ? activeIds : ['00000000-0000-0000-0000-000000000000'])
      .gte('date', cutoff)
      .order('id')
      .range(from, to)
  )
  const trainedRecently = new Set(recentWorkouts.map((w) => w.user_id))
  const quietIds = activeIds.filter((id) => !trainedRecently.has(id))

  /* HAS THIS CLIENT EVER TRAINED, or only not lately?
     The quiet list above cannot tell the difference, and on 13 Dec 2026 six
     of its twelve names had never logged a workout in their lives -- one of
     them 239 days after joining -- all of them described as "no workout in
     10+ days". See lib/coach-digest.ts for why that is two bugs rather than a
     wording quibble.
     Paginated. PostgREST caps a page at 1,000 rows whatever limit you ask
     for, and a silent truncation here would report a client who HAS trained
     as one who never has -- the exact mistake this is correcting, made in the
     other direction. */
  const everWorkouts = quietIds.length
    ? await readAllRows<{ user_id: string; date: string }>('older workouts', (from, to) =>
        admin
          .from('workouts')
          .select('user_id, date')
          .in('user_id', quietIds)
          .order('date', { ascending: false })
          .order('id')
          .range(from, to)
      )
    : []
  /* Newest first, so the first row seen for a client is their latest session. */
  const lastWorkoutOf = new Map<string, string>()
  for (const w of everWorkouts) {
    if (!lastWorkoutOf.has(w.user_id)) lastWorkoutOf.set(w.user_id, w.date)
  }

  /* Whether anything has EVER been assigned, not whether a block is running.
     A client between blocks has had a program; a client with none has never
     had anything to open, and for them not training is our omission rather
     than their choice. */
  const assignedRows = await readAllRows('programs', (from, to) =>
    admin
      .from('program_assignments')
      .select('user_id')
      .in('user_id', quietIds.length ? quietIds : ['00000000-0000-0000-0000-000000000000'])
      .order('id')
      .range(from, to)
  )
  const everAssigned = new Set(
    ((assignedRows ?? []) as Array<{ user_id: string }>).map((r) => r.user_id)
  )

  /* Whether they have ever opened the app, which is a different question from
     whether they have ever trained. A client who signs in and looks around has
     found the door; one with no screen view ever has not. The digest said the
     same sentence about both until 23 Dec 2026. */
  const viewRows = await readAllRows('app opens', (from, to) =>
    admin
      .from('screen_views')
      .select('user_id')
      .in('user_id', quietIds.length ? quietIds : ['00000000-0000-0000-0000-000000000000'])
      .order('id')
      .range(from, to)
  )
  const everOpened = new Set(
    ((viewRows ?? []) as Array<{ user_id: string }>).map((r) => r.user_id)
  )

  const today = new Date().toISOString().slice(0, 10)
  const { neverTrained, lapsed } = splitQuiet(
    quietIds.map((id) => ({
      userId: id,
      lastWorkoutDate: lastWorkoutOf.get(id) ?? null,
      signedUpAt: joinedOf.get(id) ?? null,
      hasProgram: everAssigned.has(id),
      hasOpenedApp: everOpened.has(id),
    })),
    today
  )

  // Which of the quiet ones are owed the first move.
  //
  // "Anthony reaches out when something slips" is a Full Experience promise,
  // and until now it was a sentence on a panel with nothing behind it —
  // coachInitiates was declared and never read. A list of eight quiet names
  // is a prompt; a list that says which two of them are a commitment is the
  // promise actually being kept.
  const tierRows = await readOrThrow('plans', () =>
    admin
      .from('applications')
      .select('user_id, tier, created_at')
      .in('user_id', quietIds.length ? quietIds : ['00000000-0000-0000-0000-000000000000'])
      .order('created_at', { ascending: false })
  )
  const tierOf = new Map<string, Tier>()
  for (const r of (tierRows ?? []) as Array<{ user_id: string; tier: Tier }>) {
    if (!tierOf.has(r.user_id)) tierOf.set(r.user_id, r.tier)
  }
  const owedOutreach = (id: string) => {
    const tier = tierOf.get(id)
    return Boolean(tier && TIER_EXPERIENCE[tier]?.coachInitiates)
  }
  /* Those clients first: they are the ones where silence is a broken promise
     rather than a client drifting. Applied to both halves of the split, and
     within each half the order underneath it stays longest-neglected first --
     the section caps at five rows, so the order decides who he actually sees. */
  const outreachFirst = <T extends { userId: string }>(rows: T[]) =>
    [...rows].sort((a, b) => Number(owedOutreach(b.userId)) - Number(owedOutreach(a.userId)))
  const neverTrainedSorted = outreachFirst(neverTrained)
  const lapsedSorted = outreachFirst(lapsed)

  // Leave a trace either way.
  //
  // This job is the only thing in the system that reaches the coach without
  // him choosing to look, and until now there was no way to tell whether it
  // had run. Two client messages sat unread with no way to distinguish "the
  // digest reported them and it was missed" from "the digest never fired" —
  // two problems with completely different fixes.
  const heartbeat = async (summary: string) => {
    try {
      await admin.from('cron_runs').insert({ job: 'digest', summary, ok: true })
    } catch {
      // A missing log must never stop the digest going out.
    }
  }

  // The weekly nutrition review rides along on Mondays.
  //
  // It used to be a third scheduled job, and three is more than Vercel's Hobby
  // plan allows — the most likely reason none of the three has ever run, since
  // cron_runs is empty while the endpoints themselves answer correctly. Two
  // daily jobs work on every plan. The review's own route still exists for
  // running it by hand.
  //
  // Not on a dry run. The review writes: it applies new calorie targets to
  // clients. A dry run on a Monday used to do that for real while promising
  // to "decide everything, send nothing".
  if (!dryRun && new Date().getUTCDay() === 1) {
    try {
      const review = await runNutritionReview(admin)
      await admin.from('cron_runs').insert({
        job: 'nutrition-review',
        /* "reviewed" counted clients the engine could not assess at all. On
           every run so far that was all of them, so the record read
           "8 reviewed, 0 proposed" -- which sounds like eight people on track
           and was really nobody assessed. See NutritionReviewResult. */
        summary:
          `${review.clients} considered, ${review.evaluable} assessable, ` +
          `${review.proposed} proposed, ${review.applied} applied, ${review.escalated} escalated` +
          (review.insufficientData
            ? ` -- ${review.insufficientData} need more weigh-ins before anything can be judged`
            : '') +
          (review.skipped ? ` -- ${review.skipped} skipped` : ''),
        ok: true,
      })
    } catch (e) {
      // The digest is the coach's daily picture and matters more than this.
      console.error('[cron/digest] nutrition review failed', e)
      try {
        await admin.from('cron_runs').insert({ job: 'nutrition-review', summary: `failed: ${String(e)}`, ok: false })
      } catch {
        /* nothing more to do */
      }
    }
  }

  /* Named halves rather than `!quietIds.length`. The two are the same number
     today, and the whole point of this change is that "quiet" was one word
     covering two situations -- a guard that still speaks the old language is
     the thing that drifts when somebody stops computing the union. */
  if (
    !awaitingReplyRows.length &&
    !staleCheckoutRows.length &&
    !pendingRows.length &&
    !checkInRows.length &&
    !neverTrained.length &&
    !lapsed.length
  ) {
    // A dry run leaves no trace, or cron_runs would show a digest that never ran.
    if (dryRun) {
      return NextResponse.json({ ok: true, dryRun: true, wouldSend: null, reason: 'nothing waiting' })
    }
    await heartbeat('nothing waiting')
    return NextResponse.json({ ok: true, sent: false, reason: 'nothing waiting' })
  }

  const idSet: Record<string, true> = {}
  for (const r of awaitingReplyRows) idSet[r.user_id] = true
  for (const r of pendingRows) idSet[r.user_id] = true
  for (const r of checkInRows) idSet[r.user_id] = true
  for (const id of quietIds) idSet[id] = true
  const users = await readOrThrow('client names', () =>
    admin.from('users').select('id, name, email').in('id', Object.keys(idSet))
  )
  const byId = new Map(
    ((users ?? []) as Array<{ id: string; name: string; email: string }>).map((u) => [u.id, u])
  )

  // Oldest-first input means the first row per client is their longest wait.
  const threads: Record<string, { oldest: string; latest: string; count: number }> = {}
  for (const m of awaitingReplyRows) {
    const t = threads[m.user_id]
    if (t) {
      t.count++
      t.latest = m.body
    } else {
      threads[m.user_id] = { oldest: m.created_at, latest: m.body, count: 1 }
    }
  }

  const sorted = Object.keys(threads)
    .map((uid) => ({ uid, ...threads[uid] }))
    .sort((a, b) => new Date(a.oldest).getTime() - new Date(b.oldest).getTime())

  /**
   * Five names, then a count.
   *
   * At eleven clients every section fits. At fifty, with a normal spread of
   * drift, "gone quiet" alone is fifteen to twenty names every morning — and a
   * daily email of twenty names is one you stop reading, which costs more than
   * it ever saved. The digest is the only thing in this system that reaches
   * the coach without him choosing to look, so staying under fifteen seconds
   * to read matters more than being complete.
   *
   * Rows arrive already sorted by urgency, so the five shown are the five that
   * matter.
   *
   * EXCEPT IN "NEVER TRAINED", where on 13 Dec 2026 that stopped being true.
   * Anthony was asked whether to mark his developer and demo accounts internal
   * so they would drop out of these lists, and chose to leave them in. That is
   * his call and it stands. The mechanical consequence is that the top row of
   * "Never trained" is permanently his own developer -- 240 days, nothing
   * assigned, never a conversation anybody needs to have -- so at a cap of
   * five, one slot goes to a non-customer and one real client who is paying
   * and has never begun drops behind "+ 1 more". The dashboard shows three
   * clients ranked by who is waiting on a reply, which these people are not,
   * so "see the dashboard" does not reach them either.
   *
   * Hence NEVER_TRAINED_CAP. The argument above is about "gone quiet" at fifty
   * clients, where drift is continuous and the list refills every morning.
   * Never-trained is a different shape: it is bounded by how many people ever
   * signed up and did nothing, it shrinks the moment one of them trains, and
   * it is six today. Eight short rows is not the twenty-name email that
   * argument is about.
   */
  const SECTION_CAP = 5
  const NEVER_TRAINED_CAP = 8
  const section = (title: string, rows: string[], cap = SECTION_CAP) => {
    if (!rows.length) return ''
    const shown = rows.slice(0, cap)
    const hidden = rows.length - shown.length
    const more = hidden
      ? `<p style="margin:8px 0 0;color:#94a3b8;font-size:13px;">+ ${hidden} more — see the dashboard</p>`
      : ''
    return `<p style="margin:24px 0 8px;color:#F76B16;font-size:11px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;">${title}</p>${shown.join(
      ''
    )}${more}`
  }

  /* Plain words, not "webhook". He is not a developer, and an alert he
     cannot act on is the same as no alert. This says what was seen, what it
     usually means, and where he can check it. */
  const checkoutRows = staleCheckoutRows.length
    ? [
        `<div style="margin:0 0 6px;color:#1B2D50;font-size:14px;"><strong>${staleCheckoutRows.length} people clicked a buy button</strong> and the app never found out what happened next — the oldest was ${daysSince(staleCheckoutRows[0].created_at)} days ago.</div>` +
          `<div style="margin:0 0 6px;color:#64748B;font-size:13px;">Stripe is meant to tell the app whether each click was paid or ran out of time. Nothing has come back at all, which usually means Stripe has lost its connection to the site. That does not by itself mean somebody was charged or missed — but until it is fixed, a real sale would not create an account.</div>` +
          `<div style="margin:0 0 6px;color:#64748B;font-size:13px;">Worth a look in the Stripe dashboard, under Developers → Webhooks.</div>`,
      ]
    : []

  const messageRows = sorted.map((t) => {
    const u = byId.get(t.uid)
    const waiting = daysSince(t.oldest)
    const urgent = waiting >= 3
    return `<div style="padding:12px 0;border-bottom:1px solid #eef1f5;">
      <div style="color:#1B2D50;font-size:15px;font-weight:bold;">${escapeHtml(u?.name ?? 'Unknown client')}
        <span style="font-weight:normal;color:${urgent ? '#DC2626' : '#94a3b8'};font-size:13px;">
          · waiting ${waitLabel(waiting)}${t.count > 1 ? ` · ${t.count} messages` : ''}</span></div>
      <div style="color:#475569;font-size:14px;line-height:1.5;margin-top:4px;">${escapeHtml(
        String(t.latest ?? '').slice(0, 160)
      )}</div>
    </div>`
  })

  const applicationRows = pendingRows.map((a) => {
    const u = byId.get(a.user_id)
    return `<div style="padding:12px 0;border-bottom:1px solid #eef1f5;">
      <div style="color:#1B2D50;font-size:15px;font-weight:bold;">${escapeHtml(u?.name ?? 'Unknown applicant')}
        <span style="font-weight:normal;color:#94a3b8;font-size:13px;"> · ${escapeHtml(
          a.tier
        )} · waiting ${waitLabel(daysSince(a.created_at))}</span></div>
    </div>`
  })

  const checkInSectionRows = checkInRows.map((c) => {
    const u = byId.get(c.user_id)
    const low = [
      c.energy != null && c.energy <= 2 ? `energy ${c.energy}/5` : '',
      c.nutrition_adherence != null && c.nutrition_adherence <= 2 ? `nutrition ${c.nutrition_adherence}/5` : '',
    ].filter(Boolean)
    return `<div style="padding:12px 0;border-bottom:1px solid #eef1f5;">
      <div style="color:#1B2D50;font-size:15px;font-weight:bold;">${escapeHtml(u?.name ?? 'Unknown client')}
        <span style="font-weight:normal;color:#94a3b8;font-size:13px;"> · waiting ${waitLabel(
          daysSince(c.submitted_at)
        )}</span></div>
      ${low.length ? `<div style="color:#DC2626;font-size:13px;margin-top:2px;">${low.join(' · ')}</div>` : ''}
    </div>`
  })

  /* Never began. Its own section, above the lapses, because these are people
     paying for something they have not started -- and because three of the six
     have nothing assigned, which is not their doing. */
  const neverTrainedRows = neverTrainedSorted.map((c) => {
    const u = byId.get(c.userId)
    return `<div style="padding:12px 0;border-bottom:1px solid #eef1f5;">
      <div style="color:#1B2D50;font-size:15px;font-weight:bold;">${escapeHtml(u?.name ?? 'Unknown client')}
        <span style="font-weight:normal;color:${c.hasProgram ? '#94a3b8' : '#DC2626'};font-size:13px;"> · ${escapeHtml(
          neverTrainedLabel(c)
        )}</span>${owedOutreach(c.userId) ? '<span style="color:#C2410C;font-size:13px;font-weight:bold;"> · you reach out first</span>' : ''}</div>
    </div>`
  })

  /* Trained, then stopped. Now genuinely only that -- the label was a lie for
     half the names in this list until 13 Dec 2026. */
  const quietSectionRows = lapsedSorted.map((c) => {
    const u = byId.get(c.userId)
    return `<div style="padding:12px 0;border-bottom:1px solid #eef1f5;">
      <div style="color:#1B2D50;font-size:15px;font-weight:bold;">${escapeHtml(u?.name ?? 'Unknown client')}
        <span style="font-weight:normal;color:#94a3b8;font-size:13px;"> · last trained ${c.daysSinceWorkout} days ago</span>${owedOutreach(c.userId) ? '<span style="color:#C2410C;font-size:13px;font-weight:bold;"> · you reach out first</span>' : ''}</div>
    </div>`
  })

  /* Somebody paying twice.
     Found on 21 November, four months after Dana's started: three active
     subscriptions across two accounts, and nothing in the product able to
     notice. It goes FIRST in the headline because it is the only item here
     that is costing a client money every month it goes unnoticed.
     Detection only. Which subscription should end, and whether anyone is
     owed a refund, is a decision about somebody's money and stays with the
     coach. */
  const dupes = await (async () => {
    try {
      const [{ data: allUsers }, { data: allSubs }] = await Promise.all([
        admin.from('users').select('id, name, email'),
        admin.from('subscriptions').select('user_id, status, stripe_subscription_id'),
      ])
      return findDuplicates(allUsers ?? [], allSubs ?? [])
    } catch {
      // A digest that fails over a nice-to-have is a digest that stops
      // arriving, and the rest of it still matters.
      return []
    }
  })()

  const headline = [
    /* First on purpose. Everything else in this list is a person to get back
       to; this one is the shop door not reporting whether it opened. */
    staleCheckoutRows.length
      ? `${staleCheckoutRows.length} buy ${staleCheckoutRows.length === 1 ? 'click' : 'clicks'} with no result recorded`
      : '',
    duplicateHeadline(dupes) ?? '',
    checkInRows.length ? `${checkInRows.length} check-${checkInRows.length === 1 ? 'in' : 'ins'} to review` : '',
    sorted.length ? `${sorted.length} ${sorted.length === 1 ? 'client' : 'clients'} waiting on a reply` : '',
    /* Above "gone quiet", and counted separately from it. One number and one
       word covered both until now, and "12 gone quiet" is the sentence that
       let six people who had never begun hide inside a list of people who had
       stopped. This is the line he reads in the subject without opening it. */
    neverTrainedHeadline({ neverTrained, lapsed }) ?? '',
    lapsed.length ? `${lapsed.length} gone quiet` : '',
    pendingRows.length ? `${pendingRows.length} pending ${pendingRows.length === 1 ? 'application' : 'applications'}` : '',
  ]
    .filter(Boolean)
    .join(' · ')

  /* IS THIS EMAIL NEWS, OR YESTERDAY AGAIN?
     `headline` is the subject line. On 23 Dec 2026 the same subject had gone
     out 20 times in a row, 14-23 Dec, and the duplicate-subscription clause in
     it had not changed since 28 November. Twenty identical subject lines in an
     inbox do not read as twenty reports; they read as one, already seen. Zero
     of the twelve clients it names had a coach note against them.

     So the subject now says when nothing has moved. Nothing is removed and
     nothing is suppressed -- the mail still goes out every run with the full
     body, because deciding on his behalf which days are worth hearing about is
     exactly the wrong fix. It just stops a static report from impersonating a
     fresh one. cron_runs already stores each headline, so the history is free.

     Any failure here is swallowed: a missing comparison must never stop the
     digest going out. */
  let subjectPrefix = ''
  try {
    const { data: priorRuns } = await admin
      .from('cron_runs')
      .select('summary, ran_at')
      .eq('job', 'digest')
      .eq('ok', true)
      .order('ran_at', { ascending: false })
      .limit(60)
    const rows = (priorRuns ?? []) as Array<{ summary: string | null; ran_at: string }>
    if (rows.length && rows[0].summary === headline) {
      // Walk back while the headline is the same; the last match began the run.
      let streakStart = rows[0].ran_at
      for (const row of rows) {
        if (row.summary !== headline) break
        streakStart = row.ran_at
      }
      const days = Math.floor((Date.now() - Date.parse(streakStart)) / 86400000)
      subjectPrefix = days >= 1 ? `no change in ${days}d · ` : 'no change · '
    }
  } catch {
    // Comparison is a nicety. The digest matters more.
  }

  if (dryRun) {
    return NextResponse.json({ ok: true, dryRun: true, wouldSend: `${subjectPrefix}${headline}`, applications: pendingRows.length })
  }

  try {
    await sendMail({
      to: (settings?.email as string) || FALLBACK_COACH_EMAIL,
      subject: `AJM Fit — ${subjectPrefix}${headline}`,
      text: headline,
      html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0f1420;padding:32px 0;font-family:Arial,Helvetica,sans-serif;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;overflow:hidden;">
      <tr><td style="background:#1B2D50;padding:24px 32px;" align="center">
        <img src="https://ajmfit.com/_next/image?url=%2FAJMfit.png&w=96&q=75" width="44" height="44" alt="AJM Fit" style="display:block;margin:0 auto 8px;" />
        <div style="color:#ffffff;font-size:14px;font-weight:bold;letter-spacing:3px;text-transform:uppercase;">AJM FIT</div>
      </td></tr>
      <tr><td style="padding:28px 32px 8px;">
        <h1 style="margin:0 0 4px;color:#1B2D50;font-size:20px;font-weight:800;">${escapeHtml(headline)}</h1>
        ${section('Checkout needs a look', checkoutRows)}
        ${section('Check-ins to review', checkInSectionRows)}
        ${section('Waiting on a reply', messageRows)}
        ${section('Never trained', neverTrainedRows, NEVER_TRAINED_CAP)}
        ${section('Gone quiet', quietSectionRows)}
        ${section('Pending applications', applicationRows)}
      </td></tr>
      <tr><td style="padding:20px 32px 32px;">
        <a href="https://ajmfit.com/luffy/messages" style="display:inline-block;background:#1A7BFF;color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;padding:12px 24px;border-radius:8px;">Open the portal</a>
      </td></tr>
    </table>
  </td></tr>
</table>`,
    })
  } catch (e) {
    console.error('[cron/digest] email failed', e)
    try {
      await admin.from('cron_runs').insert({ job: 'digest', summary: `send failed: ${headline}`, ok: false })
    } catch {
      // Nothing more to do; the error is already logged.
    }
    return NextResponse.json({ ok: false, error: 'send failed' }, { status: 502 })
  }
  await heartbeat(headline)

  return NextResponse.json({ ok: true, sent: true, threads: sorted.length, applications: pendingRows.length })
}
