'use client'

/** Names what did not load, so a short list is not mistaken for a quiet day. */
export default function PartlyLoaded({ missing }: { missing: string[] }) {
  if (missing.length === 0) return null
  return (
    <div role="alert" className="mb-8 rounded-card bg-state-warning/[0.08] border border-state-warning/30 px-5 py-4">
      <p className="font-display font-bold text-label text-white">Some of this did not load</p>
      <p className="text-ink-2 text-label font-body mt-1 leading-relaxed">
        Missing: {missing.join(', ')}. Who needs attention may be wrong until it does.
      </p>
      <button
        onClick={() => window.location.reload()}
        className="min-h-tap inline-flex items-center justify-center mt-3 px-5 rounded-control bg-white/[0.08] text-white text-label font-display font-bold uppercase tracking-[0.12em] hover:bg-white/[0.14] transition-colors duration-200"
      >
        Try again
      </button>
    </div>
  )
}
