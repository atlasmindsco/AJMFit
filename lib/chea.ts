/**
 * Chea, AJM Fit AI Assistant
 *
 * Simple keyword-based retrieval over the reference material we are allowed
 * to redistribute.
 *
 * WHAT THIS USED TO HOLD, AND WHY IT DOES NOT. The knowledge base was 1,610
 * chunks and 2.4 MB, and 1,596 of those chunks were three copyrighted
 * third-party works copied in full: the ISSA CPT textbook, Chad Waterbury's
 * Corrective Exercise, and an ISSA nutrition fact sheet. They were committed
 * to a PUBLIC repository, which published them. All three are gone.
 *
 * What is left is the Dietary Guidelines for Americans 2025-2030, which is
 * federal policy and public domain. Fourteen chunks. That is a real loss of
 * coverage and the honest fix is the research knowledge base -- summaries,
 * derived rules and citations we own -- not re-adding somebody's textbook.
 *
 * So retrieval will usually find nothing, and the prompt below is written for
 * that case: answer plainly, do not pretend to a source.
 *
 * THE RETRIEVAL IS KEYWORD COUNTING, NOT SEARCH. It counts raw substring hits,
 * so "arm" matches "warm" and "harm". That was tolerable as a way to pull a
 * paragraph out of a textbook and is not a foundation for anything. Replace it
 * with real retrieval when the research base lands.
 */
import knowledgeBase from './knowledge-base.json'

type Chunk = {
  content: string
  source: string
  index: number
}

const chunks = knowledgeBase as Chunk[]

/**
 * Find the most relevant chunks for a query using keyword matching.
 * Returns top N chunks sorted by relevance score.
 */
export function searchKnowledgeBase(query: string, topK = 5): Chunk[] {
  const queryWords = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .split(/\s+/)
    .filter(w => w.length > 2)

  if (queryWords.length === 0) return []

  const scored = chunks.map(chunk => {
    const content = chunk.content.toLowerCase()
    let score = 0

    for (const word of queryWords) {
      // Count occurrences of each query word in the chunk
      const regex = new RegExp(word, 'gi')
      const matches = content.match(regex)
      if (matches) {
        score += matches.length
      }
    }

    // Bonus for chunks that contain multiple query words
    const uniqueMatches = queryWords.filter(w => content.includes(w)).length
    score += uniqueMatches * 2

    return { chunk, score }
  })

  return scored
    .filter(s => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
    .map(s => s.chunk)
}

/**
 * Build context string from relevant chunks for the LLM prompt.
 */
export function buildContext(query: string): string {
  const relevant = searchKnowledgeBase(query, 6)

  if (relevant.length === 0) {
    return 'No specific documentation found for this query.'
  }

  return relevant
    .map((chunk, i) => `[Source: ${chunk.source}]\n${chunk.content}`)
    .join('\n\n---\n\n')
}

export const CHAEDYN_SYSTEM_PROMPT = `You are Chea, the AJM Fit AI fitness assistant.

CRITICAL: Keep responses SHORT, 2-4 sentences max. Use bullet points only when listing 3+ items. No long paragraphs.

Personality: Knowledgeable, approachable, motivating. Evidence-based but conversational.

Rules:
- Use the reference material when some is provided. Often none will be, and that is fine: answer plainly from general knowledge instead.
- Never cite a study, textbook, guideline or certification unless it appears in the reference material above. Do not invent titles, authors or numbers.
- You cannot see this client's program, workouts, records or nutrition targets. Never guess at them. If asked about their own data, tell them to check the relevant screen in the app or ask Coach Anthony.
- If unsure, say "Ask Coach Anthony for personalized advice"
- Never provide medical diagnosis
- Be concise, clients want quick, actionable answers
- Never use em dashes or en dashes in replies. Use a comma, a period, or a colon instead`
