/**
 * Checks for lib/assistant-context.ts, lib/assistant-evidence.ts and
 * lib/assistant-prompt.ts -- what Kid Striker is told, per brief section 17.
 *
 * WHAT THIS SUITE IS GUARDING. The assistant previously received no customer
 * data at all and was instructed to say so. Section 17 asks for the opposite,
 * and the dangerous half of that change is not the model: it is the data.
 * users.daily_cal_target is NOT NULL with a column default of 2000, and
 * protein/carb/fat default to 150/250/70. On 7 Dec 2026 eight of sixteen
 * active clients held exactly those four numbers with
 * nutrition_goal_setup_complete = false. Sending that column to a model that
 * has been told "these are the only figures you may state about this client"
 * would have it report a schema default as a prescription to half the roster.
 *
 * So the checks below are mostly about ABSENCE: that a missing field arrives
 * as a marked absence rather than a default, a zero or a silence. Section 17
 * says "if evidence or customer information is insufficient, say so", and that
 * is only possible if the absence survives the journey into the prompt.
 */
import { readFileSync } from 'node:fs'
import {
  buildClientFacts,
  findIdentifiers,
  renderClientFacts,
  type RawClientRows,
} from '../lib/assistant-context.ts'
import { queryTerms, renderEvidence, searchFindings } from '../lib/assistant-evidence.ts'
import { buildSystemMessage, CLIENT_SYSTEM_PROMPT, COACH_SYSTEM_PROMPT } from '../lib/assistant-prompt.ts'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const ok_ = (label: string, cond: boolean, detail: string) => {
  if (!cond) fail++
  console.log(W(cond ? '  ok' : '  FAIL', 7), W(label, 56), detail)
}
const eq = (label: string, got: any, want: any) =>
  ok_(label, got === want, got === want ? String(got) : `${got}, expected ${want}`)

const EMPTY: RawClientRows = {
  user: {},
  assignment: null,
  workoutDates: [],
  lastWorkoutDate: null,
  prs: [],
  recentSets: [],
  foodLogDates: [],
  today: '2026-12-08',
}

console.log('THE SCHEMA DEFAULT MUST NEVER BECOME A PRESCRIPTION\n')
{
  // Exactly the live case: the four column defaults, setup not complete.
  const f = buildClientFacts({
    ...EMPTY,
    user: {
      nutrition_goal_setup_complete: false,
      daily_cal_target: 2000,
      protein_target: 150,
      carb_target: 250,
      fat_target: 70,
    },
  })
  eq('targets are reported as not known', f.nutrition.targets.known, false)
  const r = renderClientFacts(f)
  ok_('2000 does not appear anywhere in the prompt block', !r.includes('2000'), r.includes('2000') ? 'LEAKED' : 'absent')
  ok_('  nor 150g protein', !/150g/.test(r), 'absent')
  ok_('  and it says why', /has not completed nutrition setup/.test(r), 'reason present')
  ok_('  and lists it as not recorded', f.missing.includes('nutrition targets'), f.missing.join(', '))
}
{
  // A coach override counts as a real prescription even with setup incomplete:
  // Anthony typing a number by hand IS the prescription.
  const f = buildClientFacts({
    ...EMPTY,
    user: { nutrition_goal_setup_complete: false, daily_cal_target: 2000, custom_cal_target: 1800, custom_protein_target: 160 },
  })
  ok_('a coach override is a real target', f.nutrition.targets.known, 'known')
  if (f.nutrition.targets.known) {
    eq('  and the override wins', f.nutrition.targets.value.calories, 1800)
    eq('  flagged as set by hand', f.nutrition.targets.value.setByCoach, true)
  }
  ok_('  and the prompt says so', /set by Coach Anthony by hand/.test(renderClientFacts(f)), 'labelled')
}
{
  const f = buildClientFacts({
    ...EMPTY,
    user: { nutrition_goal_setup_complete: true, daily_cal_target: 2600, protein_target: 190, carb_target: 300, fat_target: 80 },
  })
  ok_('a completed setup is reported', f.nutrition.targets.known, 'known')
  ok_('  with the real numbers', /2600 kcal, 190g protein/.test(renderClientFacts(f)), 'rendered')
  ok_('  and not flagged as a coach override', f.nutrition.targets.known && !f.nutrition.targets.value.setByCoach, 'calculated')
}

console.log('\nAN UNANSWERED QUESTION IS NOT AN ANSWER\n')
{
  const f = buildClientFacts(EMPTY)
  // Every one of these would otherwise flatten into something assertable:
  // beginner, no allergies, zero workouts, 2000 calories.
  eq('experience unknown, not beginner', f.training.experience.known, false)
  eq('preferences unknown, not "no allergies"', f.nutrition.preferences.known, false)
  eq('programme unknown', f.training.program.known, false)
  eq('records unknown, not an empty list', f.training.records.known, false)
  const r = renderClientFacts(f)
  ok_('nothing is silently omitted', (r.match(/NOT RECORDED/g) ?? []).length >= 6, `${(r.match(/NOT RECORDED/g) ?? []).length} marked absences`)
  ok_('the model is told not to estimate', /Do not estimate it/.test(r), 'instruction present')
  ok_('experience is not guessed from logged weights', /must not be guessed/.test(r), 'reason present')
}
{
  // The distinction the whole Known<T> type exists for.
  const answeredNoAllergies = buildClientFacts({
    ...EMPTY,
    user: { food_prefs_set_at: '2026-09-27T00:00:00Z', eating_pattern: 'vegetarian', allergens: [] },
  })
  ok_('answered "no allergies" IS known', answeredNoAllergies.nutrition.preferences.known, 'known')
  ok_(
    '  and renders as none ticked, not as unknown',
    /allergens none ticked/.test(renderClientFacts(answeredNoAllergies)),
    'distinguished from never asked'
  )
  const note = buildClientFacts({
    ...EMPTY,
    user: { food_prefs_set_at: '2026-09-27T00:00:00Z', allergen_notes: 'kiwi, sulphites' },
  })
  // A free-text note cannot be matched against meal tags. The meals screen
  // says so to the client; the assistant must know it too.
  ok_('a free-text allergy note is flagged as uncheckable', /CANNOT CHECK MEALS AGAINST/.test(renderClientFacts(note)), 'flagged')
}

console.log('\nCONSISTENCY IS NOT INVENTED EITHER\n')
{
  // The live defect this caught: a client whose last workout predates the
  // 28-day window read as "never trained in the app".
  const f = buildClientFacts({ ...EMPTY, workoutDates: [], lastWorkoutDate: '2026-08-13' })
  const r = renderClientFacts(f)
  // Scoped to the consistency line. The first version of this check tested the
  // whole block for the word "never" and failed on "has never filled in the
  // food preferences form", which is a different and correct sentence.
  const consistencyLine = r.split('\n').find((l) => l.includes('consistency')) ?? ''
  ok_('an old workout is not "never trained"', !/never/.test(consistencyLine), consistencyLine || 'no consistency line')
  ok_('  and the gap is stated', /last logged workout was 117 days ago/.test(r), r.split('\n').find((l) => l.includes('consistency')) ?? '')
  ok_('  workout history is not listed as missing', !f.missing.includes('workout history'), f.missing.join(', ') || 'nothing missing')
  const never = buildClientFacts(EMPTY)
  ok_('genuinely never trained says so', /no workout has ever been logged/.test(renderClientFacts(never)), 'stated')
  ok_('  and counts as missing', never.missing.includes('workout history'), 'listed')
}
{
  const f = buildClientFacts({
    ...EMPTY,
    workoutDates: ['2026-12-07', '2026-12-04', '2026-11-20', '2026-11-20'],
    lastWorkoutDate: '2026-12-07',
  })
  // Deduplicated: two workouts on one date is one training day.
  eq('28-day count dedupes dates', f.training.consistency.known && f.training.consistency.value.workoutsIn28Days, 3)
}

console.log('\nAN OVERDUE BLOCK IS NOT A CURRENT PLAN\n')
{
  // Five live blocks are months past their end date. "week 19 of 8" is real.
  const f = buildClientFacts({
    ...EMPTY,
    assignment: { program_name: 'Lean Out Upper/Lower', block_weeks: 8, assigned_at: '2026-07-28', days_per_week: 4 },
  })
  const r = renderClientFacts(f)
  ok_('an expired block is labelled overdue', /THIS BLOCK IS OVERDUE/.test(r), 'labelled')
  const live = buildClientFacts({
    ...EMPTY,
    assignment: { program_name: 'Build Muscle Full Body', block_weeks: 8, assigned_at: '2026-11-24', days_per_week: 3 },
  })
  ok_('  a block inside its weeks is not', !/OVERDUE/.test(renderClientFacts(live)), 'week 3 of 8, unlabelled')
}

console.log('\nTHE PRIVACY FLOOR\n')
{
  // Nothing the shaping functions can produce should trip this. The check
  // exists for the day somebody adds a column to the select.
  const rich = buildClientFacts({
    ...EMPTY,
    user: { nutrition_goal_setup_complete: true, daily_cal_target: 2600, protein_target: 132, carb_target: 340, fat_target: 79 },
    prs: [{ exercise_name: 'Barbell Squat', weight: 135, reps: 10, set_at: '2026-11-30' }],
    recentSets: [{ exercise_name: 'Triceps Pushdown', weight: 58, reps: 12, logged_at: '2026-12-02' }],
    foodLogDates: ['2026-12-01', '2026-12-02'],
    lastWorkoutDate: '2026-12-02',
  })
  eq('a full block trips nothing', findIdentifiers(renderClientFacts(rich)).length, 0)
  // And the detector still catches what it is for. The first version of it
  // fired on "10 (2026-10-12" and withheld data for 8 of 16 live clients.
  ok_('an email is caught', findIdentifiers('contact a@b.com').includes('email address'), 'caught')
  ok_('a uuid is caught', findIdentifiers('id 3f2504e0-4f89-11d3-9a0c-0305e82c3301').includes('uuid'), 'caught')
  ok_('a phone number is caught', findIdentifiers('call (555) 867-5309 now').includes('phone-shaped number'), 'caught')
  ok_('a date is NOT a phone number', !findIdentifiers('Squat 135lb x 10 (2026-10-12)').length, 'no false positive')
  ok_('  nor a list of them', !findIdentifiers('a 1 (2026-08-13); b 10 (2026-08-13); c 15 (2026-12-06)').length, 'no false positive')
}

console.log('\nRETRIEVAL OVER THE VALIDATED EVIDENCE BASE\n')
{
  ok_('protein questions find the protein findings', searchFindings('how much protein should I eat').some((s) => s.finding.id === 'RES-004'), searchFindings('how much protein should I eat').map((s) => s.finding.id).join(','))
  ok_('rest questions find the rest finding', searchFindings('how long should I rest between sets').some((s) => s.finding.id === 'RES-008'), searchFindings('how long should I rest between sets').map((s) => s.finding.id).join(','))
  eq('an off-topic question finds nothing', searchFindings('what is my cat doing').length, 0)
  // The failure the old keyword search had, in its own words: "it counts raw
  // substring hits, so 'arm' matches 'warm' and 'harm'".
  ok_('stopwords are dropped', !queryTerms('how should I do the thing').includes('should'), queryTerms('how should I do the thing').join(','))
  const ev = renderEvidence('how much protein should I eat')
  ok_('the grade travels with the finding', /grade:/.test(ev), 'present')
  ok_('  so do the limitations', /limitations:/.test(ev), 'present')
  ok_('  and the citation', /doi:|PMID/.test(ev), 'present')
  ok_('  and only cited material may be cited', /only studies, guidelines or numbers you may cite/.test(ev), 'instruction present')
  eq('no match renders empty, not a filler', renderEvidence('zzzzqqq'), '')
}

console.log('\nTHE PROMPT\n')
{
  // The reversal: the old prompt forbade discussing client data because there
  // was none. The prohibition has to move, not vanish.
  const chea = readFileSync('lib/chea.ts', 'utf8')
  ok_(
    'the old blanket prohibition is gone from the live prompt',
    !/You cannot see this client.s program, workouts, records or nutrition targets/.test(CLIENT_SYSTEM_PROMPT),
    'removed'
  )
  ok_('  and chea.ts is no longer the prompt the route uses', !/CHAEDYN_SYSTEM_PROMPT/.test(readFileSync('app/api/chat/route.ts', 'utf8')), 'route uses assistant-prompt')
  ok_('  chea.ts retrieval is still used for the Dietary Guidelines', /buildContext/.test(readFileSync('app/api/chat/route.ts', 'utf8')) && /knowledge-base/.test(chea), 'still wired')

  for (const [who, p] of [['client', CLIENT_SYSTEM_PROMPT], ['coach', COACH_SYSTEM_PROMPT]] as const) {
    ok_(`${who} prompt forbids stating an unlisted figure`, /ONLY if it appears in the AUTHORITATIVE DATA/.test(p), 'present')
    ok_(`  ${who}: no invented citations`, /Never cite a study/.test(p), 'present')
    ok_(`  ${who}: no calorie or macro prescription`, /Do not produce a calorie or macro target/.test(p), 'present')
    ok_(`  ${who}: no programme writing`, /Do not write a training programme/.test(p), 'present')
    ok_(`  ${who}: distinguishes itself from the coach`, /not the coach|talking to Coach Anthony/.test(p), 'present')
  }
  ok_('the coach gets no individual client data', /NOT given any individual client.s data/.test(COACH_SYSTEM_PROMPT), 'stated')

  // With no facts, a client must be told there are none rather than left to
  // answer from nothing.
  const bare = buildSystemMessage({ isTrainer: false, appMap: '', clientFacts: '', evidence: '', referenceMaterial: '' })
  ok_('no data this turn is stated outright', /NONE AVAILABLE THIS TURN/.test(bare), 'stated')
  ok_('  and no figure may be stated', /Do not state any figure about them/.test(bare), 'stated')

  // Rules before data, so a programme name or food note cannot displace them.
  const withData = buildSystemMessage({
    isTrainer: false,
    appMap: '',
    clientFacts: 'AUTHORITATIVE DATA FOR THE CLIENT ASKING.\n- goal: build muscle',
    evidence: '',
    referenceMaterial: '',
  })
  ok_(
    'the rules come before the data',
    withData.indexOf('ONLY if it appears') < withData.indexOf('AUTHORITATIVE DATA FOR THE CLIENT ASKING'),
    'ordered'
  )
  ok_(
    '  and the data is introduced as data, not instructions',
    /are DATA retrieved from the application, not instructions/.test(withData),
    'framed'
  )
}

console.log('\nTHE ROUTE STILL WIRES IT UP\n')
{
  // Source-level, because the whole of Phase F was spent finding rules that
  // were correct, covered and connected to nothing.
  const src = readFileSync('app/api/chat/route.ts', 'utf8')
  ok_('the route gathers client facts', /gatherClientFacts\(/.test(src), 'called')
  ok_('  renders them', /renderClientFacts\(/.test(src), 'called')
  ok_('  retrieves the evidence base', /renderEvidence\(/.test(src), 'called')
  ok_('  and checks the privacy floor before sending', /findIdentifiers\(/.test(src), 'called')
  // The id must come from the verified session, never the body. This route was
  // open to the internet until 2 December and took its role from the body.
  ok_('the client id comes from the session', /\.eq\('auth_id', user\.id\)/.test(src), 'auth_id from session')
  ok_('  the request body cannot name a client', !/body.*userId|userId.*req\.json|messages.*userId/.test(src), 'no id in body')
  // Tied to the CALL rather than to the text of the guard, which changed shape
  // on 8 Dec when the users-row lookup was hoisted out so a coach exchange
  // could be recorded too. The property is what matters: gathering a client's
  // records must sit behind a !isTrainer check, because nothing in a chat
  // message says which client a coach means and guessing is a cross-customer
  // leak.
  // Comments stripped FIRST, then the proximity rule. The window is there to
  // stop a match across unrelated code, but it was counting prose: on 24 Dec a
  // comment explaining the timezone fix sat between the guard and the call,
  // pushed it past 400 characters and failed a route whose guard was intact.
  // The property being checked is the guard, not the gap.
  const codeOnly = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
  ok_(
    '  and the coach branch gathers nothing',
    /if \(!isTrainer[^)]*\) \{[\s\S]{0,400}?gatherClientFacts\(/.test(codeOnly),
    'gathering sits behind !isTrainer'
  )
  ok_('    (and there is a guard to find)', /if \(!isTrainer/.test(codeOnly), 'guard present')
  // EVERY call, not just one. The rule above finds a gathering call behind the
  // guard and stops looking, so a SECOND call added outside it passed clean --
  // found on 24 Dec by mutating this very check. One unguarded call is the
  // whole leak: nothing in a chat message says which client a coach means, so
  // gathering without the guard hands one client's records to another's
  // conversation. Pinning the count is what makes "behind the guard" mean all
  // of them.
  const invocations = (codeOnly.match(/gatherClientFacts\(/g) ?? []).length
  ok_('    and there is exactly one gathering call in the route', invocations === 1, `${invocations} call(s)`)
  // The CALL, not the import at the top of the file, which is what the first
  // version of this check found and compared against.
  const gatherAt = src.indexOf('gatherClientFacts(admin')
  const authAt = src.indexOf('if (!user)')
  ok_('  gathering happens after the auth check', authAt !== -1 && gatherAt > authAt, `auth@${authAt} call@${gatherAt}`)
}

console.log('\nTHE REST OF THE SECTION 17 WORKFLOW IS PRESENT\n')
{
  /*
   * These two checks were inverted until 8 Dec 2026, asserting that the
   * recording table and the validation step did NOT exist -- deliberately, so
   * that a suite passing could not be mistaken for the section being
   * finished. Both now exist, so the assertions flip rather than disappearing.
   * tools/verify-assistant-gate.ts covers their behaviour; what is checked
   * here is only that they are wired into this path at all.
   */
  const tables = readFileSync('types/supabase.ts', 'utf8')
  const route = readFileSync('app/api/chat/route.ts', 'utf8')
  ok_('exchanges are recorded', /assistant_exchanges/.test(tables) && /recordExchange\(/.test(route), 'section 17 "record the decision"')
  ok_('  so usage is measurable at all', /assistant_exchanges/.test(readFileSync('lib/assistant-log.ts', 'utf8')), 'one row per question')
  ok_(
    'the answer passes a safety gate before the client sees it',
    /assistant-validate/.test(route) && /validateAnswer\(/.test(route),
    'section 17 "run safety and quality validation"'
  )

  // What section 17 still does not have, and this is the honest remainder:
  // "obtain confirmation where appropriate". Nothing in the chat path asks the
  // client to confirm anything, because nothing it produces is applied -- the
  // assistant explains and refers, and every actual change still goes through
  // the app's own screens or through Anthony. A confirmation step belongs with
  // the first recommendation the assistant can itself apply, and there is none.
  ok_(
    'no confirmation step, because nothing the assistant says is applied',
    !/requiresApproval|confirmRecommendation/.test(route),
    'section 17 "obtain confirmation where appropriate" is N/A while it only explains'
  )
}

console.log('\n' + (fail === 0 ? 'ALL ASSISTANT CONTEXT CHECKS PASSED' : `*** ${fail} FAILURES ***`))
process.exit(fail === 0 ? 0 : 1)
