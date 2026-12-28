import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isTrainer, roleOf } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase/admin'
import { blockersOf, outcomesOf, headlineOf, rateOf, type Snapshot } from '@/lib/community-analytics'
import { localDateFor, DEFAULT_TIMEZONE } from '@/lib/reminders'

export const runtime = 'nodejs'
/* Never cached. A dashboard that answers "has anybody joined yet" with
   last week's number is worse than one that is slow. */
export const dynamic = 'force-dynamic'

/**
 * How the community is doing, and when it is doing nothing, why. Trainer
 * only.
 *
 * COUNTS, NEVER CONTENT. "Do not create unnecessary administrative access
 * to private member conversations." Every read here is a `head: true`
 * count or a tally of ids. No post body, no comment body, no message, no
 * coaching note and no member name is selected, so there is nothing in the
 * response for a bug to leak.
 *
 * A FAILED COUNT IS NOT ZERO. supabase-js returns its errors rather than
 * throwing, and a count that failed is unknown. Reporting it as zero would
 * manufacture the exact finding this screen exists to report -- an empty
 * community -- out of a dropped connection. Any failure is a 503.
 */

interface Counted {
  count: number | null
  error: unknown
}

export async function GET() {
  const supabase = await createClient()
  const { data: auth } = await supabase.auth.getUser()
  if (!isTrainer(auth?.user, roleOf(auth?.user))) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any
  const today = localDateFor(DEFAULT_TIMEZONE)
  const dayBefore = (n: number) => {
    const t = Date.parse(today + 'T00:00:00Z') - n * 86400000
    return new Date(t).toISOString().slice(0, 10)
  }
  /* Inclusive of today, so "last 7 days" is 7 days and not 8. */
  const from7 = dayBefore(6)
  const from28 = dayBefore(27)

  /* head: true asks for the count and NO ROWS. That is the privacy
     guarantee here, not a promise in a comment. */
  const n = (table: string, build?: (q: unknown) => unknown) => {
    const q = db.from(table).select('*', { count: 'exact', head: true })
    return (build ? build(q) : q) as Promise<Counted>
  }

  const [
    members,
    profiles,
    named,
    visible,
    onBoard,
    sharing,
    restricted,
    posts,
    postsByCoach,
    comments,
    reactions,
    challenges,
    published,
    joins,
    announced,
    openReports,
  ] = await Promise.all([
    n('users'),
    n('community_profiles'),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    n('community_profiles', (q: any) => q.not('display_name', 'is', null)),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    n('community_profiles', (q: any) => q.eq('visible', true)),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    n('community_profiles', (q: any) => q.eq('leaderboard_opt_in', true)),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    n('community_profiles', (q: any) => q.eq('auto_share_achievements', true)),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    n('community_profiles', (q: any) => q.not('restricted_at', 'is', null)),
    n('posts'),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    n('posts', (q: any) => q.eq('author_is_trainer', true)),
    n('post_comments'),
    n('post_reactions'),
    n('community_challenges'),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    n('community_challenges', (q: any) => q.not('published_at', 'is', null)),
    n('challenge_participants'),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    n('community_achievements', (q: any) => q.not('post_id', 'is', null)),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    /* status = 'open', NOT a resolved_at timestamp. community_reports has
       no such column, and the query I first wrote would have returned a 503
       on every load in production -- caught by probing the real schema
       rather than by trusting what the shape of the table ought to be.
       lib/community-moderation.ts reads the same value. */
    n('community_reports', (q: any) => q.eq('status', 'open')),
  ])

  const all = [
    members, profiles, named, visible, onBoard, sharing, restricted,
    posts, postsByCoach, comments, reactions, challenges, published, joins,
    announced, openReports,
  ]
  if (all.some((r) => r.error || r.count == null)) {
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }

  /* Training is counted by DISTINCT PERSON, which a head-count cannot do,
     so these two read ids and nothing else. Same bar as the leaderboard,
     the week streak and the weekly report: ended, at least one set, no
     warm-ups. A row exists the moment a session is opened. */
  const trainedSince = async (from: string) => {
    const { data, error } = await db
      .from('workouts')
      .select('user_id, workout_sets!inner(id)')
      .eq('workout_sets.is_warmup', false)
      .not('ended_at', 'is', null)
      .gte('date', from)
      .lte('date', today)
      .limit(1, { foreignTable: 'workout_sets' })
      .limit(2000)
    if (error || !data) return null
    const rows = data as Array<{ user_id: string }>
    return { people: new Set(rows.map((r) => r.user_id)).size, sessions: rows.length }
  }
  const trainedEverRead = async () => {
    const { data, error } = await db
      .from('workouts')
      .select('user_id, workout_sets!inner(id)')
      .eq('workout_sets.is_warmup', false)
      .not('ended_at', 'is', null)
      .limit(1, { foreignTable: 'workout_sets' })
      .limit(5000)
    if (error || !data) return null
    return new Set((data as Array<{ user_id: string }>).map((r) => r.user_id)).size
  }

  const [w7, w28, ever] = await Promise.all([trainedSince(from7), trainedSince(from28), trainedEverRead()])
  if (!w7 || !w28 || ever == null) {
    return NextResponse.json({ error: 'unavailable' }, { status: 503 })
  }

  const snapshot: Snapshot = {
    members: members.count ?? 0,
    profiles: profiles.count ?? 0,
    named: named.count ?? 0,
    visible: visible.count ?? 0,
    leaderboardOptIn: onBoard.count ?? 0,
    sharingAchievements: sharing.count ?? 0,
    restricted: restricted.count ?? 0,
    posts: posts.count ?? 0,
    postsByCoach: postsByCoach.count ?? 0,
    comments: comments.count ?? 0,
    reactions: reactions.count ?? 0,
    challenges: challenges.count ?? 0,
    challengesPublished: published.count ?? 0,
    challengeJoins: joins.count ?? 0,
    achievementsAnnounced: announced.count ?? 0,
    openReports: openReports.count ?? 0,
    trained7: w7.people,
    trained28: w28.people,
    trainedEver: ever,
    sessions7: w7.sessions,
    sessions28: w28.sessions,
  }

  return NextResponse.json({
    snapshot,
    headline: headlineOf(snapshot),
    blockers: blockersOf(snapshot),
    outcomes: outcomesOf(snapshot),
    /* Null, not 0, where there is nothing to take a rate of. The screen
       prints the two differently, because they mean opposite things. */
    rates: {
      withAName: rateOf(snapshot.named, snapshot.members),
      visible: rateOf(snapshot.visible, snapshot.members),
      onBoard: rateOf(snapshot.leaderboardOptIn, snapshot.members),
      joinedAChallenge: rateOf(snapshot.challengeJoins, snapshot.members),
      commentsPerPost: rateOf(snapshot.comments, snapshot.posts),
    },
    windowDays: { recent: 7, month: 28 },
  })
}
