/**
 * Retrieval over the validated evidence base, for the assistant.
 *
 * Brief section 17 asks the controlled workflow to "retrieve applicable
 * validated programming or nutrition rules" and says the AI "should explain
 * the existing intelligence rather than contradict it". lib/research.ts is
 * that intelligence -- eighteen findings with citations, grades, limitations
 * and contraindications, plus the ALIGNMENT table recording where this app's
 * own rules sit against them -- and on 7 Dec 2026 nothing in the assistant
 * path touched it.
 *
 * WHAT IT REPLACES, PARTLY. lib/chea.ts searchKnowledgeBase counts raw
 * substring hits over knowledge-base.json, whose own header says: "it counts
 * raw substring hits, so 'arm' matches 'warm' and 'harm'. That was tolerable
 * as a way to pull a paragraph out of a textbook and is not a foundation for
 * anything. Replace it with real retrieval when the research base lands." The
 * research base has landed. That file is now 14 chunks of the public-domain
 * Dietary Guidelines, having been 1,610 chunks of which 1,596 were three
 * copyrighted works, and it stays for the dietary-guidance questions it can
 * still answer.
 *
 * WHY THE MATCHING IS DIFFERENT HERE. Word boundaries rather than substrings,
 * a stopword list, and a score built from DISTINCT terms matched rather than
 * total occurrences -- so a long entry does not win by being long, which is
 * what frequency counting does. It is still lexical matching and not
 * embeddings; it is honest about being a keyword search over eighteen
 * documents, which is a problem size where that works.
 *
 * WHAT GOES INTO THE PROMPT, and this is the part that matters for safety: the
 * grade and the limitations travel WITH the finding, every time. A finding
 * rendered as a bare recommendation invites the model to state consensus as
 * measurement, which is the exact failure tools/verify-research.ts was written
 * to catch in the knowledge base itself.
 */
import { FINDINGS, ALIGNMENT, formatCitation, type Finding, type RuleAlignment } from '@/lib/research'

/** Words carrying no retrieval signal, plus the ones every question here contains. */
const STOPWORDS = new Set([
  'the', 'and', 'for', 'are', 'but', 'not', 'you', 'your', 'with', 'this', 'that', 'can',
  'how', 'what', 'why', 'when', 'should', 'would', 'could', 'does', 'did', 'has', 'have',
  'been', 'was', 'were', 'will', 'from', 'about', 'into', 'than', 'then', 'them', 'they',
  'its', 'it', 'is', 'of', 'to', 'in', 'on', 'at', 'as', 'be', 'do', 'if', 'or', 'my', 'me',
  'i', 'a', 'an', 'am', 'get', 'got', 'any', 'all', 'more', 'most', 'much', 'many',
  // Domain words so common in this app that they match everything.
  'exercise', 'workout', 'training', 'train', 'gym', 'fitness', 'help',
  // Ordinary verbs and qualifiers carrying no retrieval signal. "doing" is
  // here because "what is my cat doing" matched RES-002 on it -- a real hit on
  // a real word in that entry's text, and meaningless. Caught by the verifier
  // asserting that an off-topic question returns nothing.
  'doing', 'done', 'going', 'make', 'makes', 'making', 'need', 'needs', 'want',
  'wants', 'like', 'take', 'takes', 'give', 'gives', 'use', 'using', 'know',
  'think', 'say', 'says', 'tell', 'see', 'look', 'feel', 'feels', 'keep',
])

export function queryTerms(query: string): string[] {
  const raw = String(query ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
  return Array.from(new Set(raw))
}

/**
 * Whole-word test, so "arm" no longer matches "warm" or "harm".
 *
 * Anchored at the start of a word only, not at the end, so "protein" matches
 * "proteins" and "squat" matches "squats". The reverse does not follow: a
 * client typing "squats" would miss "squat", so a trailing "s" is tried as
 * well. That is the whole of the stemming here and it is deliberate -- a real
 * stemmer over eighteen documents would be more machinery than the problem
 * deserves, and the asymmetry is worth stating rather than discovering.
 */
const hasWord = (haystack: string, word: string): boolean => {
  const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (new RegExp(`\\b${esc(word)}`, 'i').test(haystack)) return true
  return word.length > 4 && word.endsWith('s')
    ? new RegExp(`\\b${esc(word.slice(0, -1))}`, 'i').test(haystack)
    : false
}

export interface ScoredFinding {
  finding: Finding
  score: number
  matched: string[]
}

/**
 * Findings relevant to a question, best first.
 *
 * The topic line is weighted three times a body match: it is the human
 * summary of what the entry is about, so a term appearing there is a much
 * stronger signal than the same term buried in a limitations paragraph.
 */
export function searchFindings(query: string, topK = 3): ScoredFinding[] {
  const terms = queryTerms(query)
  if (terms.length === 0) return []

  const scored = FINDINGS.map((finding) => {
    const topic = `${finding.topic} ${finding.citation.title}`
    const body = `${finding.outcome} ${finding.practicalRecommendation} ${finding.populations.join(' ')}`
    const matched: string[] = []
    let score = 0
    for (const t of terms) {
      const inTopic = hasWord(topic, t)
      const inBody = hasWord(body, t)
      if (inTopic) score += 3
      if (inBody) score += 1
      if (inTopic || inBody) matched.push(t)
    }
    return { finding, score, matched }
  })

  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.finding.id.localeCompare(b.finding.id))
    .slice(0, topK)
}

/**
 * Rule-alignment entries relevant to a question.
 *
 * These are what let the assistant EXPLAIN the app rather than second-guess
 * it: "your rest timer says 120 seconds because..." comes from here. The
 * alignment value travels too, so a rule the review marked above_evidence is
 * not presented as settled.
 */
export function searchAlignments(query: string, topK = 2): RuleAlignment[] {
  const terms = queryTerms(query)
  if (terms.length === 0) return []
  return ALIGNMENT.map((a) => {
    const text = `${a.rule} ${a.current}`
    let score = 0
    for (const t of terms) if (hasWord(text, t)) score += 2
    // The note is long and explanatory; a match there counts for less.
    for (const t of terms) if (hasWord(a.note, t)) score += 1
    return { a, score }
  })
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score)
    .slice(0, topK)
    .map((x) => x.a)
}

/**
 * The evidence block for the prompt.
 *
 * Returns an empty string when nothing matched, and the caller must say so
 * rather than filling the silence: section 17 asks for uncertainty to be
 * communicated clearly, and an empty reference block is the commonest form of
 * it.
 */
export function renderEvidence(query: string): string {
  const findings = searchFindings(query)
  const alignments = searchAlignments(query)
  if (findings.length === 0 && alignments.length === 0) return ''

  const out: string[] = []

  if (findings.length) {
    out.push(
      'VALIDATED EVIDENCE. These are the only studies, guidelines or numbers you may cite. Quote the grade as given: a consensus or practice grade is agreement, not measurement, and must not be stated as proof.'
    )
    for (const { finding: f } of findings) {
      out.push('')
      out.push(`[${f.id}] ${f.topic}`)
      out.push(`  grade: ${f.grade} (${f.design.replace(/_/g, ' ')})`)
      out.push(`  what it found: ${f.outcome}`)
      out.push(`  what we do about it: ${f.practicalRecommendation}`)
      out.push(`  limitations: ${f.limitations}`)
      if (f.contraindications) out.push(`  do not apply to: ${f.contraindications}`)
      out.push(`  citation: ${formatCitation(f.citation)}`)
    }
  }

  if (alignments.length) {
    out.push('')
    out.push(
      'HOW THIS APP’S OWN RULES STAND AGAINST THAT EVIDENCE. Use these to explain what the app already does. Do not contradict a rule here; if the client disagrees with one, explain the reasoning and refer them to Coach Anthony.'
    )
    for (const a of alignments) {
      out.push('')
      out.push(`[rule] ${a.rule}`)
      out.push(`  what it does: ${a.current}`)
      out.push(`  standing against the evidence: ${a.alignment.replace(/_/g, ' ')}`)
      out.push(`  reasoning: ${a.note}`)
    }
  }

  return out.join('\n')
}
