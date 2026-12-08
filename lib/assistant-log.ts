/**
 * Recording what Kid Striker was asked and what the gate said.
 *
 * Brief section 17's last step. See the migration
 * supabase/migrations/20261208_assistant_exchanges.sql for what is stored and
 * what is deliberately not.
 *
 * Takes its Supabase client as an argument rather than importing one, the same
 * shape as lib/weigh-ins.ts and lib/assistant-context.ts: this runs in a
 * server route, and a module that builds its own client cannot be tested
 * against a stub.
 */
import type { ValidationResult } from '@/lib/assistant-validate'

export interface ExchangeRecord {
  userId: string
  role: 'client' | 'coach'
  question: string
  /** What the client was shown. */
  answer: string
  /** What the model produced, when the gate replaced it. Null otherwise. */
  modelAnswer: string | null
  validation: ValidationResult
  factsSupplied: boolean
  missingCategories: string[]
  findingsRetrieved: string[]
  model: string
}

/**
 * The longest question and answer worth keeping whole.
 *
 * Answers are capped at 400 output tokens upstream, so this bites almost
 * never; it exists so a pasted wall of text cannot write an unbounded row.
 */
const MAX_TEXT = 4000

const clip = (s: string): string => {
  const t = String(s ?? '')
  return t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT)}…[truncated]` : t
}

/**
 * Write one exchange.
 *
 * NEVER THROWS, and the rule is the same one lib/nutrition-history.ts and
 * lib/weigh-ins.ts follow: the client has already been given their answer by
 * the time this runs. Failing the request because an audit row did not save
 * would turn a logging problem into a broken assistant. Failures are logged
 * loudly and swallowed.
 */
export async function recordExchange(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  r: ExchangeRecord
): Promise<void> {
  if (!r.userId) return
  try {
    const { error } = await admin.from('assistant_exchanges').insert({
      user_id: r.userId,
      asked_by_role: r.role,
      question: clip(r.question),
      answer: clip(r.answer),
      model_answer: r.modelAnswer === null ? null : clip(r.modelAnswer),
      verdict: r.validation.verdict,
      validation_codes: r.validation.codes,
      validation_notes: r.validation.notes,
      facts_supplied: r.factsSupplied,
      missing_categories: r.missingCategories,
      findings_retrieved: r.findingsRetrieved,
      model: r.model,
    })
    if (error) console.error('[assistant-log] insert failed', error)
  } catch (e) {
    console.error('[assistant-log] insert threw', e)
  }
}
