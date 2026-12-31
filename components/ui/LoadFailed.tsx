'use client'

/**
 * "We could not load this", which is not the same as "you have none".
 *
 * Several screens read a failed request as an empty answer: a client on one bar
 * of signal was told no program had been assigned. This is what they see
 * instead, with the one action that helps.
 */
export default function LoadFailed({ title, line }: { title: string; line?: string }) {
  return (
    <div role="alert" className="min-h-[50vh] flex flex-col items-center justify-center text-center px-6">
      <p className="font-display font-bold text-lg text-white">{title}</p>
      <p className="text-ink-2 text-body font-body mt-2 max-w-[34ch] leading-relaxed">
        {line ?? 'Check your connection and try again. Nothing you saved has been changed.'}
      </p>
      <button
        onClick={() => window.location.reload()}
        className="min-h-tap inline-flex items-center justify-center mt-5 px-6 rounded-control bg-brand-bluefill text-white text-label font-display font-bold uppercase tracking-[0.12em] hover:bg-brand-bluefillhover active:scale-[0.98] transition-all duration-200"
      >
        Try again
      </button>
    </div>
  )
}
