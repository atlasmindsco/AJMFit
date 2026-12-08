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
  citationKey,
  KNOWN_GAPS,
  type EvidenceGrade,
  type Alignment,
  type SourceType,
} from '../lib/research.ts'

// Relative to now, not to a date baked in when this file was written: a
// hardcoded ceiling fails the day somebody adds a finding reviewed today.
// Declared up here because the traceability loop below needs it too.
const TODAY = new Date().toISOString().slice(0, 10)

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
const SOURCE_TYPES: SourceType[] = ['journal', 'report', 'regulation']

console.log('INVENTORY\n')
ok_('there are findings at all', FINDINGS.length > 0, `${FINDINGS.length} findings`)
eq('every finding id is unique', new Set(FINDINGS.map((f) => f.id)).size, FINDINGS.length)
// Uniqueness is checked on the identifier each KIND of source actually has.
// This used to be "every DOI is unique" and "every PMID is unique", which a
// regulation (no DOI, no PMID) and a consensus report (no PMID) both failed by
// colliding on the empty string -- while two papers sharing a DOI with
// different PMIDs would have slipped through both.
eq('every source is cited once', new Set(FINDINGS.map((f) => citationKey(f.citation))).size, FINDINGS.length)
for (const t of ['journal', 'report'] as const) {
  const withDoi = FINDINGS.filter((f) => f.citation.sourceType === t).map((f) => f.citation.doi)
  eq(`every ${t} DOI is unique`, new Set(withDoi).size, withDoi.length)
}

console.log('\nEVERY FINDING IS TRACEABLE\n')
for (const f of FINDINGS) {
  const c = f.citation
  const problems: string[] = []
  if (!/^RES-\d{3}$/.test(f.id)) problems.push('id format')
  if (!c.title || c.title.length < 20) problems.push('title')
  if (!c.authors || !c.authors.includes(' ')) problems.push('authors')
  if (!c.journal) problems.push('journal')
  if (!/^\d{4}(-\d{2}){0,2}$/.test(c.published)) problems.push(`published "${c.published}"`)
  // Identifiers by kind of source, because requiring a DOI and a PMID of
  // everything made a consensus report and a federal regulation impossible to
  // record honestly -- the first attempt put empty strings in both and the
  // checks here caught it, which is the point.
  if (SOURCE_TYPES.indexOf(c.sourceType) === -1) problems.push(`sourceType "${c.sourceType}"`)
  if (c.sourceType === 'journal') {
    // A DOI is assigned on publication; PubMed indexes most of what we cite.
    if (!/^10\.\d{4,}\//.test(c.doi)) problems.push(`doi "${c.doi}"`)
    if (!/^\d{7,8}$/.test(c.pmid)) problems.push(`pmid "${c.pmid}"`)
  } else if (c.sourceType === 'report') {
    if (!/^10\.\d{4,}\//.test(c.doi)) problems.push(`report needs a doi, has "${c.doi}"`)
    if (c.pmid) problems.push('report should not carry a pmid')
  } else if (c.sourceType === 'regulation') {
    // No DOI and no PMID exist, so the public text and the date it was read
    // are what make the claim checkable by someone else.
    if (c.doi || c.pmid) problems.push('regulation should carry neither doi nor pmid')
    if (!c.openAccess) problems.push('regulation needs a public link to its text')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c.accessed ?? '')) problems.push(`accessed "${c.accessed}"`)
  }
  if (c.accessed && c.accessed > TODAY) problems.push(`accessed in the future "${c.accessed}"`)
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
for (const f of FINDINGS) {
  ok_(`${f.id} not reviewed in the future`, f.lastReviewed <= TODAY, f.lastReviewed)
}

console.log('\nCITATIONS ARE USABLE\n')
// This check used to be `s.includes('doi:') && s.includes('PMID') &&
// s.includes(f.citation.pmid)`, and the last clause is vacuous for an entry
// with no PMID: every string contains the empty string. So the two entries
// whose citations formatted as "... doi:. PMID ." passed it. Each kind of
// source is now asked for the identifiers it actually has, and asked NOT to
// print the ones it does not.
for (const f of FINDINGS) {
  const c = f.citation
  const s = formatCitation(c)
  const problems: string[] = []
  if (s.length < 80) problems.push('too short to be a citation')
  if (!s.includes(c.title.slice(0, 20))) problems.push('does not name the work')
  if (c.doi && !s.includes(`doi:${c.doi}`)) problems.push('drops the doi')
  if (c.pmid && !s.includes(`PMID ${c.pmid}`)) problems.push('drops the pmid')
  if (!c.doi && s.includes('doi:')) problems.push('prints an empty doi')
  if (!c.pmid && s.includes('PMID')) problems.push('prints an empty pmid')
  if (!c.doi && !c.pmid && !s.includes(c.accessed ?? '\u0000')) problems.push('no identifier at all')
  ok_(`${f.id} formats`, problems.length === 0, problems.length ? problems.join(', ') : s.slice(0, 64) + '...')
}

console.log('\n' + (fail === 0 ? 'ALL RESEARCH CHECKS PASSED' : `*** ${fail} FAILURES ***`))
// The sweep that runs these suites decides pass or fail from the exit code,
// so a suite that counts a failure and then exits 0 is a suite whose failures
// nobody sees. This file had no exit at all.
process.exit(fail === 0 ? 0 : 1)
