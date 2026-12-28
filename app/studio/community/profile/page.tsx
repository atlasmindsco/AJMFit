'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { supabase } from '@/lib/supabase'
import { seedFromCurrent } from '@/lib/achievements-store'
import {
  fetchMyProfile,
  saveMyProfile,
  fetchBlockedMembers,
  unblockMember,
  timeAgo,
  type BlockedMember,
} from '@/lib/community'
import { displayNameProblem, bioProblem, DISPLAY_NAME_MAX, BIO_MAX } from '@/lib/community-identity'

/**
 * Your community profile, and what other members can see.
 *
 * THIS SCREEN IS WHY THE TAB EXISTS. A profile starts invisible and without
 * a name, and posting refuses until there is one -- so without somewhere to
 * set it, the Community tab would open a room nobody could speak in.
 *
 * EVERY CONTROL HERE STARTS AT THE QUIET ANSWER. Nothing is shared until the
 * member turns it on, and each toggle says in plain words what turning it on
 * shows and to whom. There is no toggle for anything that is not built yet:
 * auto-sharing achievements exists as a column and has no engine behind it,
 * so it is not offered. A switch that does nothing is a lie with a nice
 * animation.
 */
export default function CommunityProfilePage() {
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [name, setName] = useState('')
  const [bio, setBio] = useState('')
  const [visible, setVisible] = useState(false)
  const [onBoard, setOnBoard] = useState(false)
  const [autoShare, setAutoShare] = useState(false)
  /* What was stored when the screen loaded, so saving can tell an opt-IN
     from a save that leaves the setting alone. Only the transition seeds. */
  const [sharedAtLoad, setSharedAtLoad] = useState(false)
  const [restricted, setRestricted] = useState(false)
  const [blocked, setBlocked] = useState<BlockedMember[]>([])
  const [unblocking, setUnblocking] = useState<string | null>(null)

  const nameProblem = name.trim() === '' ? null : displayNameProblem(name)
  const bioTrouble = bioProblem(bio)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser()
        if (!user || !alive) return
        setUserId(user.id)
        const [p, b] = await Promise.all([
          fetchMyProfile(user.id),
          fetchBlockedMembers().catch(() => [] as BlockedMember[]),
        ])
        if (!alive) return
        setBlocked(b)
        if (p) {
          setName(p.displayName ?? '')
          setBio(p.bio ?? '')
          setVisible(p.visible)
          setOnBoard(p.leaderboardOptIn)
          setAutoShare(p.autoShareAchievements)
          setSharedAtLoad(p.autoShareAchievements)
          setRestricted(!!p.restrictedAt)
        }
      } catch {
        if (alive) setError('Could not load your profile. Pull down to try again.')
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  const save = useCallback(async () => {
    if (!userId || nameProblem || bioTrouble) return
    setSaving(true)
    setError(null)
    try {
      await saveMyProfile(userId, {
        displayName: name,
        bio: bio.trim() || null,
        visible,
        /* Cannot be on the board while invisible. Enforced here as well as
           in the route, so the stored row never says something the UI does
           not. */
        leaderboardOptIn: visible && onBoard,
        autoShareAchievements: visible && autoShare,
      })
      /*
       * TURNING IT ON DOES NOT ANNOUNCE YOUR HISTORY.
       *
       * Everything already earned is recorded as known, without posting any
       * of it. One member has six shareable milestones and a fourteen-week
       * streak; opting in must not drop six posts dated months ago into the
       * feed as though they happened today.
       *
       * Seeded HERE, at the moment of the transition, rather than on the
       * next Progress load -- seeding later would swallow anything earned
       * in between and silently mark a real achievement as old news.
       */
      if (visible && autoShare && !sharedAtLoad) {
        await seedFromCurrent(userId).catch(() => 0)
        setSharedAtLoad(true)
      }
      setSaved(true)
      setTimeout(() => setSaved(false), 2200)
    } catch {
      setError('That did not save. Check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }, [userId, name, bio, visible, onBoard, autoShare, sharedAtLoad, nameProblem, bioTrouble])

  const canSave = name.trim().length > 0 && !nameProblem && !bioTrouble && !saving

  return (
    <div className="max-w-lg mx-auto">
      <div className="flex items-center gap-3 mb-5">
        <Link
          href="/studio/community"
          aria-label="Back to the community"
          className="w-tap h-tap -ml-2 flex items-center justify-center rounded-full text-ink-3 active:bg-white/[0.06]"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
          </svg>
        </Link>
        <h1 className="font-display font-bold text-white text-title">Your profile</h1>
      </div>

      {loading ? (
        <div className="bg-surface-raised rounded-card border border-white/[0.10] p-5 animate-pulse">
          <div className="h-4 w-32 bg-white/[0.06] rounded" />
          <div className="h-11 w-full bg-white/[0.06] rounded mt-4" />
        </div>
      ) : (
        <>
          {restricted && (
            <div className="bg-state-danger/10 border border-state-danger/30 rounded-card p-4 mb-4">
              <p className="text-state-dangerlight text-body font-body leading-relaxed">
                Posting and commenting are paused on your account. Your training, your food log and your
                messages with Coach Anthony are not affected. Message him if you think this is a mistake.
              </p>
            </div>
          )}

          <div className="bg-surface-raised rounded-card border border-white/[0.10] p-5">
            <label htmlFor="display-name" className="block font-display font-bold text-white text-label">
              What the community calls you
            </label>
            <p className="text-ink-3 text-body font-body mt-1 mb-3 leading-relaxed">
              This goes on your posts instead of your real name. Pick anything you like.
            </p>
            <input
              id="display-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={DISPLAY_NAME_MAX}
              placeholder="Big Mike"
              autoComplete="off"
              className="w-full min-h-tap bg-surface-overlay border border-white/[0.12] rounded-xl px-4 text-white text-body font-body placeholder:text-ink-4 focus:outline-none focus:border-brand-blue"
            />
            {nameProblem && (
              <p className="text-state-dangerlight text-body font-body mt-2">{nameProblem}</p>
            )}

            <label htmlFor="bio" className="block font-display font-bold text-white text-label mt-6">
              A line about you <span className="text-ink-4 font-body font-normal">(optional)</span>
            </label>
            <textarea
              id="bio"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={BIO_MAX}
              rows={3}
              placeholder="Training for my first 5K."
              className="w-full mt-2 min-h-tap bg-surface-overlay border border-white/[0.12] rounded-xl px-4 py-3 text-white text-body font-body placeholder:text-ink-4 focus:outline-none focus:border-brand-blue resize-none"
            />
            <p className="text-ink-4 text-caption font-body mt-1">
              {BIO_MAX - bio.trim().length} left
            </p>
            {bioTrouble && <p className="text-state-dangerlight text-body font-body mt-1">{bioTrouble}</p>}
          </div>

          <div className="bg-surface-raised rounded-card border border-white/[0.10] p-5 mt-4">
            <p className="font-display font-bold text-white text-label">What other members see</p>
            <p className="text-ink-3 text-body font-body mt-0.5 mb-3 leading-relaxed">
              Both of these are off until you turn them on.
            </p>

            <Toggle
              on={visible}
              onChange={(v) => {
                setVisible(v)
                if (!v) {
                  setOnBoard(false)
                  setAutoShare(false)
                }
              }}
              label="Show me in the community"
              detail="Other members see your display name and your line about you on anything you post. With this off you can still read everything, but you cannot post or comment."
            />

            <Toggle
              on={onBoard}
              disabled={!visible}
              onChange={setOnBoard}
              label="Put me on the leaderboard"
              detail={
                visible
                  ? 'Your display name appears in the weekly list, ranked by how much of your own plan you finished — not by who trains most. Turn it off any time and you disappear from it.'
                  : 'Turn on “Show me in the community” first.'
              }
            />

            <Toggle
              on={autoShare}
              disabled={!visible}
              onChange={setAutoShare}
              label="Post my milestones to the feed"
              detail={
                visible
                  ? 'When you hit a milestone — your first session, 10 sessions, a run of weeks — it is posted for you. Your weight and measurements are never posted, whatever this is set to. Turning it on now does not post anything you have already done.'
                  : 'Turn on “Show me in the community” first.'
              }
            />
          </div>

          {error && (
            <p className="text-state-dangerlight text-body font-body mt-4" role="alert">
              {error}
            </p>
          )}

          {/* THE UNDO THE BLOCK SHEET PROMISES. Without this, blocking is a
              one-way door and the sentence "you can undo this from your
              profile" is false. Shown only when there is something to undo,
              so it is not a permanent reminder of an argument. */}
          {blocked.length > 0 && (
            <div className="bg-surface-raised rounded-card border border-white/[0.10] p-5 mt-4">
              <p className="font-display font-bold text-white text-label">People you have blocked</p>
              <p className="text-ink-3 text-body font-body mt-0.5 mb-3 leading-relaxed">
                You do not see their posts or comments. They were not told.
              </p>
              <div className="divide-y divide-white/[0.06]">
                {blocked.map((b) => (
                  <div key={b.userId} className="flex items-center gap-3 py-2.5">
                    <span className="flex-1 min-w-0">
                      <span className="block text-white text-body font-body font-semibold truncate">{b.name}</span>
                      <span className="block text-ink-4 text-caption font-body">Blocked {timeAgo(b.since)}</span>
                    </span>
                    <button
                      type="button"
                      disabled={unblocking === b.userId}
                      aria-label={`Unblock ${b.name}`}
                      onClick={async () => {
                        if (!userId) return
                        setUnblocking(b.userId)
                        try {
                          await unblockMember(userId, b.userId)
                          setBlocked((list) => list.filter((x) => x.userId !== b.userId))
                        } catch {
                          setError('Could not unblock them. Try again.')
                        } finally {
                          setUnblocking(null)
                        }
                      }}
                      className="min-h-tap px-4 rounded-xl bg-white/[0.06] text-ink-2 text-body font-display font-bold uppercase tracking-wide active:bg-white/[0.10] disabled:opacity-40 shrink-0"
                    >
                      {unblocking === b.userId ? '…' : 'Unblock'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <motion.button
            type="button"
            onClick={save}
            disabled={!canSave}
            whileTap={canSave ? { scale: 0.98 } : undefined}
            className={`w-full min-h-taplg rounded-xl mt-5 font-display font-bold text-body uppercase tracking-wide transition-colors duration-200 ${
              canSave
                ? 'bg-brand-bluefill text-white active:bg-brand-blue'
                : 'bg-white/[0.06] text-ink-4 cursor-not-allowed'
            }`}
          >
            {saving ? 'Saving\u2026' : saved ? 'Saved' : 'Save'}
          </motion.button>

          <p className="text-ink-4 text-body font-body mt-4 leading-relaxed">
            Your weight, your measurements, your photos, your food log and anything you say to Coach
            Anthony are never shown to other members.
          </p>
        </>
      )}
    </div>
  )
}

function Toggle({
  on,
  onChange,
  label,
  detail,
  disabled,
}: {
  on: boolean
  onChange: (v: boolean) => void
  label: string
  detail: string
  disabled?: boolean
}) {
  return (
    <label className={`flex items-start gap-3 py-2.5 ${disabled ? 'opacity-50' : 'cursor-pointer'}`}>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={() => !disabled && onChange(!on)}
        className={`relative before:absolute before:inset-x-0 before:top-1/2 before:-translate-y-1/2 before:h-tap before:content-[''] inline-flex shrink-0 h-6 w-11 items-center rounded-full transition-colors duration-200 mt-0.5 ${
          on ? 'bg-brand-blue' : 'bg-white/15'
        }`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
            on ? 'translate-x-5' : 'translate-x-0.5'
          }`}
        />
      </button>
      <span className="flex-1">
        <span className="block text-white text-body font-body font-semibold">{label}</span>
        <span className="block text-ink-3 text-body font-body mt-0.5 leading-relaxed">{detail}</span>
      </span>
    </label>
  )
}
