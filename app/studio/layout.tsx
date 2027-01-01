'use client'

import { useCallback, useState, useEffect } from 'react'
import { preconnect } from 'react-dom'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname, useRouter } from 'next/navigation'
import CheaChat from '@/components/chat/CheaChat'
import ResumeSession from '@/components/studio/ResumeSession'
import MembershipPaywall from '@/components/studio/MembershipPaywall'
import FeedbackSheet from '@/components/studio/FeedbackSheet'
import ActiveWorkoutBar from '@/components/studio/ActiveWorkoutBar'
import { SessionChromeProvider, useSessionChrome } from '@/components/studio/SessionChrome'
import { NAV_TABS, PROFILE_LINKS, owns } from '@/lib/nav'
import { signedAvatarUrl } from '@/lib/avatar'
import { recordView } from '@/lib/screen-views'
import { getSignedInAuthId, rememberUserId, signOut } from '@/lib/current-user'
import { createClient } from '@/lib/supabase/client'

/* The nav table, who owns which route, and the profile menu all live in
   lib/nav.ts so they can be checked. See tools/verify-nav.ts. */


const icon = (d: string) => (
  <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
    <path strokeLinecap="round" strokeLinejoin="round" d={d} />
  </svg>
)

export default function ClientPortalLayout({
  children,
}: {
  children: React.ReactNode
}) {
  /* Opens the line to the database while the app's own code is still
     downloading, so the first question does not have to wait for it. */
  preconnect(process.env.NEXT_PUBLIC_SUPABASE_URL!, { crossOrigin: 'anonymous' })

  const pathname = usePathname()

  const router = useRouter()
  const [profileOpen, setProfileOpen] = useState(false)
  /* Both of these used to belong to the floating chrome at the bottom of the
     screen. They are up here now because their buttons are in the header. */
  const [chatOpen, setChatOpen] = useState(false)
  const openChat = useCallback(() => setChatOpen(true), [])
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [clientName, setClientName] = useState('')
  /**
   * The client's own photo, read through a short-lived signed URL.
   *
   * Null until it loads and whenever it fails, which falls back to the
   * initials rather than to a broken-image icon.
   */
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  /** Only for counting screen views. Nothing on screen reads it. */
  const [studioUserId, setStudioUserId] = useState<string | null>(null)
  /**
   * One row per screen a client opens.
   *
   * Five audits reasoned about what clients look at and the app recorded
   * nothing, so every claim about attention in them was inference. This is
   * the smallest thing that answers it: who, which path, when.
   *
   * Fire-and-forget, never awaited, failures dropped. Measurement must never
   * be able to slow down or break a session.
   */
  useEffect(() => {
    if (!studioUserId || !pathname) return
    void recordView(studioUserId, pathname)
  }, [studioUserId, pathname])
  // Auth is enforced in middleware; here we additionally gate on subscription
  // status: only an active (incl. trialing) member sees the studio. Others are
  // shown the paywall. 'out' is a graceful fallback if no session/record loads.
  const [gate, setGate] = useState<'checking' | 'out' | 'paywall' | 'in'>('checking')

  useEffect(() => {
    const supabase = createClient()
    let cancelled = false
    // When returning from Stripe checkout, the webhook may land a moment after
    // the redirect, poll briefly so we don't flash the paywall at a paid member.
    const justSubscribed =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).has('subscribed')

    ;(async () => {
      // The middleware has already checked this sign-in with the server.
      const authId = await getSignedInAuthId()
      if (cancelled) return
      if (!authId) {
        setGate('out')
        return
      }
      const attempts = justSubscribed ? 6 : 1
      for (let i = 0; i < attempts; i++) {
        const { data: u } = await supabase
          .from('users')
          .select('id,status,name,is_beta,avatar_path')
          .eq('auth_id', authId)
          .maybeSingle<{ id: string; status: string; name: string | null; is_beta: boolean; avatar_path: string | null }>()
        if (cancelled) return
        if (!u) {
          setGate('out')
          return
        }
        rememberUserId(authId, u.id)
        if (u.name) setClientName(u.name)
        // The signed-in client's own id, kept only so navigation can be
        // counted. See the view recorder below.
        if (u.id) setStudioUserId(u.id)
        // Signed separately and not awaited: the nav should not wait on a
        // storage round trip to render, and the initials stand in until the
        // photo arrives.
        if (u.avatar_path) {
          void signedAvatarUrl(u.avatar_path).then((signed) => {
            if (!cancelled) setAvatarUrl(signed)
          })
        }
        // Active members and beta testers get full access; beta bypasses payment.
        if (u.status === 'active' || u.is_beta) {
          setGate('in')
          return
        }
        if (i < attempts - 1) await new Promise((r) => setTimeout(r, 1500))
      }
      if (!cancelled) setGate('paywall')
    })()

    return () => {
      cancelled = true
    }
  }, [])

  const handleSignOut = async () => {
    await signOut()
    router.push('/members')
    router.refresh()
  }

  const initials = clientName
    ? clientName.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
    : ''
  const firstName = clientName ? clientName.trim().split(/\s+/)[0] : ''

  // Avoid flashing the portal before we know status
  if (gate === 'checking') {
    return (
      <div className="min-h-screen bg-surface-base flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-white/10 border-t-white/40 rounded-full animate-spin" />
      </div>
    )
  }

  // Approved but not yet subscribed → paywall.
  if (gate === 'paywall') {
    return <MembershipPaywall />
  }

  // Fallback prompt (middleware should have redirected already)
  if (gate === 'out') {
    return (
      <div className="min-h-screen bg-surface-base flex flex-col items-center justify-center px-4">
        <div className="flex items-center gap-2.5 mb-8">
          <Image src="/AJMfit-mark.png" alt="AJMFit" width={137} height={120} priority className="h-10 w-auto" />
          <span className="font-display font-bold text-white text-lg uppercase tracking-[0.15em]">AJM Fit</span>
        </div>
        <ResumeSession title="Sign in to your studio" />
      </div>
    )
  }

  return (
    <SessionChromeProvider userId={studioUserId} openChat={openChat}>
    <div className="studio-shell min-h-screen bg-surface-base">
      {/* Top Navbar */}
      <nav className="bg-surface-base border-b border-white/[0.06] sticky top-0 z-50">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            {/* Left: Logo + Nav */}
            <div className="flex items-center gap-8">
              <Link href="/studio" className="flex items-center gap-2.5 shrink-0">
                <Image
                  src="/AJMfit-mark.png"
                  alt="AJMFit"
                  width={123}
                  height={108}
                  priority
                  className="h-9 w-auto"
                />
                <span className="font-display font-bold text-white text-label uppercase tracking-[0.15em]">
                  AJM Fit
                </span>
              </Link>

              {/* Desktop nav tabs */}
              <div className="hidden md:flex items-center gap-1">
                {NAV_TABS.map((tab) => {
                  const isActive = owns(tab, pathname)
                  return (
                    <Link
                      key={tab.href}
                      href={tab.href}
                      className={`px-4 py-2 rounded-control text-body font-body font-medium transition-all duration-200 ${
                        isActive
                          ? 'bg-white/[0.10] text-white'
                          : 'text-ink-3 hover:text-ink-2 hover:bg-white/[0.06]'
                      }`}
                    >
                      {tab.label}
                    </Link>
                  )
                })}
              </div>
            </div>

            {/* Right: your initials, and what lives under them.
                Progress and Settings used to be behind the More button on the
                tab bar, where nobody found them — zero weights were ever
                logged. A profile menu is where people already look for the
                things that are about them rather than about today. */}
            <div className="relative flex items-center gap-1">
              {/* Kid Striker, in the header.

                  He used to stand in the bottom-right corner of every screen
                  in the studio: 86 by 100 pixels of character, permanently,
                  which is why <main> carried 196px of bottom padding to keep
                  the writing out from under him. The brief asks for the
                  oversized persistent floater to go and for the character to
                  stay, and both are the same change -- this is the official
                  artwork, cropped to his head, at the size of every other
                  control in this bar.

                  NO EXCHANGE HAS BEEN RECORDED SINCE LOGGING WAS ADDED ON 7
                  DECEMBER. Eighteen days, sixteen clients, nothing. A
                  character that large, that permanent and that unused was
                  costing every screen in the app a sixth of a phone. */}
              <button
                onClick={() => setChatOpen(!chatOpen)}
                aria-expanded={chatOpen}
                aria-label="Ask Kid Striker, AI Assistant"
                className="w-tap h-tap rounded-full flex items-center justify-center hover:bg-white/[0.06] active:scale-95 transition-all duration-200 motion-reduce:transition-none motion-reduce:active:scale-100"
              >
                <Image
                  src="/kid-striker-head.webp"
                  alt=""
                  width={96}
                  height={96}
                  className="w-8 h-8 object-contain select-none pointer-events-none"
                />
              </button>

              <button
                onClick={() => setProfileOpen((v) => !v)}
                aria-expanded={profileOpen}
                aria-haspopup="menu"
                aria-label="Your account"
                className="min-h-tap flex items-center gap-2.5 rounded-full pl-0.5 pr-2 py-0.5 hover:bg-white/[0.06] transition-colors duration-200"
              >
                {/* 44px, not 32. A profile photo you have to lean in to
                    recognise is not worth uploading, and 44 is also the
                    smallest comfortable touch target on a phone. */}
                <div className="w-11 h-11 rounded-full overflow-hidden bg-gradient-to-br from-brand-orange to-brand-orangedark flex items-center justify-center shrink-0">
                  {avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={avatarUrl}
                      alt=""
                      className="w-full h-full object-cover"
                      onError={() => setAvatarUrl(null)}
                    />
                  ) : (
                    <span className="text-white text-label font-display font-bold">
                      {initials || '·'}
                    </span>
                  )}
                </div>
                {firstName && (
                  <span className="text-ink text-body font-body hidden sm:block max-w-[140px] truncate">
                    {firstName}
                  </span>
                )}
                <svg className="w-4 h-4 text-ink-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                </svg>
              </button>

              {profileOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setProfileOpen(false)}
                    aria-hidden="true"
                  />
                  <div
                    role="menu"
                    className="absolute right-0 top-[calc(100%+8px)] z-50 w-52 rounded-card bg-surface-raised border border-white/[0.12] shadow-[0_10px_40px_rgba(0,0,0,0.5)] p-1.5"
                  >
                    {PROFILE_LINKS.map((link) => (
                      <Link
                        key={link.href}
                        href={link.href}
                        role="menuitem"
                        onClick={() => setProfileOpen(false)}
                        className={`block px-3.5 py-2.5 rounded-control text-body font-body transition-colors duration-150 ${
                          pathname === link.href
                            ? 'bg-white/[0.10] text-white'
                            : 'text-ink-2 hover:bg-white/[0.06] hover:text-white'
                        }`}
                      >
                        {link.label}
                      </Link>
                    ))}
                    {/* The feedback pill was a fixed control on every screen
                        for five months and collected ONE message. It belongs
                        where people look for the things that are about them. */}
                    <button
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false)
                        setFeedbackOpen(true)
                      }}
                      className="min-h-tap flex items-center justify-start w-full text-left px-3.5 py-2.5 rounded-control text-body font-body text-ink-2 hover:bg-white/[0.06] hover:text-white transition-colors duration-150"
                    >
                      Send feedback
                    </button>
                    <div className="h-px bg-white/[0.08] my-1.5" />
                    <button
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false)
                        void handleSignOut()
                      }}
                      className="min-h-tap flex items-center justify-start block w-full text-left px-3.5 py-2.5 rounded-control text-body font-body text-ink-3 hover:bg-white/[0.06] hover:text-white transition-colors duration-150"
                    >
                      Sign out
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </nav>

      {/* Page content. Extra bottom padding on mobile so the last card is not
          hidden behind the tab bar. */}
      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-[calc(148px+env(safe-area-inset-bottom))] md:pb-[88px]">
        {children}
      </main>

      {/* Mobile tab bar. This app gets used between sets, one-handed, so the
          destinations sit under the thumb rather than behind a menu at the
          top of the screen. FIVE slots now and still no More button: nothing
          left to wonder about.

          WHY FIVE, AND WHY NOTHING ELSE HAD TO CHANGE. Anthony set four as
          the ceiling on 23 December and chose the fifth on 27 December.

          I expected "COMMUNITY" not to fit and had already tightened the
          letter-spacing for it. Then I measured, in a browser at four phone
          widths, and I was wrong: uppercase text-caption in this display
          font is far narrower than I guessed. "COMMUNITY" is 57.4px with the
          tracking-wide this bar has always used, in a 64px column at 320px --
          the narrowest screen this has to work on -- so it fits everywhere
          with room to spare, on one line, and the tab bar keeps the look the
          other four tabs already had. The tightening was reverted.

            320px  column 64.0  COMMUNITY 57.4  slack 6.6  no wrap
            375px  column 75.0  COMMUNITY 57.4  slack 17.6 no wrap

          Each tab is 64 x 59 at 320px, so every one still clears the 44px
          target. verify-nav.ts holds the label against the column so a
          longer one cannot be added without the check failing.

          grid-cols-5 is written out because Tailwind cannot generate a class
          from a variable — grid-cols-${NAV_TABS.length} compiles to nothing and
          the bar silently collapses to one column. So the number lives in two
          places, which is exactly the drift that is invisible in a diff and
          obvious on a phone. verify-nav.ts holds them equal. */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-surface-base/95 backdrop-blur border-t border-white/[0.08] pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-5">
          {NAV_TABS.map((tab) => {
            const isActive = owns(tab, pathname)
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={isActive ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-1 py-2.5 transition-colors duration-200 ${
                  isActive ? 'text-brand-blueink' : 'text-ink-3 active:text-ink-2'
                }`}
              >
                {icon(tab.d)}
                <span className="text-caption font-display font-bold uppercase tracking-wide">{tab.label}</span>
              </Link>
            )
          })}
        </div>
      </nav>

      <FloatingChrome chatOpen={chatOpen} setChatOpen={setChatOpen} />
      <FeedbackSheet open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </div>
    </SessionChromeProvider>
  )
}

/**
 * What sits in the bottom corner, and what gets to take it over.
 *
 * Three things want that strip of screen and only one of them can have it:
 *
 *   The chat bubble and the feedback button float over every screen. Both
 *   are there for the app's benefit rather than the client's, and on the
 *   training screen they sit on top of the one display that has earned the
 *   whole of it — the exercise, the weight, the reps, and what was lifted
 *   last time. They step aside for it entirely.
 *
 *   The resume bar outranks both of them everywhere else. A client who has
 *   left a session open needs the way back more than they need a chat
 *   bubble, and stacking it above them would put a third fixed element into
 *   a corner that is already how this app got crowded.
 *
 * Its own component so it can read the session context; the layout above it
 * provides it.
 */
function FloatingChrome({
  chatOpen,
  setChatOpen,
}: {
  chatOpen: boolean
  setChatOpen: (v: boolean) => void
}) {
  const pathname = usePathname()
  const { sessionActive, active, refreshActive } = useSessionChrome()

  // Not merely hidden: an open chat window would otherwise stay on screen
  // over the session it was told to get out of the way of.
  if (sessionActive) return null

  /* A workout is open and they are looking at something else. The training
     screen sets sessionActive, so this never doubles up with the in-session
     bar that screen draws for itself.

     totalExercises is 0 here on purpose: the layout does not load the
     client's plan and must not start, for a bar. progressLine shows the day
     name alone rather than inventing a denominator, and the real count is on
     the training screen where the plan already is.

     Not on the training screen itself. That page rehydrates the session on
     mount and draws its own in-session bar, so the only thing this would add
     is a Resume button pointing at the page you are already on — and a flash
     of it during the moment between the bar loading and the rehydrate
     setting sessionActive. */
  /* Unless they have just asked for the chat: with a workout open, both of
     his buttons did nothing at all. */
  if (active && !chatOpen && !pathname?.startsWith('/studio/programs')) {
    return <ActiveWorkoutBar workout={active} totalExercises={0} onAbandoned={refreshActive} />
  }

  return (
    <>
      {/* The chat window, and nothing else.

          It used to open 160px up the screen because a 100px character was
          standing at 88px and the window had to clear him. He is in the
          header now, so it sits just above the tab bar where a sheet
          belongs. */}
      {chatOpen && (
        <div className="fixed bottom-[calc(84px+env(safe-area-inset-bottom))] md:bottom-6 right-4 md:right-6 z-50 w-[calc(100vw-2rem)] max-w-[380px] h-[460px] md:h-[520px] shadow-[0_20px_60px_rgba(0,0,0,0.5)] rounded-card overflow-hidden">
          <CheaChat portal="client" onNavigate={() => setChatOpen(false)} />
        </div>
      )}
    </>
  )
}
