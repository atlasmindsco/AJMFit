'use client'

import { getSignedInAuthId } from '@/lib/current-user'
import { motion } from 'framer-motion'
import { useEffect, useState, useCallback } from 'react'
import { getCurrentUserId } from '@/lib/current-user'
import { createClient } from '@/lib/supabase/client'
import Link from 'next/link'
import ReportSheet from '@/components/studio/ReportSheet'
import {
  fetchPosts, createPost, fetchComments, addComment, fetchEvents, fetchLeaderboard,
  fetchChallenges, setChallengeJoined, type ChallengeCard,
  fetchMyProfile, setPinned, react, REACTION_KINDS,
  POST_CATEGORIES, timeAgo,
  type Post, type Comment, type CommunityEvent, type Leaderboard, type ReactionKind,
} from '@/lib/community'

function initials(name: string) {
  return name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?'
}

export default function CommunityPage() {
  const [userId, setUserId] = useState<string | null>(null)
  /* Whether this member has a community profile with a name on it. Null
     while we do not know yet, so the page does not flash a "set your name"
     prompt at somebody who already has one. */
  const [hasName, setHasName] = useState<boolean | null>(null)
  const [restricted, setRestricted] = useState(false)
  /* Whether the person looking is the coach. Drives the pin control and
     nothing else -- what a MEMBER may do is decided by RLS, not by this. */
  const [isCoach, setIsCoach] = useState(false)
  const [postError, setPostError] = useState<string | null>(null)
  const [posts, setPosts] = useState<Post[]>([])
  const [events, setEvents] = useState<CommunityEvent[]>([])
  const [board, setBoard] = useState<Leaderboard>({ leaders: [], eligible: 0, unranked: 0, windowDays: 7 })
  const [challenges, setChallenges] = useState<ChallengeCard[]>([])
  /* Null means "not asked yet or the read failed". The card shows nothing
     at all in that case rather than claiming there are no challenges. */
  const [challengesKnown, setChallengesKnown] = useState(false)
  const [joining, setJoining] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const [showNew, setShowNew] = useState(false)
  const [draft, setDraft] = useState({ category: POST_CATEGORIES[0], title: '', body: '' })
  const [posting, setPosting] = useState(false)

  /* What the report sheet is pointed at. One piece of state for posts and
     comments alike, because the sheet does the same thing to both. */
  const [reporting, setReporting] = useState<{
    postId?: string
    commentId?: string
    authorId: string
    authorName: string
    authorIsTrainer: boolean
  } | null>(null)

  const [openPost, setOpenPost] = useState<string | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [commentText, setCommentText] = useState('')

  /* The viewer is passed in so the feed knows which reaction is YOURS.
     Without it every tap would look unselected until a reload. */
  const loadPosts = useCallback(
    async (viewer?: string | null) => setPosts(await fetchPosts({ viewerId: viewer ?? undefined })),
    [],
  )

  useEffect(() => {
    const supabase = createClient()
    getSignedInAuthId().then(async (authId) => {
      if (authId) {
        /* id only. This page used to read users.name as well, to stamp on
           posts; the display name comes from the community profile now, and
           the real name has no business on this screen. */
        const { data: u } = await supabase.from('users').select('id, role').eq('auth_id', authId).maybeSingle<{ id: string; role: string | null }>()
        if (u) {
          setUserId(u.id)
          setIsCoach(u.role === 'trainer')
          const p = await fetchMyProfile(u.id).catch(() => null)
          setHasName(!!p?.displayName)
          setRestricted(!!p?.restrictedAt)
          await loadPosts(u.id)
        }
      }
    })
    Promise.all([
      loadPosts(),
      fetchEvents().then(setEvents),
      fetchLeaderboard().then(setBoard),
      fetchChallenges()
        .then((c) => {
          setChallenges(c)
          setChallengesKnown(true)
        })
        .catch(() => undefined),
    ]).finally(() => setLoading(false))
  }, [loadPosts])

  const submitPost = async () => {
    if (!userId || !draft.title.trim()) return
    setPosting(true)
    try {
      setPostError(null)
      await createPost(userId, { category: draft.category, title: draft.title.trim(), body: draft.body.trim() })
      setDraft({ category: POST_CATEGORIES[0], title: '', body: '' })
      setShowNew(false)
      await loadPosts(userId)
    } catch (e) {
      /* The two refusals a member can act on get a sentence. Anything else
         is a real fault and says so rather than failing silently, which is
         what this used to do. */
      const m = e instanceof Error ? e.message : ''
      if (m === 'NEEDS_DISPLAY_NAME') { setHasName(false); setPostError('Pick a name for the community first.') }
      else if (m === 'RESTRICTED') { setRestricted(true); setPostError('Posting is paused on your account.') }
      else { console.error(e); setPostError('That did not post. Check your connection and try again.') }
    } finally { setPosting(false) }
  }

  const toggleComments = async (postId: string) => {
    if (openPost === postId) { setOpenPost(null); return }
    setOpenPost(postId)
    setComments(await fetchComments(postId))
  }

  const submitComment = async (postId: string) => {
    if (!userId || !commentText.trim()) return
    await addComment(postId, userId, commentText.trim())
    setCommentText('')
    setComments(await fetchComments(postId))
    await loadPosts(userId)
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-display font-extrabold text-2xl sm:text-3xl text-white tracking-tight">Community</h1>
          <p className="text-ink-3 text-body font-body mt-1">Share wins, ask questions, stay accountable.</p>
        </div>
        {/* Without a display name there is nothing to post AS, so the
            button goes where that gets fixed rather than opening a box that
            refuses on submit. */}
        {hasName === false || restricted ? (
          <Link href="/studio/community/profile" className="min-h-tap inline-flex items-center justify-center px-5 py-2.5 bg-brand-orangefill text-white text-label font-display font-bold uppercase tracking-wide rounded-control active:scale-[0.98] transition-all duration-200">
            {restricted ? 'Your profile' : 'Join in'}
          </Link>
        ) : (
          <button onClick={() => setShowNew((v) => !v)} disabled={hasName === null} className="min-h-tap inline-flex items-center justify-center px-5 py-2.5 bg-brand-orangefill text-white text-label font-display font-bold uppercase tracking-wide rounded-control hover:bg-brand-orangefillhover active:scale-[0.98] transition-all duration-200 disabled:opacity-40">
            {showNew ? 'Close' : 'New Post'}
          </button>
        )}
      </div>

      {hasName === false && (
        <div className="bg-surface-raised rounded-card border border-white/[0.10] p-5 mb-6">
          <p className="font-display font-bold text-white text-body">Pick a name before you post</p>
          <p className="text-ink-3 text-body font-body mt-1 leading-relaxed">
            The community sees a name you choose, never your real one. You can read everything without
            setting one.
          </p>
          <Link href="/studio/community/profile" className="min-h-tap inline-flex items-center mt-3 text-brand-blueink text-body font-body font-semibold">
            Set it up
          </Link>
        </div>
      )}

      {postError && (
        <p className="text-state-dangerlight text-body font-body mb-4" role="alert">{postError}</p>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Feed */}
        <div className="lg:col-span-2 space-y-4">
          {showNew && (
            <div className="bg-surface-raised rounded-card border border-white/[0.10] p-5">
              <div className="flex gap-2 mb-3 flex-wrap">
                {POST_CATEGORIES.map((c) => (
                  <button key={c} onClick={() => setDraft({ ...draft, category: c })} className={`min-h-tap inline-flex items-center justify-center px-3 py-1.5 rounded-control text-caption font-display font-bold uppercase tracking-wide ${draft.category === c ? 'bg-brand-orangefill text-white' : 'bg-white/[0.04] text-ink-3'}`}>{c}</button>
                ))}
              </div>
              <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Title" className="min-h-tap w-full bg-white/[0.04] border border-white/[0.08] rounded-control px-4 py-2.5 text-body text-white font-body mb-2 focus:outline-none focus:border-brand-orange" />
              <textarea value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={3} placeholder="Share something…" className="min-h-tap w-full bg-white/[0.04] border border-white/[0.08] rounded-control px-4 py-2.5 text-body text-white font-body resize-none focus:outline-none focus:border-brand-orange" />
              <div className="flex justify-end mt-3">
                <button onClick={submitPost} disabled={posting || !draft.title.trim()} className="min-h-tap inline-flex items-center justify-center px-5 py-2 bg-brand-orangefill text-white text-label font-display font-bold uppercase tracking-wide rounded-control disabled:opacity-40">{posting ? 'Posting…' : 'Post'}</button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="flex justify-center py-10"><div className="w-6 h-6 border-2 border-white/10 border-t-white/40 rounded-full animate-spin" /></div>
          ) : posts.length === 0 ? (
            <div className="bg-surface-raised rounded-card border border-white/[0.10] p-8 text-center">
              <p className="text-white font-display font-bold text-label">No posts yet</p>
              <p className="text-ink-3 text-body font-body mt-1">Be the first to share a win or ask a question.</p>
            </div>
          ) : (
            posts.map((p, i) => (
              <motion.div key={p.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }} className="bg-surface-raised rounded-card border border-white/[0.10] p-5">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-9 h-9 rounded-full bg-gradient-to-br from-brand-orange to-brand-orangedark flex items-center justify-center shrink-0">
                    <span className="text-white text-caption font-display font-bold">{initials(p.authorName)}</span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-white text-body font-body font-semibold">
                      {p.authorName}
                      {/* Stamped by the database on insert and re-checked by
                          the insert policy, so a member cannot mint it. */}
                      {p.author_is_trainer && (
                        <span className="ml-2 align-middle text-brand-gold text-badge font-display font-bold uppercase tracking-wide">Founder</span>
                      )}
                    </p>
                    <p className="text-ink-4 text-caption font-body">{p.category} · {timeAgo(p.created_at)}</p>
                  </div>
                  {p.pinned && <span className="text-brand-orange text-caption font-display font-bold uppercase">Pinned</span>}
                  {/* A pinned post is what an announcement is here: it sits
                      at the top of the feed for everybody. Only the coach
                      sees this control, and only the database lets him use
                      it. */}
                  {isCoach && (
                    <button
                      type="button"
                      aria-label={p.pinned ? `Unpin "${p.title}"` : `Pin "${p.title}" to the top`}
                      onClick={async () => {
                        try { await setPinned(p.id, !p.pinned); await loadPosts(userId) }
                        catch { setPostError('Could not change the pin.') }
                      }}
                      className={`w-tap h-tap flex items-center justify-center rounded-full shrink-0 active:bg-white/[0.06] ${p.pinned ? 'text-brand-orange' : 'text-ink-4'}`}
                    >
                      <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z" />
                      </svg>
                    </button>
                  )}
                  {/* Not on your own post: reporting yourself is noise in the
                      queue, and you can already delete it. */}
                  {userId && p.user_id !== userId && (
                    <button
                      type="button"
                      aria-label={`Report or block ${p.authorName}`}
                      onClick={() => setReporting({ postId: p.id, authorId: p.user_id, authorName: p.authorName, authorIsTrainer: p.author_is_trainer })}
                      className="w-tap h-tap -mr-2 flex items-center justify-center rounded-full text-ink-4 active:bg-white/[0.06] shrink-0"
                    >
                      <svg className="w-5 h-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                        <circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" />
                      </svg>
                    </button>
                  )}
                </div>
                <h3 className="text-white font-display font-bold text-heading">{p.title}</h3>
                {p.body && <p className="text-ink-2 text-body font-body mt-1 leading-relaxed whitespace-pre-wrap">{p.body}</p>}
                {/* Three ways to say well done and no way to say anything
                    else. A count only shows once somebody has reacted, so a
                    post nobody has reacted to does not display three
                    zeroes and look ignored. */}
                <div className="flex items-center gap-2 mt-3 flex-wrap">
                  {REACTION_KINDS.map((r) => {
                    const n = p.reactions?.[r.kind] ?? 0
                    const mine = p.myReaction === r.kind
                    return (
                      <button
                        key={r.kind}
                        type="button"
                        disabled={!userId || !hasName}
                        aria-pressed={mine}
                        aria-label={`${r.label}${n ? `, ${n} so far` : ''}`}
                        onClick={async () => {
                          if (!userId) return
                          try {
                            await react(p.id, userId, r.kind as ReactionKind, p.myReaction ?? null)
                            await loadPosts(userId)
                          } catch { setPostError('That did not save.') }
                        }}
                        className={`min-h-tap inline-flex items-center gap-1.5 px-3 rounded-control border transition-colors duration-150 disabled:opacity-40 ${
                          mine
                            ? 'bg-brand-blue/15 border-brand-blue text-white'
                            : 'bg-white/[0.04] border-white/[0.08] text-ink-3 active:bg-white/[0.08]'
                        }`}
                      >
                        <span aria-hidden="true">{r.emoji}</span>
                        <span className="text-caption font-display font-bold uppercase tracking-wide">
                          {n > 0 ? n : r.label}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <button onClick={() => toggleComments(p.id)} className="min-h-tap inline-flex items-center justify-center mt-3 text-ink-3 text-label font-body hover:text-ink-2">
                  {p.commentCount ? `${p.commentCount} comment${p.commentCount === 1 ? '' : 's'}` : 'Comment'} {openPost === p.id ? '▲' : '▼'}
                </button>
                {openPost === p.id && (
                  <div className="mt-3 pt-3 border-t border-white/[0.06] space-y-3">
                    {comments.map((c) => (
                      <div key={c.id} className="flex gap-2.5">
                        <div className="w-7 h-7 rounded-full bg-white/[0.08] flex items-center justify-center shrink-0"><span className="text-white text-badge font-display font-bold">{initials(c.authorName)}</span></div>
                        <div className="flex-1"><p className="text-ink text-label font-body"><span className="font-semibold text-white">{c.authorName}</span>{c.author_is_trainer && <span className="ml-1.5 text-brand-gold text-badge font-display font-bold uppercase">Founder</span>} · {timeAgo(c.created_at)}</p><p className="text-ink-2 text-body font-body">{c.body}</p></div>
                        {userId && c.user_id !== userId && (
                          <button
                            type="button"
                            aria-label={`Report or block ${c.authorName}`}
                            onClick={() => setReporting({ commentId: c.id, authorId: c.user_id, authorName: c.authorName, authorIsTrainer: c.author_is_trainer })}
                            className="w-tap h-tap flex items-center justify-center rounded-full text-ink-4 active:bg-white/[0.06] shrink-0"
                          >
                            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                              <circle cx="12" cy="5" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="12" cy="19" r="1.6" />
                            </svg>
                          </button>
                        )}
                      </div>
                    ))}
                    <div className="flex gap-2">
                      <input value={commentText} onChange={(e) => setCommentText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') submitComment(p.id) }} placeholder="Write a comment…" className="min-h-tap flex-1 bg-white/[0.04] border border-white/[0.08] rounded-control px-3 py-2 text-body text-white font-body focus:outline-none focus:border-brand-orange" />
                      <button onClick={() => submitComment(p.id)} disabled={!commentText.trim()} className="min-h-tap inline-flex items-center justify-center px-3 py-2 bg-brand-bluefill text-white text-label font-display font-bold uppercase rounded-control disabled:opacity-40">Send</button>
                    </div>
                  </div>
                )}
              </motion.div>
            ))
          )}
        </div>

        {/* Sidebar */}
        <div className="space-y-4">
          <div className="bg-surface-raised rounded-card border border-white/[0.10]">
            <div className="px-5 py-4 border-b border-white/[0.10]"><h2 className="font-display font-bold text-heading text-white">Upcoming Events</h2></div>
            <div className="p-4 space-y-3">
              {events.length === 0 ? <p className="text-ink-3 text-body font-body">No events scheduled.</p>
                : events.map((e) => (
                  <div key={e.id}>
                    <p className="text-white text-body font-body font-semibold">{e.title}</p>
                    <p className="text-ink-3 text-label font-body">{e.type ? `${e.type} · ` : ''}{new Date(e.starts_at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p>
                  </div>
                ))}
            </div>
          </div>

          {/*
            * CHALLENGES.
            *
            * Hidden entirely when there are none, rather than showing an
            * empty card: the community already has three opt-ins nobody has
            * taken, and a fourth empty box on the same screen reads as a
            * broken app rather than an invitation.
            *
            * Every figure shown here was computed on the server. Nothing on
            * this screen works out a score.
            */}
          {challengesKnown && challenges.length > 0 && (
            <div className="bg-surface-raised rounded-card border border-white/[0.10]">
              <div className="px-5 py-4 border-b border-white/[0.10]">
                <h2 className="font-display font-bold text-heading text-white">Challenges</h2>
                <p className="text-ink-3 text-caption font-body mt-tight">
                  Against your own plan
                </p>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {challenges.map((c) => (
                  <div key={c.id} className="px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-white text-body font-body font-semibold">{c.title}</p>
                        <p className="text-ink-3 text-caption font-body mt-tight">
                          {c.phase === 'upcoming'
                            ? 'Starts ' + new Date(c.startsOn + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
                            : c.phase === 'finished'
                              ? 'Finished'
                              : 'Ends ' + new Date(c.endsOn + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                          {c.goalType === 'plan_completion' && c.goalPercent != null
                            ? ' · finish ' + c.goalPercent + '% of your plan'
                            : c.goalType === 'weekly_consistency'
                              ? ' · train every week'
                              : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={joining === c.id || c.phase === 'finished'}
                        onClick={() => {
                          setJoining(c.id)
                          setChallengeJoined(c.id, !c.joined)
                            .then(() => fetchChallenges())
                            .then(setChallenges)
                            .catch(() => undefined)
                            .finally(() => setJoining(null))
                        }}
                        className={`shrink-0 h-tap px-4 rounded-control text-label font-body font-semibold transition-colors disabled:opacity-50 ${
                          c.joined
                            ? 'bg-white/[0.06] text-ink-2 border border-white/[0.10]'
                            : 'bg-brand-bluefill text-white'
                        }`}
                      >
                        {c.joined ? 'Joined' : 'Join'}
                      </button>
                    </div>

                    {c.joined && c.description && (
                      <p className="text-ink-2 text-label font-body mt-snug">{c.description}</p>
                    )}

                    {/* Somebody with no live program has no plan to finish, and
                        is told so rather than shown "0 of 0". */}
                    {c.joined && !c.hasPlan && c.goalType === 'plan_completion' && (
                      <p className="text-ink-2 text-body font-body mt-snug">
                        Coach Anthony has not set your weekly sessions yet, so this one cannot be measured for you.
                      </p>
                    )}

                    {c.joined && c.progress != null && (c.hasPlan || c.goalType === 'weekly_consistency') && (
                      <div className="mt-snug">
                        <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${c.completed ? 'bg-state-success' : 'bg-brand-blue'}`}
                            style={{ width: `${c.progress}%` }}
                          />
                        </div>
                        <p className="text-ink-3 text-caption font-body mt-tight">
                          {c.goalType === 'weekly_consistency' && c.weeks
                            ? `${c.weeks.trained} of ${c.weeks.of} weeks`
                            : c.sessions
                              ? `${c.sessions.done} of ${c.sessions.of} sessions`
                              : `${c.progress}%`}
                          {c.completed ? ' · done' : ''}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="bg-surface-raised rounded-card border border-white/[0.10]">
            <div className="px-5 py-4 border-b border-white/[0.10]"><h2 className="font-display font-bold text-heading text-white">Leaderboard</h2>
              {/* Says what it measures, because "Leaderboard" alone reads as
                  "who trained most" and that is exactly what this is not. */}
              <p className="text-ink-4 text-caption font-body">
                Your own plan, last {board.windowDays} days
              </p>
            </div>
            <div className="p-4 space-y-2">
              {board.leaders.length === 0 ? (
                <p className="text-ink-3 text-body font-body">
                  Nobody has finished a session in the last {board.windowDays} days.
                </p>
              ) : (
                board.leaders.map((l, i) => (
                  <div key={l.name + i} className="flex items-center gap-3">
                    {/* l.rank, NOT i + 1. The route shares a rank between
                        members who finished the same share of their plan,
                        and numbering the rows 1,2,3 here threw that away
                        and told two equal people they were first and
                        second. */}
                    <span
                      className={`w-5 text-center text-label font-display font-bold ${
                        l.rank === 1 ? 'text-brand-orange' : 'text-ink-4'
                      }`}
                    >
                      {l.rank}
                    </span>
                    <span className="flex-1 text-ink text-body font-body truncate">{l.name}</span>
                    {/* "4 of 5", not "80%". It is the same sentence the
                        weekly report uses, and a count of real sessions is
                        easier to trust than a percentage. */}
                    <span className="text-ink-2 text-label font-body tabular-nums">
                      {l.completed} of {l.scheduled}
                    </span>
                  </div>
                ))
              )}
              {board.unranked > 0 && (
                /* Said out loud. Being quietly absent from a list looks
                   like a bug to the person who is missing from it. */
                <p className="text-ink-4 text-caption font-body pt-2">
                  {board.unranked === 1
                    ? 'One member is not ranked yet, because they have no program to measure against.'
                    : `${board.unranked} members are not ranked yet, because they have no program to measure against.`}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {reporting && userId && (
        <ReportSheet
          open={!!reporting}
          onClose={() => setReporting(null)}
          target={{ postId: reporting.postId, commentId: reporting.commentId }}
          authorId={reporting.authorId}
          authorName={reporting.authorName}
          authorIsTrainer={reporting.authorIsTrainer}
          viewerId={userId}
          onBlocked={() => {
            /* The block is already stored; reloading is what makes it take
               effect on screen, because the filter runs on the way out of
               the store rather than in the query. */
            void loadPosts(userId)
            setOpenPost(null)
          }}
        />
      )}
    </div>
  )
}
