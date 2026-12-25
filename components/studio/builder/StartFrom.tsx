'use client'

/**
 * Where a program comes from.
 *
 * Three doors, in the order they are worth taking. Copying the program you are
 * already following is the one that works: a handful of swaps instead of
 * twenty-five decisions, something that trains properly from the first second,
 * and history that carries over because it keys on exercise name. Starting
 * from nothing is last on purpose — it is the honest option for someone who
 * knows what they want, and the wrong default for everyone else.
 *
 * The blank path does not open a blank week. It asks how many days, offers the
 * splits the library actually ships at that count, and hands back a named,
 * empty week. Naming the week is the part of programming that wants a
 * convention rather than a preference, and "Day 1" through "Day 5" tells
 * nobody what goes in them.
 */
import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { DAY_COUNT_CHOICES, templatesFor, type BuilderTemplate } from '@/lib/builder-templates'
import { MAX_CUSTOM_PROGRAMS, type LibraryProgram } from '@/lib/custom-program'

type Step = 'door' | 'pickLibrary' | 'dayCount' | 'split'

export default function StartFrom({
  followingName,
  followingId,
  atLimit,
  savedCount,
  onCopy,
  onScratch,
  onPickReadyMade,
  onMyPrograms,
  onCancel,
  loadLibrary,
}: {
  /** The program they are on, if any. */
  followingName: string | null
  followingId: string | null
  /** True when they already hold the maximum number of programs. */
  atLimit: boolean
  /** How many programs they have already built. */
  savedCount: number
  onCopy: (programId: string) => void
  onScratch: (template: BuilderTemplate | null, days: number) => void
  /**
   * The Blueprint goal/location/days flow — a ready-made program, no building.
   * Omitted for a coached client with no program yet: Anthony writes theirs,
   * and offering to self-serve a Blueprint template there would quietly route
   * them around the coaching they are paying for.
   */
  onPickReadyMade?: () => void
  onMyPrograms: () => void
  onCancel: () => void
  loadLibrary: () => Promise<LibraryProgram[]>
}) {
  const [step, setStep] = useState<Step>('door')
  const [library, setLibrary] = useState<LibraryProgram[] | null>(null)
  const [days, setDays] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (step !== 'pickLibrary' || library) return
    setLoading(true)
    loadLibrary()
      .then(setLibrary)
      .catch(() => setLibrary([]))
      .finally(() => setLoading(false))
  }, [step, library, loadLibrary])

  const Door = ({
    title,
    sub,
    onClick,
    primary = false,
    disabled = false,
  }: {
    title: string
    sub: string
    onClick: () => void
    primary?: boolean
    disabled?: boolean
  }) => (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`min-h-tap w-full text-left px-5 py-4 rounded-card border transition-all duration-200 active:scale-[0.99] disabled:opacity-40 ${
        primary
          ? 'bg-brand-orange/[0.12] border-brand-orange/40 hover:bg-brand-orange/[0.18]'
          : 'bg-white/[0.03] border-white/[0.08] hover:bg-white/[0.06] hover:border-white/[0.14]'
      }`}
    >
      <span className={`font-display font-bold text-base ${primary ? 'text-white' : 'text-ink'}`}>{title}</span>
      <span className="block text-ink-3 text-label font-body mt-1 leading-relaxed">{sub}</span>
    </button>
  )

  const Back = ({ to, label }: { to: Step; label: string }) => (
    <button
      onClick={() => setStep(to)}
      className="min-h-tap inline-flex items-center justify-center text-ink-3 hover:text-ink-2 text-label font-display font-semibold uppercase tracking-wide mb-4 transition-colors duration-200"
    >
      &lsaquo; {label}
    </button>
  )

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="max-w-xl mx-auto pb-24">
      {/* ------------------------------------------------------------ door */}
      {step === 'door' && (
        <>
          <h2 className="font-display font-extrabold text-2xl text-white tracking-tight">Change your program</h2>
          <p className="text-ink-3 text-body font-body mt-1.5 mb-6 leading-relaxed">
            Take a ready-made one, or build your own. Either way your logs, your weights and your
            progression targets carry straight over.
          </p>

          {savedCount > 0 && (
            <button
              onClick={onMyPrograms}
              className="min-h-tap w-full flex items-center gap-3 px-5 py-3.5 mb-5 rounded-card bg-brand-blue/[0.10] border border-brand-blue/30 text-left hover:bg-brand-blue/[0.16] transition-colors duration-200 active:scale-[0.99]"
            >
              <span className="flex-1 min-w-0">
                <span className="block font-display font-bold text-label text-white">
                  My programs ({savedCount})
                </span>
                <span className="block text-ink-3 text-label font-body mt-0.5">
                  Switch to one you already built, or edit it.
                </span>
              </span>
              <span className="text-brand-blueink shrink-0">&rsaquo;</span>
            </button>
          )}

          {onPickReadyMade && (
            <>
              <p className="text-ink-4 text-caption font-display font-bold uppercase tracking-[0.15em] mb-2.5">
                Ready-made
              </p>
              <Door
                primary
                title="Pick a different AJM Fit program"
                sub="Answer three questions and get a complete program built by Anthony. Nothing to assemble."
                onClick={onPickReadyMade}
              />
            </>
          )}

          <p
            className={`text-ink-4 text-caption font-display font-bold uppercase tracking-[0.15em] mb-2.5 ${
              onPickReadyMade ? 'mt-6' : ''
            }`}
          >
            Build your own
          </p>

          {/* Said before you hit it, not after.
              The limit used to appear only once it had already stopped you,
              which turns a reasonable rule into a surprise at the worst
              moment — with a program half designed in your head. */}
          {atLimit ? (
            <p className="text-state-warning/90 text-label font-body mb-3">
              You&rsquo;re holding all {MAX_CUSTOM_PROGRAMS} of your saved programs. Delete one from My
              programs to build another.
            </p>
          ) : (
            savedCount > 0 && (
              <p className="text-ink-4 text-label font-body mb-3">
                {savedCount} of {MAX_CUSTOM_PROGRAMS} saved programs used.
              </p>
            )
          )}

          <div className="space-y-2.5">
            {followingId && (
              <Door
                title="Start from the one I&rsquo;m on"
                sub={`Copy ${followingName ?? 'your current program'} and change what you like. Easiest, and it trains properly straight away.`}
                onClick={() => onCopy(followingId)}
                disabled={atLimit}
              />
            )}
            <Door
              title="Start from another AJM Fit program"
              sub="Use any program in the library as your starting point, then change it."
              onClick={() => setStep('pickLibrary')}
              disabled={atLimit}
            />
            <Door
              title="Start from scratch"
              sub="Choose how many days you train, then build each one yourself."
              onClick={() => setStep('dayCount')}
              disabled={atLimit}
            />
          </div>

          <button
            onClick={onCancel}
            className="min-h-tap w-full mt-5 py-3 text-ink-3 hover:text-ink-2 text-label font-display font-bold uppercase tracking-wide transition-colors duration-200"
          >
            Never mind
          </button>
        </>
      )}

      {/* ---------------------------------------------------- pick library */}
      {step === 'pickLibrary' && (
        <>
          <Back to="door" label="Back" />
          <h2 className="font-display font-extrabold text-xl text-white tracking-tight">Which program?</h2>
          <p className="text-ink-3 text-body font-body mt-1 mb-5">
            You&rsquo;ll get your own copy. The original stays exactly as it is.
          </p>

          {loading && <p className="text-ink-4 text-body font-body py-8 text-center">Loading&hellip;</p>}

          {library && library.length === 0 && !loading && (
            <p className="text-ink-4 text-body font-body py-8 text-center">
              Couldn&rsquo;t load the library. Try again in a moment.
            </p>
          )}

          <div className="space-y-2">
            {(library ?? []).map((p) => (
              <button
                key={p.id}
                onClick={() => onCopy(p.id)}
                className="min-h-tap w-full text-left px-4 py-3.5 rounded-card bg-surface-raised border border-white/[0.10] hover:border-white/[0.18] transition-colors duration-200 active:scale-[0.99]"
              >
                <span className="block text-white text-label font-display font-bold leading-snug">{p.name}</span>
                <span className="block text-ink-3 text-label font-body mt-1">
                  {p.days_per_week ? `${p.days_per_week} days a week` : 'Flexible'}
                  {p.split ? ` · ${p.split}` : ''}
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      {/* -------------------------------------------------------- day count */}
      {step === 'dayCount' && (
        <>
          <Back to="door" label="Back" />
          <h2 className="font-display font-extrabold text-xl text-white tracking-tight">
            How many days a week?
          </h2>
          <p className="text-ink-3 text-body font-body mt-1 mb-5">
            Be honest about what you&rsquo;ll actually do. You can change this later.
          </p>

          <div className="grid grid-cols-5 gap-2">
            {DAY_COUNT_CHOICES.map((n) => (
              <button
                key={n}
                onClick={() => {
                  setDays(n)
                  const options = templatesFor(n)
                  if (options.length <= 1) onScratch(options[0] ?? null, n)
                  else setStep('split')
                }}
                className="min-h-tap py-5 rounded-card bg-white/[0.04] border border-white/[0.08] text-white font-display font-extrabold text-xl hover:bg-white/[0.08] hover:border-white/[0.16] active:scale-95 transition-all duration-150"
              >
                {n}
              </button>
            ))}
          </div>
        </>
      )}

      {/* ------------------------------------------------------------ split */}
      {step === 'split' && days && (
        <>
          <Back to="dayCount" label="Back" />
          <h2 className="font-display font-extrabold text-xl text-white tracking-tight">
            How do you want to split it?
          </h2>
          <p className="text-ink-3 text-body font-body mt-1 mb-5">
            This just names your {days} days. You choose every exercise.
          </p>

          <div className="space-y-2.5">
            {templatesFor(days).map((t) => (
              <button
                key={t.key}
                onClick={() => onScratch(t, days)}
                className="min-h-tap w-full text-left px-5 py-4 rounded-card bg-white/[0.03] border border-white/[0.08] hover:bg-white/[0.06] hover:border-white/[0.14] transition-all duration-200 active:scale-[0.99]"
              >
                <span className="font-display font-bold text-base text-ink">{t.label}</span>
                <span className="block text-ink-3 text-label font-body mt-0.5">{t.sub}</span>
                <span className="block text-ink-4 text-caption font-body mt-1.5">{t.dayNames.join(' · ')}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </motion.div>
  )
}
