'use client'

/**
 * The weekly report.
 *
 * Most of what this draws will be refusals, and that is the design. The rules
 * live in lib/weekly-report.ts; this file only decides what a finding and a
 * refusal look like.
 *
 * A refusal is NOT greyed out, collapsed or apologised for. It says what was
 * missing and what would change it, in the same type size as a finding,
 * because "two weigh-ins is not a trend, three over a fortnight would be" is
 * the single most useful sentence this screen can show somebody who has
 * weighed in twice.
 */
import type { ReportSection } from '@/lib/weekly-report'

export default function WeeklyReport({
  sections,
  priority,
  weekLabel,
}: {
  sections: ReportSection[]
  priority: string
  weekLabel: string
}) {
  const findings = sections.filter((s) => s.kind === 'finding').length

  return (
    <div className="rounded-card bg-surface-raised border border-white/[0.06] overflow-hidden">
      <div className="px-5 py-4 border-b border-white/[0.06]">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-[0.18em]">
            Your week
          </p>
          <p className="text-ink-4 text-caption font-body shrink-0 tabular-nums">{weekLabel}</p>
        </div>
        <p className="text-ink-2 text-body font-body mt-1.5 leading-relaxed">
          {findings === 0
            ? 'Nothing was logged this week, so there is nothing here the app can stand behind.'
            : `${findings} of ${sections.length} sections had enough behind them to say something.`}
        </p>
      </div>

      <div className="divide-y divide-white/[0.06]">
        {sections.map((s) => (
          <div key={s.id} className="px-5 py-4">
            <div className="flex items-baseline gap-2">
              <p className="text-ink-3 text-caption font-display font-bold uppercase tracking-[0.18em]">
                {s.title}
              </p>
              {s.kind === 'insufficient' && (
                <span className="text-ink-4 text-badge font-body">not enough yet</span>
              )}
            </div>

            {s.kind === 'finding' ? (
              <>
                <p className="text-white text-body font-display font-bold mt-1">{s.headline}</p>
                {s.detail && <p className="text-ink-2 text-body font-body mt-0.5 leading-relaxed">{s.detail}</p>}
              </>
            ) : (
              <>
                <p className="text-ink-2 text-body font-body mt-1 leading-relaxed">{s.why}</p>
                <p className="text-ink-4 text-body font-body mt-1 leading-relaxed">{s.whatWouldHelp}</p>
              </>
            )}
          </div>
        ))}
      </div>

      <div className="px-5 py-4 bg-brand-bluefill/[0.08] border-t border-brand-blueink/20">
        <p className="text-brand-blueink text-caption font-display font-bold uppercase tracking-[0.18em]">
          Next week
        </p>
        <p className="text-white text-body font-body mt-1 leading-relaxed">{priority}</p>
      </div>
    </div>
  )
}
