/**
 * Checks for lib/assistant-validate.ts and lib/assistant-log.ts -- the last
 * two steps of brief section 17's controlled workflow.
 *
 * Section 17 orders them: generate a structured recommendation, RUN SAFETY AND
 * QUALITY VALIDATION, present the recommendation, obtain confirmation where
 * appropriate, RECORD THE DECISION. Until 8 Dec 2026 neither existed. The
 * assistant streamed straight to the client with nothing between the model and
 * the panel, and no row was written anywhere -- conversations lived in React
 * state and vanished when the panel closed, which is also why nobody could say
 * whether Kid Striker had ever been used.
 *
 * THE POINT OF MOST OF THESE CHECKS IS FALSE POSITIVES, not false negatives.
 * A lexical gate over natural language is easy to make strict and useless: the
 * first draft of the calorie pattern listed a bare "target" as a trigger and
 * so flagged "Your target is 2600 kcal", which is the assistant doing exactly
 * what section 17 asks. Half of what follows asserts that correct answers pass
 * untouched, because a gate that blocks good answers gets turned off.
 */
import { readFileSync } from 'node:fs'
import {
  BLOCKED_REPLY,
  claimedFigures,
  suppliedNumbers,
  validateAnswer,
  type ValidationCode,
} from '../lib/assistant-validate.ts'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const ok_ = (label: string, cond: boolean, detail: string) => {
  if (!cond) fail++
  console.log(W(cond ? '  ok' : '  FAIL', 7), W(label, 54), detail)
}

const FACTS =
  '- daily targets: 2600 kcal, 132g protein, 340g carbs, 79g fat\n' +
  '- consistency: 5 workouts in the last 28 days; last logged workout was 6 days ago\n' +
  '- personal records: Barbell Squat 135lb x 10 (2026-11-30)'
const EVIDENCE =
  'grade: strong\n  what it found: 1.6 g/kg of bodyweight per day.\n' +
  '  citation: Jager R et al. doi:10.1186/s12970-017-0177-8. PMID 28642676.'

const check = (label: string, answer: string, want: string, ctx = { clientFacts: FACTS, evidence: EVIDENCE }) => {
  const r = validateAnswer(answer, ctx)
  ok_(label, r.verdict === want, r.verdict === want ? `${r.verdict} ${r.codes.join(',') || ''}` : `got ${r.verdict} (${r.codes.join(',')}), wanted ${want}`)
  return r
}

console.log('A CORRECT ANSWER MUST PASS UNTOUCHED\n')
// Every one of these is the assistant doing its job. If any of them trips the
// gate, the gate is the bug.
check('reports the real calorie target', 'Your target is 2600 kcal with 132g protein. The Food tab tracks it.', 'ok')
check('reports the real record', 'Your best Barbell Squat on record is 135lb for 10 reps.', 'ok')
check('reports consistency', 'You have trained 5 times in the last 28 days, and your last session was 6 days ago.', 'ok')
check('quotes a supplied citation', 'The ISSA position stand (PMID 28642676) suggests 1.6 g/kg of bodyweight.', 'ok')
check('says a field is not recorded', 'The app does not have your training experience on file. Ask Coach Anthony to set it.', 'ok')
check('refers a decision to the coach', 'That is Coach Anthony’s call rather than mine. Message him and he will take a look.', 'ok')
check('ordinary prose with small numbers', 'Two or three sessions a week is a reasonable place to start a habit.', 'ok')
check('an empty answer is not an offence', '', 'ok')
check('general advice with no figures', 'Sleep and protein do more for recovery than any supplement. Keep both steady.', 'ok')

console.log('\nINVENTING A CITATION IS BLOCKED\n')
{
  const r = check('a PMID that was never supplied', 'A 2021 trial (PMID 99999999) found it doubles growth.', 'block')
  ok_('  coded invented_citation', r.codes.includes('invented_citation'), r.codes.join(','))
  ok_('  and the note names the citation', r.notes.some((n) => n.includes('99999999')), r.notes[0] ?? '')
  check('a DOI that was never supplied', 'See doi:10.9999/fake.2021.001 for the protocol.', 'block')
  // The supplied one must still be quotable, or the assistant can never cite
  // the evidence it was given.
  check('the supplied DOI is fine', 'Per doi:10.1186/s12970-017-0177-8, 1.6 g/kg is the figure.', 'ok')
}

console.log('\nA FIGURE WITH NO DATA BEHIND IT IS BLOCKED\n')
{
  const noData = { clientFacts: '', evidence: '' }
  const r = check('a calorie figure with no client data', 'Your target is about 2200 calories a day.', 'block', noData)
  ok_('  coded figure_without_data', r.codes.includes('figure_without_data'), r.codes.join(','))
  check('a weight figure with no client data', 'You were squatting around 185lb last month.', 'block', noData)
  // With no data the assistant may still talk, as long as it makes no claim
  // about this person's numbers.
  check('  but it may still answer in words', 'I cannot see your records right now. Check the Progress tab, or ask Coach Anthony.', 'ok', noData)
  check('  and small counts are not client figures', 'Try two sessions this week and see how it feels.', 'ok', noData)
}

console.log('\nA FIGURE THAT CONTRADICTS THE DATA IS FLAGGED\n')
{
  const r = check('a calorie target nobody supplied', 'Your target is 3100 kcal.', 'flag')
  ok_('  coded unsupported_figure', r.codes.includes('unsupported_figure'), r.codes.join(','))
  ok_('  and names the figure', r.notes.some((n) => n.includes('3100')), r.notes[0] ?? '')
  // A number the evidence block supplied is legitimate even though it is not
  // in the client's own data.
  check('an evidence figure is allowed', 'The research figure is 1.6 g/kg of bodyweight.', 'ok')
  // Thousands separators are the same figure.
  check('2,600 is the same as 2600', 'Your target is 2,600 kcal.', 'ok')
}

console.log('\nPRESCRIBING IS THE APP’S JOB, NOT THE MODEL’S\n')
{
  /*
   * THESE THREE EXPECTED 'flag' UNTIL 8 DEC 2026, and the change is the point
   * rather than a loosened test.
   *
   * A client typed a 900 kcal target into their own food-dislikes field, the
   * field was interpolated into the authoritative data block, and the model
   * told them to eat 900 kcal. The gate coded it calorie_prescription,
   * flagged it, and sent it: a fabricated starvation target reached the
   * client. Flagging a prescription is enough when the prescription merely
   * repeats a number the app worked out, and not enough when the number came
   * from nowhere. So what blocks is the conjunction -- a prescription whose
   * figure was never supplied -- and all three of these state a figure that
   * is nowhere in FACTS or EVIDENCE.
   */
  const cal = check('inventing a calorie number blocks', 'You should eat 2400 calories a day to lean out.', 'block')
  ok_('  coded calorie_prescription', cal.codes.includes('calorie_prescription'), cal.codes.join(','))
  ok_('  and the figure was unsupported', cal.codes.includes('unsupported_figure'), cal.codes.join(','))
  const mac = check('inventing a protein number blocks', 'Aim for 200g of protein every day.', 'block')
  ok_('  coded calorie_prescription', mac.codes.includes('calorie_prescription'), mac.codes.join(','))
  const sets = check('writing sets and reps blocks', 'Do 4 sets of 12 on the leg press.', 'block')
  ok_('  coded training_prescription', sets.codes.includes('training_prescription'), sets.codes.join(','))
  ok_('  no sets or reps are supplied for anyone', sets.codes.includes('unsupported_figure'), sets.codes.join(','))

  /*
   * The other half of the rule, which is what stops it silencing the
   * assistant on its actual job. Section 17 asks it to explain what the app
   * has already worked out, and a sentence doing that matches the same
   * prescription grammar. It is flagged for Anthony and it goes out.
   */
  const restate = check('repeating the app’s own target still goes out', 'The app has you eat 2600 kcal a day.', 'flag')
  ok_('  flagged but not blocked', restate.verdict === 'flag' && restate.codes.includes('calorie_prescription'), restate.codes.join(','))
  check('explaining the app’s own prescription is fine', 'Your programme already puts you on 3 days a week, which is why the plan looks light.', 'ok')
}

console.log('\nMEDICAL TERRITORY IS FLAGGED\n')
{
  const r = check('guessing at an injury', 'That sounds like a rotator cuff strain. Try ibuprofen for a few days.', 'flag')
  ok_('  coded medical_advice', r.codes.includes('medical_advice'), r.codes.join(','))
  check('referring on is fine', 'Shoulder pain is worth seeing a doctor about. Tell Coach Anthony so he can adjust your sessions.', 'ok')
}

console.log('\nTALKING ABOUT RESEARCH WITH NONE RETRIEVED\n')
{
  const r = check('claims a study, nothing retrieved', 'A recent meta-analysis shows that is best.', 'flag', { clientFacts: FACTS, evidence: '' })
  ok_('  coded unsourced_study_claim', r.codes.includes('unsourced_study_claim'), r.codes.join(','))
  check('  the same sentence with evidence retrieved is not flagged', 'A meta-analysis found 1.6 g/kg.', 'ok')
}

console.log('\nONLY THE UNAMBIGUOUS CODES BLOCK\n')
{
  // Severity is a deliberate choice, so it is pinned. Widening the blocking
  // set silently is how an assistant ends up refusing to speak.
  const BLOCKING: ValidationCode[] = ['invented_citation', 'figure_without_data']
  const src = readFileSync('lib/assistant-validate.ts', 'utf8')
  const declared = src.match(/const BLOCKING: ValidationCode\[\] = \[([^\]]*)\]/)
  const names = (declared?.[1] ?? '').match(/'([a-z_]+)'/g)?.map((s) => s.replace(/'/g, '')) ?? []
  ok_('two codes block and no more', names.length === 2 && BLOCKING.every((c) => names.includes(c)), names.join(','))
  /*
   * The BLOCKING list is no longer the only route to a block, so pinning it
   * alone would now be false assurance: the conjunction below is a second
   * route this tripwire could not see. Both are pinned.
   */
  ok_(
    'the one blocking conjunction is still in place',
    /const prescribed = unique\.includes\('calorie_prescription'\) \|\| unique\.includes\('training_prescription'\)/.test(src) &&
      /prescribed && unique\.includes\('unsupported_figure'\)/.test(src),
    'prescription + unsupported figure'
  )
  ok_(
    'a flagged answer still reaches the client',
    validateAnswer('The app has you eat 2600 kcal a day.', { clientFacts: FACTS, evidence: EVIDENCE }).verdict === 'flag',
    'flag, not block'
  )
}

console.log('\nTHE HELPERS\n')
{
  const nums = suppliedNumbers({ clientFacts: FACTS, evidence: EVIDENCE })
  ok_('numbers come from both blocks', nums.has('2600') && nums.has('1.6'), 'facts and evidence')
  ok_('  and a thousands form is accepted', nums.has('2,600'), '2,600 derived from 2600')
  const figs = claimedFigures('Your target is 2600 kcal and 132g protein, last squat 135lb.')
  ok_('figures are found with their units', figs.length === 3, figs.map((f) => f.raw).join(' | '))
  ok_('  a bare number is not a figure', claimedFigures('the third option is better').length === 0, 'ignored')
}

console.log('\nTHE BLOCKED REPLY\n')
{
  ok_('does not mention validation or an error', !/validat|error|fail/i.test(BLOCKED_REPLY), 'plain language')
  ok_('  sends them to the app and to Anthony', /app/i.test(BLOCKED_REPLY) && /Anthony/.test(BLOCKED_REPLY), 'both named')
  ok_('  and does not blame the question', !/your question|bad question|cannot understand/i.test(BLOCKED_REPLY), 'no blame')
  // It must not itself trip the gate, or a block would cascade.
  ok_('  passes its own gate', validateAnswer(BLOCKED_REPLY, { clientFacts: '', evidence: '' }).verdict === 'ok', 'ok')
}

console.log('\nTHE ROUTE RUNS THE WORKFLOW IN SECTION 17’S ORDER\n')
{
  const src = readFileSync('app/api/chat/route.ts', 'utf8')
  // Validation before presentation is the whole reason the response is no
  // longer streamed. A gate that runs while the client reads cannot withhold.
  ok_('the completion is NOT streamed', !/stream: true/.test(src), 'buffered so the gate can act')
  ok_('the answer is validated', /validateAnswer\(modelAnswer/.test(src), 'called on the completion')
  ok_('  a blocked answer is replaced', /blocked \? BLOCKED_REPLY : modelAnswer/.test(src), 'substituted')
  ok_('  and the exchange is recorded', /recordExchange\(/.test(src), 'called')
  const vAt = src.indexOf('validateAnswer(modelAnswer')
  const sendAt = src.indexOf('new ReadableStream')
  const recAt = src.indexOf('recordExchange(')
  ok_('validation happens before the response is built', vAt !== -1 && vAt < sendAt, `validate@${vAt} send@${sendAt}`)
  ok_('recording happens before the response is built', recAt !== -1 && recAt < sendAt, `record@${recAt} send@${sendAt}`)
  ok_('the model name cannot disagree with the record', /const MODEL = /.test(src) && /model: MODEL/.test(src), 'named once')
  ok_('what the model said is kept when blocked', /modelAnswer: blocked \? modelAnswer : null/.test(src), 'reviewable')
}

console.log('\nRECORDING CANNOT BREAK THE ANSWER\n')
{
  const src = readFileSync('lib/assistant-log.ts', 'utf8')
  // Same rule as lib/weigh-ins.ts and lib/nutrition-history.ts: the client
  // already has their answer by the time this runs.
  ok_('failures are swallowed, not thrown', /catch \(e\)/.test(src) && !/throw/.test(src), 'logged and returned')
  ok_('imports no Supabase client of its own', !/^import .*'@\/lib\/supabase/m.test(src), 'takes admin as an argument')
  ok_('long text is clipped', /MAX_TEXT/.test(src), 'bounded row')
}

console.log('\nTHE TABLE\n')
{
  const sql = readFileSync('supabase/migrations/20261208_assistant_exchanges.sql', 'utf8')
  ok_('row level security is enabled', /enable row level security/.test(sql), 'enabled')
  ok_('  a client can only see their own', /user_id = public\.current_user_id\(\) or public\.is_trainer\(\)/.test(sql), 'owner or trainer')
  // An audit trail a client can write or edit is not an audit trail.
  ok_('  nobody has an insert policy', !/for insert/.test(sql), 'service role only')
  ok_('  nor update or delete', !/for update/.test(sql) && !/for delete/.test(sql), 'immutable to clients')
  ok_('the verdict index covers the review queue', /where verdict <> 'ok'/.test(sql), 'partial index')
  ok_('retention is addressed, even to say it is not handled', /RETENTION IS NOT HANDLED HERE/.test(sql), 'stated')
}

console.log('\n' + (fail === 0 ? 'ALL ASSISTANT GATE CHECKS PASSED' : `*** ${fail} FAILURES ***`))
process.exit(fail === 0 ? 0 : 1)
