/**
 * Checks for lib/research.ts.
 *
 * A knowledge base is only worth having if its entries cannot quietly rot into
 * assertions with no source behind them. That is the failure mode here: not a
 * crash, but a finding that loses its PMID, a grade that drifts up, or a
 * recommendation that sounds like a quotation and is actually ours.
 *
 * So every check below is about traceability rather than about fitness
 * science, which this file is in no position to adjudicate:
 *   - every finding resolves to a real citation with a DOI and a PMID
 *   - every grade is from the fixed vocabulary, not invented
 *   - every rule alignment points at findings that exist
 *   - every claim of support is backed by at least one finding
 *   - conflicts name real findings on both sides
 *   - review dates are real dates and in the past
 */
import {
  FINDINGS,
  CONFLICTS,
  ALIGNMENT,
  findingById,
  findingsByGrade,
  alignmentsNeedingReview,
  formatCitation,
  findingsDueReview,
  KNOWN_GAPS,
  type EvidenceGrade,
  type Alignment,
} from '../lib/research.ts'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0

const eq = (label: string, got: any, want: any) => {
  const ok = got === want
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 50), W(got, 12), ok ? '' : `expected ${want}`)
}
const ok_ = (label: string, cond: boolean, detail: string) => {
  if (!cond) fail++
  console.log(W(cond ? '  ok' : '  FAIL', 7), W(label, 50), detail)
}

const GRADES: EvidenceGrade[] = ['strong', 'moderate', 'limited', 'consensus', 'practice', 'hypothesis']
const ALIGNMENTS: Alignment[] = ['supported', 'below_evidence', 'above_evidence', 'unsupported', 'contradicted']

console.log('INVENTORY\n')
ok_('there are findings at all', FINDINGS.length > 0, `${FINDINGS.length} findings`)
eq('every finding id is unique', new Set(FINDINGS.map((f) => f.id)).size, FINDINGS.length)
eq('every DOI is unique', new Set(FINDINGS.map((f) => f.citation.doi)).size, FINDINGS.length)
eq('every PMID is unique', new Set(FINDINGS.map((f) => f.citation.pmid)).size, FINDINGS.length)

console.log('\nEVERY FINDING IS TRACEABLE\n')
for (const f of FINDINGS) {
  const c = f.citation
  const problems: string[] = []
  if (!/^RES-\d{3}$/.test(f.id)) problems.push('id format')
  if (!c.title || c.title.length < 20) problems.push('title')
  if (!c.authors || !c.authors.includes(' ')) problems.push('authors')
  if (!c.journal) problems.push('journal')
  if (!/^\d{4}(-\d{2}){0,2}$/.test(c.published)) problems.push(`published "${c.published}"`)
  // A DOI is the one identifier that must always be there. PubMed indexes
  // most but not all of what we would cite; a DOI is assigned on publication.
  if (!/^10\.\d{4,}\//.test(c.doi)) problems.push(`doi "${c.doi}"`)
  if (!/^\d{7,8}$/.test(c.pmid)) problems.push(`pmid "${c.pmid}"`)
  if (GRADES.indexOf(f.grade) === -1) problems.push(`grade "${f.grade}"`)
  if (!f.populations.length) problems.push('no population')
  if (!f.outcome || f.outcome.length < 80) problems.push('outcome too thin')
  if (!f.practicalRecommendation || f.practicalRecommendation.length < 40) problems.push('no recommendation')
  if (!f.limitations || f.limitations.length < 40) problems.push('no limitations')
  if (!f.contraindications || f.contraindications.length < 10) problems.push('no contraindications')
  if (!f.participantExperience) problems.push('no participant experience')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.lastReviewed)) problems.push('lastReviewed')
  ok_(`${f.id} complete`, problems.length === 0, problems.length ? problems.join(', ') : f.topic)
}

console.log('\nNOTHING OVERSTATES ITS EVIDENCE\n')
// A position stand is agreement, not measurement. Grading one 'strong' is the
// commonest way a knowledge base inflates: it reads as settled science when it
// is a committee summarising a thin literature.
for (const f of FINDINGS) {
  if (f.design === 'position_stand') {
    ok_(`${f.id} position stand is not graded strong`, f.grade !== 'strong', `graded ${f.grade}`)
  }
}
// Nothing may claim 'strong' without a design that can carry it.
const STRONG_DESIGNS = ['overview_of_reviews', 'network_meta_analysis', 'meta_analysis']
for (const f of findingsByGrade('strong')) {
  ok_(`${f.id} strong grade has a design to match`, STRONG_DESIGNS.indexOf(f.design) !== -1, f.design)
}
// A small meta-analysis must not be graded above moderate.
for (const f of FINDINGS) {
  if (f.sampleSize != null && f.sampleSize < 500) {
    ok_(`${f.id} small sample is not graded strong`, f.grade !== 'strong', `n=${f.sampleSize}, ${f.grade}`)
  }
}

console.log('\nCONFLICTS NAME REAL FINDINGS\n')
ok_('conflicts are recorded', CONFLICTS.length > 0, `${CONFLICTS.length}`)
for (const c of CONFLICTS) {
  ok_(`${c.id} names two or more findings`, c.between.length >= 2, c.between.join(' vs '))
  const missing = c.between.filter((id) => findingById(id) === null)
  ok_(`${c.id} all sides exist`, missing.length === 0, missing.length ? `unknown: ${missing.join(',')}` : 'all resolve')
  ok_(`${c.id} says what we do meanwhile`, c.resolution.length > 60, `${c.resolution.length} chars`)
}

console.log('\nRULE ALIGNMENT IS HONEST\n')
ok_('alignments are recorded', ALIGNMENT.length > 0, `${ALIGNMENT.length} rules reviewed`)
for (const a of ALIGNMENT) {
  ok_(`"${a.rule.replace('lib/', '')}" cites findings`, a.findings.length > 0, a.findings.join(','))
  const missing = a.findings.filter((id) => findingById(id) === null)
  ok_(`  and they all exist`, missing.length === 0, missing.length ? `unknown: ${missing.join(',')}` : 'all resolve')
  ok_(`  alignment value is valid`, ALIGNMENTS.indexOf(a.alignment) !== -1, a.alignment)
  ok_(`  explains itself`, a.note.length > 80, `${a.note.length} chars`)
  ok_(`  states what the rule does`, a.current.length > 20, `${a.current.length} chars`)
}

// The point of the exercise: a rule called 'supported' must point at evidence,
// and a gap must not be silently recorded as fine.
for (const a of ALIGNMENT.filter((x) => x.alignment === 'supported')) {
  const grades = a.findings.map((id) => findingById(id)!.grade)
  ok_(
    `"${a.rule.replace('lib/', '')}" support is not built on a hypothesis`,
    !grades.includes('hypothesis'),
    grades.join(',')
  )
}
ok_(
  'the review found gaps, not just agreement',
  alignmentsNeedingReview().length > 0,
  `${alignmentsNeedingReview().length} of ${ALIGNMENT.length} rules need review`
)

console.log('\nLICENSING\n')
// The reason this file exists rather than another copy of someone's textbook.
for (const f of FINDINGS) {
  const bulk = f.outcome.length + f.practicalRecommendation.length + f.limitations.length
  ok_(`${f.id} is a summary, not a reproduction`, bulk < 2600, `${bulk} chars`)
}
ok_(
  'open-access links are given where they exist',
  FINDINGS.filter((f) => f.citation.openAccess !== null).length >= 4,
  `${FINDINGS.filter((f) => f.citation.openAccess !== null).length} of ${FINDINGS.length} have free full text`
)

console.log('\nGAPS ARE RECORDED, NOT PAPERED OVER\n')
ok_('gaps are recorded at all', KNOWN_GAPS.length > 0, `${KNOWN_GAPS.length} topics searched without result`)
for (const g of KNOWN_GAPS) {
  const problems: string[] = []
  if (!g.topic) problems.push('no topic')
  // The searched field is the whole point: it stops the next person repeating
  // a search that already came back empty.
  if (!g.searched || g.searched.length < 60) problems.push('does not say what was searched')
  if (!g.outcome || g.outcome.length < 80) problems.push('does not say what came back')
  ok_(`"${g.topic}"`, problems.length === 0, problems.length ? problems.join(', ') : g.rule ? 'has a rule waiting on it' : 'no rule waiting')
}
// A gap must not quietly become an alignment: if a rule is named in a gap, no
// ALIGNMENT entry may claim evidence for that same rule.
for (const g of KNOWN_GAPS) {
  if (!g.rule) continue
  const file = g.rule.split(':')[0]
  const claimed = ALIGNMENT.filter((a) => a.rule.split(' ')[0] === file.split(' ')[0] && a.alignment === 'supported')
  ok_(`  "${g.topic}" is not also claimed as supported`,
    !claimed.some((a) => g.rule!.includes(a.rule.split(' ').slice(1).join(' '))),
    'no alignment claims evidence for a rule listed as a gap')
}

console.log('\nREVIEW PROCESS\n')
eq('nothing is due review yet at 12 months', findingsDueReview('2026-12-02', 12).length, 0)
ok_(
  'but the 2017 stands come due inside two years',
  findingsDueReview('2028-01-01', 12).length >= 2,
  `${findingsDueReview('2028-01-01', 12).length} due by Jan 2028`
)
// Relative to now, not to a date baked in when this file was written: a
// hardcoded ceiling fails the day somebody adds a finding reviewed today.
const TODAY = new Date().toISOString().slice(0, 10)
for (const f of FINDINGS) {
  ok_(`${f.id} not reviewed in the future`, f.lastReviewed <= TODAY, f.lastReviewed)
}

console.log('\nCITATIONS ARE USABLE\n')
for (const f of FINDINGS) {
  const s = formatCitation(f.citation)
  const good = s.includes('doi:') && s.includes('PMID') && s.includes(f.citation.pmid) && s.length > 80
  ok_(`${f.id} formats`, good, s.slice(0, 72) + '...')
}

console.log('\n' + (fail === 0 ? 'ALL RESEARCH CHECKS PASSED' : `*** ${fail} FAILURES ***`))
