/**
 * Holds lib/research.ts to the code it describes.
 *
 * THE FAILURE THIS PREVENTS. lib/research.ts carries an ALIGNMENT table saying
 * things like "the fat-loss protein target is 2.09 g/kg and the evidence asks
 * for 2.3-3.1". That is useful exactly as long as it is true. The moment
 * somebody edits PROTEIN_PER_LB, or nudges a floor in program-health.ts, the
 * knowledge base becomes a confident description of code that no longer
 * exists -- and it would not break a single test, because nothing connected
 * the prose to the constants.
 *
 * So every number ALIGNMENT quotes is re-derived from live code here. Not read
 * from a duplicate copy: derived through the real functions wherever possible,
 * so the check tracks behaviour rather than a literal.
 *
 * THESE ARE TRIPWIRES, NOT TARGETS. A failure here does not mean the code is
 * wrong. It means an evidence-sensitive rule moved and somebody now has to
 * decide whether lib/research.ts should change with it. For the fat-loss
 * protein target in particular, a failure means: go and read CONF-001 before
 * you keep going, because that number sits on an unresolved disagreement
 * between two position stands.
 *
 * Nothing here asserts the evidence is right. It asserts we have not lost
 * track of where we stand against it.
 */
import { deriveMacros, calculateNutritionTargets, type NutritionGoalSetup } from '../lib/nutrition-goals.ts'
import { SHIPPED_FLOOR } from '../lib/program-health.ts'
import { SPLIT_OPTIONS, splitsFor } from '../lib/splits.ts'
import { nextTarget, type TargetContext } from '../lib/progression.ts'
import { targetRirFor } from '../lib/rep-ranges.ts'
import { defaultRestSeconds } from '../lib/builder-rules.ts'
import { HYPERTROPHY_SETS_PER_WEEK } from '../lib/volume.ts'
import { decideAdjustment, type AdjustmentInputs } from '../lib/nutrition-adjustment.ts'
import { LAYOFF_DAYS, LONG_LAYOFF_DAYS } from '../lib/progression.ts'
import { ALIGNMENT, FINDINGS, CONFLICTS, KNOWN_GAPS, findingById } from '../lib/research.ts'
import { MUSCLE_GROUPS } from '../lib/builder-rules.ts'
import { readFileSync } from 'node:fs'
import { trainingGoalFromNutrition } from '../lib/goals.ts'

const W = (s: any, n: number) => String(s).padEnd(n)
let fail = 0
const eq = (label: string, got: any, want: any, hint = '') => {
  const ok = got === want
  if (!ok) fail++
  console.log(W(ok ? '  ok' : '  FAIL', 7), W(label, 54), W(got, 10), ok ? '' : `expected ${want}. ${hint}`)
}
const ok_ = (label: string, cond: boolean, detail: string) => {
  if (!cond) fail++
  console.log(W(cond ? '  ok' : '  FAIL', 7), W(label, 54), detail)
}
const LB_PER_KG = 2.20462

/* ── Every alignment claim points at a finding that exists ─────────────── */
console.log('THE TABLE IS WIRED UP\n')
for (const a of ALIGNMENT) {
  const missing = a.findings.filter((id) => findingById(id) === null)
  ok_(`"${a.rule.replace('lib/', '')}"`, missing.length === 0, missing.length ? `dangling: ${missing}` : a.alignment)
}
eq('every finding is cited by at least one rule',
  FINDINGS.filter((f) => !ALIGNMENT.some((a) => a.findings.includes(f.id))).length, 0,
  'an uncited finding is research nobody applied')

/* ── Protein: the numbers CONF-001 turns on ────────────────────────────── */
console.log('\nPROTEIN TARGETS  (derived through deriveMacros, not read off a constant)\n')
// A weight where neither the 1.25x reference cap nor the 50%-of-calories
// protein cap binds, so what comes back is the per-pound rate itself.
const perLb = (goal: NutritionGoalSetup['goal']) => {
  const w = 180
  const m = deriveMacros(3000, w, w, goal)
  return m.proteinGrams / w
}
const gPerKg = (goal: NutritionGoalSetup['goal']) => perLb(goal) * LB_PER_KG

for (const [goal, lb] of [
  ['lose_fat', 0.95],
  ['body_recomposition', 1.0],
  ['build_muscle', 0.85],
  ['maintain', 0.75],
] as const) {
  const got = Math.round(perLb(goal) * 1000) / 1000
  eq(`${goal} is still ${lb} g/lb`, got, lb, 'if this moved, update lib/research.ts ALIGNMENT')
}

// RES-004: 1.4-2.0 g/kg builds and maintains. These two should sit inside it.
for (const goal of ['build_muscle', 'maintain'] as const) {
  const k = gPerKg(goal)
  ok_(`${goal} inside RES-004's 1.4-2.0 g/kg`, k >= 1.4 && k <= 2.0, `${k.toFixed(2)} g/kg`)
}

// RES-004 asks 2.3-3.1 g/kg bodyweight in a deficit. We are short, knowingly.
const cutKg = gPerKg('lose_fat')
eq('lose_fat g/kg, to 2dp', Math.round(cutKg * 100) / 100, 2.09)
ok_('and it is below RES-004 bodyweight reading', cutKg < 2.3,
  `${cutKg.toFixed(2)} vs 2.3 floor -- known, see CONF-001`)
// ...but adequate against RES-005's fat-free-mass reading at 25% body fat.
const ffmEquivalent = 2.3 * 0.75
ok_('yet above RES-005 FFM reading at 25% body fat', cutKg > ffmEquivalent,
  `${cutKg.toFixed(2)} vs ${ffmEquivalent.toFixed(2)} g/kg bodyweight equivalent`)
ok_('so CONF-001 is still recorded as unresolved',
  CONFLICTS.some((c) => c.id === 'CONF-001' && c.between.includes('RES-004') && c.between.includes('RES-005')),
  'the two stands genuinely disagree; do not pick a side silently')

// The cap, which is below both readings and is the clearer problem.
const heavyCut = deriveMacros(2400, 300, 180, 'lose_fat')
const heavyPerLb = heavyCut.proteinGrams / 300
ok_('the 1.25x cap puts a heavy cutter below both readings',
  heavyPerLb * LB_PER_KG < 1.73,
  `${heavyCut.proteinGrams}g at 300lb = ${(heavyPerLb * LB_PER_KG).toFixed(2)} g/kg`)

/* ── Volume floors ─────────────────────────────────────────────────────── */
console.log('\nVOLUME FLOORS vs RES-001  (>=' + HYPERTROPHY_SETS_PER_WEEK + ' sets/week)\n')
const below = Object.keys(SHIPPED_FLOOR).filter((g) => SHIPPED_FLOOR[g] < HYPERTROPHY_SETS_PER_WEEK)
for (const g of Object.keys(SHIPPED_FLOOR)) {
  const v = SHIPPED_FLOOR[g]
  console.log(
    W(v >= HYPERTROPHY_SETS_PER_WEEK ? '  meets' : '  under', 7),
    W(g, 54),
    W(v + ' sets', 10),
    v >= HYPERTROPHY_SETS_PER_WEEK ? '' : `${HYPERTROPHY_SETS_PER_WEEK - v} short of RES-001`
  )
}
eq('five of six floors are below the evidence', below.length, 5,
  'if this changed, somebody moved a floor -- update ALIGNMENT and re-read the no-warnings contract')
eq('legs is the only group that meets it', Object.keys(SHIPPED_FLOOR).filter((g) => SHIPPED_FLOOR[g] >= HYPERTROPHY_SETS_PER_WEEK).join(','), 'legs')
ok_('and research.ts still says so',
  ALIGNMENT.find((a) => a.rule.includes('SHIPPED_FLOOR'))?.alignment === 'below_evidence',
  `recorded as ${ALIGNMENT.find((a) => a.rule.includes('SHIPPED_FLOOR'))?.alignment}`)
ok_('every floor group is a real muscle group',
  Object.keys(SHIPPED_FLOOR).every((g) => MUSCLE_GROUPS.some((m) => m.key === g)),
  Object.keys(SHIPPED_FLOOR).join(','))

/* ── The bodybuilding split's frequency ────────────────────────────────── */
console.log('\n5day_bro FREQUENCY vs RES-002\n')
const bro = SPLIT_OPTIONS[5].find((o) => o.key === '5day_bro')
ok_('5day_bro is still offered at 5 days', bro != null, bro?.label ?? 'gone')
ok_('and still described as once a week per muscle',
  /once a week/i.test(bro?.sub ?? ''),
  bro?.sub ?? '-')
ok_('RES-002 best-ranked hypertrophy was twice weekly',
  /twice.weekly/i.test(findingById('RES-002')?.outcome ?? ''),
  'so once-weekly is not the best-ranked arrangement')
ok_('recorded as below_evidence, not withdrawn',
  ALIGNMENT.find((a) => a.rule.includes('5day_bro'))?.alignment === 'below_evidence',
  'the same paper found all prescriptions comparably effective, so it still works')
// It must remain a legitimate choice: RES-002 does not justify removing it.
ok_('and it is still selectable by a non-beginner',
  splitsFor(5, 'muscle', false).some((o) => o.key === '5day_bro'),
  'still on offer')

/* ── The RIR signal ────────────────────────────────────────────────────── */
console.log('\nRIR AS A STALL SIGNAL vs RES-001\n')
const S = (topWeight: number, topReps: number, rir: number | null = null) => ({
  date: '2026-01-01', topWeight, topReps, lowestReps: topReps, sets: 3, rir,
})
const ctx: TargetContext = { goal: 'muscle', level: 'intermediate', daysSinceLast: 2 }
const flatHard = nextTarget('Barbell Bench Press', '8-12', ctx, [S(100, 9, 0), S(100, 9), S(100, 9), S(100, 9)])
const flatEasy = nextTarget('Barbell Bench Press', '8-12', ctx, [S(100, 9, 3), S(100, 9), S(100, 9), S(100, 9)])
eq('4 flat sessions at RIR 0 calls a stall', flatHard?.verdict, 'change_exercise')
eq('4 flat sessions at RIR 3 does not', flatEasy?.verdict, 'push_reps')
ok_('so proximity to failure still shortens the stall threshold',
  flatHard?.verdict !== flatEasy?.verdict,
  'this is the behaviour RES-001 does not support as an effort proxy')
ok_('RES-001 does say failure training is not consistently impactful',
  /momentary muscle fatigue/i.test(findingById('RES-001')?.outcome ?? ''),
  'which is about adaptation, not about detecting a stuck lift')
ok_('recorded as unsupported rather than contradicted',
  ALIGNMENT.find((a) => a.rule.includes('stall detection'))?.alignment === 'unsupported',
  'the code uses it to spot a stuck lift, which the paper does not speak to')

/* ── RIR targets by goal, which RES-007 says should differ ─────────────── */
console.log('\nRIR TARGETS vs RES-007\n')
eq('strength target', targetRirFor('strength'), 2)
eq('muscle target, moved to 1 on RES-007', targetRirFor('muscle'), 1)
eq('lean_out target', targetRirFor('lean_out'), 3)
eq('unknown goal falls back to 2', targetRirFor(null), 2)
ok_('muscle now trains nearer failure than strength',
  targetRirFor('muscle') < targetRirFor('strength'),
  `muscle ${targetRirFor('muscle')} vs strength ${targetRirFor('strength')} -- RES-007 found RIR negligible for strength and tracking hypertrophy`)
ok_('  and 1 is inside the band the app already publishes',
  targetRirFor('muscle') >= 1,
  'lib/progression.ts tells muscle clients 1-3 reps in reserve')
ok_('  so this is now recorded as supported',
  ALIGNMENT.find((a) => a.rule.includes('targetRirFor'))?.alignment === 'supported',
  'the two goals differ, in the direction the evidence points')
ok_('  and lean_out sits furthest from failure',
  targetRirFor('lean_out') > targetRirFor('muscle'),
  'RES-007 cannot speak to energy-restricted training, so this is coaching judgment, not a gap')

/* ── Rest defaults, which RES-008 supports ─────────────────────────────── */
console.log('\nREST DEFAULTS vs RES-008  (short <=60s vs long >60s)\n')
const restOf = (over: Partial<LibraryExercise>) =>
  defaultRestSeconds({ category: 'strength', mechanic: 'compound', equipment: 'dumbbell', ...over } as LibraryExercise)
eq('isolation', restOf({ mechanic: 'isolation' }), 60)
eq('compound, dumbbell', restOf({}), 90)
eq('compound, barbell', restOf({ equipment: 'barbell' }), 150)
ok_('no STRENGTH default prescribes the short condition',
  [restOf({ mechanic: 'isolation' }), restOf({}), restOf({ equipment: 'barbell' })].every((r) => r >= 60),
  'all at or above the 60s boundary, and RES-008 leans toward longer for trained lifters')
/* Deliberately narrowed from "no lifting default". The holds default is 45s,
   and the sentence this check used to carry was quoted in ALIGNMENT as proof
   that nothing in the app prescribes short rest — which the seeded library
   flatly contradicts. See the live measurement at the bottom of this file. */
// A hold is `force === 'static'`, the library's own field, not a category.
eq('and the holds default is NOT above it', restOf({ force: 'static' }), 45,
  'which is why the old wording of this check was too broad')
ok_('  recorded as supported',
  ALIGNMENT.find((a) => a.rule.includes('defaultRestSeconds'))?.alignment === 'supported',
  'support for not shortening rest, not a mandate to lengthen it')
{
  /* The note still QUOTES the sentence it retracts, which is deliberate — a
     correction that hides what it corrected is not much of a record. So this
     asserts the retraction is present and dated, rather than that the words
     are absent. */
  const note = ALIGNMENT.find((a) => a.rule.includes('defaultRestSeconds'))?.note ?? ''
  ok_('  and the entry now retracts what it used to claim',
    /CORRECTED 6 Dec 2026/.test(note) && /which was false/.test(note) && /holds sit at 45s/.test(note),
    'dated, names the claim as false, and gives the default that disproves it')
}

/* ── Hybrid tracks, which RES-009 supports ─────────────────────────────── */
console.log('\nHYBRID TRACKS vs RES-009\n')
const hybrids = Object.keys(SPLIT_OPTIONS).flatMap((d) => SPLIT_OPTIONS[Number(d)]).filter((o) => o.key.startsWith('hybrid_'))
eq('hybrid tracks on offer', hybrids.length, 5)
ok_('recorded as supported, not as an interference risk',
  ALIGNMENT.find((a) => a.rule.includes('hybrid'))?.alignment === 'supported',
  'RES-009 found strength, power and hypertrophy comparable to resistance training alone')
const athletic = hybrids.find((o) => o.key === 'hybrid_athletic')
ok_('hybrid_athletic still puts conditioning before strength',
  /before the strength work/i.test(athletic?.sub ?? ''),
  'the one ordering that runs against RES-009’s sequence trend -- defensible for speed work, worth knowing')

/* ── Diet break, which RES-012 supports for a specific reason ──────────── */
console.log('\nDIET BREAK vs RES-012\n')
const ADJ: AdjustmentInputs = {
  currentAvgWeight: 200, priorAvgWeight: 202, daysBetween: 14, weighInsInWindow: 5, priorWeighInsInWindow: 5,
  currentCalories: 2300, maintenanceCalories: 2900, bmr: 1850,
  sex: 'male', goal: 'lose_fat', currentWeight: 200, goalWeight: 175,
  targetRatePctPerWeek: -0.65,
  adherence: 5, hunger: 2, energy: 4, sleep: 4, trainingPerformance: 4, waistChangeIn: null,
  daysSinceLastChange: 30, priorSlowPeriods: 0, priorStrainPeriods: 0, weeksInDeficit: 4,
  medicationFlag: false, coached: true,
}
eq('12 weeks in a deficit earns a break', decideAdjustment({ ...ADJ, weeksInDeficit: 12 }).verdict, 'diet_break')
eq('11 weeks does not', decideAdjustment({ ...ADJ, weeksInDeficit: 11 }).verdict !== 'diet_break', true)
const brk = decideAdjustment({ ...ADJ, weeksInDeficit: 12 })
ok_('the break raises calories', (brk.newCalories ?? 0) > ADJ.currentCalories, `${ADJ.currentCalories} -> ${brk.newCalories}`)
ok_('and never above maintenance', (brk.newCalories ?? 0) <= ADJ.maintenanceCalories, `${brk.newCalories} vs ${ADJ.maintenanceCalories}`)
ok_('recorded as supported', ALIGNMENT.find((a) => a.rule.includes('diet_break'))?.alignment === 'supported',
  'RES-012 and RES-005 both found no body-composition advantage; the benefit is to resting metabolic rate')
// The claim made to the client is the thing RES-012 constrains, so it is
// asserted rather than left to drift. RES-012 found body composition
// EQUIVALENT; the difference was resting metabolic rate. The copy now says
// that and no longer implies faster progress.
ok_('the client reason names the metabolic mechanism',
  /metabolism from settling down/i.test(brk.reason),
  'what RES-012 actually found')
ok_('  and no longer promises a better next block',
  !/makes the next block work better/i.test(brk.reason),
  'the old wording read as a promise of more fat loss, which the evidence does not support')

/* ── Layoff deloads, which sit above the detraining evidence ───────────── */
console.log('\nLAYOFF DELOADS vs RES-013\n')
eq('short layoff threshold, days', LAYOFF_DAYS, 14)
eq('long layoff threshold, days', LONG_LAYOFF_DAYS, 28)
const back = (days: number) => nextTarget('Barbell Bench Press', '8-12', { ...ctx, daysSinceLast: days }, [S(200, 10)])
eq('14 days back cuts 10%', back(14)?.suggestedWeight, 180)
eq('28 days back cuts 15%', back(28)?.suggestedWeight, 170)
eq('5 days back cuts nothing', back(5)?.verdict, 'push_reps')
ok_('our trigger is far earlier than RES-013 measured loss',
  LAYOFF_DAYS < 12 * 7,
  `${LAYOFF_DAYS} days vs no significant muscle loss before 12-24 weeks`)
ok_('recorded as above_evidence, not as a mistake',
  ALIGNMENT.find((a) => a.rule.includes('LAYOFF_DAYS'))?.alignment === 'above_evidence',
  'the paper measures muscle size in older adults; a comeback deload guards technique and tissue')

/* ── Low carbohydrate flag, which RES-014 does not support ─────────────── */
console.log('\nLOW CARB FLAG vs RES-014\n')
// Derive the threshold from behaviour: sweep calories and find where the flag
// flips, rather than importing a constant.
let flipAt: number | null = null
for (let cals = 1200; cals <= 3600; cals += 25) {
  const m = deriveMacros(cals, 180, 175, 'lose_fat')
  if (!m.lowCarb) { flipAt = m.carbGrams; break }
}
ok_('the flag flips at 100 g of carbohydrate', flipAt !== null && flipAt >= 100 && flipAt < 125,
  `first non-flagged week carries ${flipAt} g`)
ok_('RES-014 gives a SETS threshold, not a gram one',
  /10 sets per muscle group/i.test(findingById('RES-014')?.outcome ?? ''),
  'the review found carbohydrate irrelevant up to ~10 sets per muscle group in a fed state')
ok_('recorded as below_evidence, not unsupported',
  ALIGNMENT.find((a) => a.rule.includes('LOW_CARB_GRAMS'))?.alignment === 'below_evidence',
  'RES-016 gives 2-5 g/kg bodyweight, so 100 g is below the band rather than unsourced -- the flag fires late, not spuriously')
ok_('  and 100 g really is below the band for a typical client',
  100 < 2 * 80,
  '2 g/kg for an 80 kg client is 160 g; the flag triggers at 100')
ok_('and the better trigger is already computable',
  HYPERTROPHY_SETS_PER_WEEK === 10,
  'RES-014 and RES-001 land on the same 10 sets per muscle group, independently')

/* ── Fat targets, against RES-015's 15-30% of calories ─────────────────── */
console.log('\nFAT TARGETS vs RES-015  (15-30% of calories)\n')
const fatPct = (cals: number, cw: number, gw: number) => {
  const m = deriveMacros(cals, cw, gw, 'lose_fat')
  return { grams: m.fatGrams, pct: (m.fatGrams * 9 * 100) / cals }
}
for (const [label, cals, cw, gw] of [
  ['comfortable, 180lb', 2700, 180, 170],
  ['moderate, 165lb', 2200, 165, 155],
  ['lean small female', 1600, 130, 120],
  ['high intake', 3600, 200, 220],
] as const) {
  const f = fatPct(cals, cw, gw)
  ok_(`${label} sits inside 15-30%`, f.pct >= 15 && f.pct <= 30, `${f.grams}g = ${f.pct.toFixed(1)}%`)
}
ok_('recorded as supported', ALIGNMENT.find((a) => a.rule.includes('deriveMacros fat'))?.alignment === 'supported',
  'the 27.5% lands in RES-015’s band in every unclamped case')

// The floor is the half that has no source, and it exceeds the band on
// purpose. Asserted so the behaviour is documented rather than discovered.
const clamped = fatPct(1500, 200, 180)
ok_('the 0.3 g/lb floor exceeds 30% when it binds', clamped.pct > 30,
  `${clamped.grams}g = ${clamped.pct.toFixed(1)}% at 1500 cal for a 200lb client -- essential intake outranking a percentage band`)
ok_('and the floor is still recorded as a gap',
  KNOWN_GAPS.some((g) => /essential-fat floor/i.test(g.topic)),
  'the percentage is sourced; the 0.3 g/lb is not')

/* ── Rate bands, now corroborated twice ────────────────────────────────── */
console.log('\nRATE BANDS vs RES-015 and RES-016  (0.5-1.0 %bw/week)\n')
const rateAt = (currentWeight: number, height: number): number => {
  const setup: NutritionGoalSetup = {
    currentWeight, goalWeight: currentWeight * 0.85, height, age: 35,
    sex: 'male', activityLevel: 'moderate', goal: 'lose_fat',
  }
  return Math.abs(calculateNutritionTargets(setup).expectedRatePctPerWeek)
}
ok_('our fastest band is inside the cited range', rateAt(260, 70) <= 1.0,
  `BMI 37 gets ${rateAt(260, 70)}%/wk, under the 1.0% ceiling`)
ok_('our slowest band is at or below the cited floor', rateAt(165, 70) <= 0.55,
  `BMI 24 gets ${rateAt(165, 70)}%/wk against a 0.5% floor -- erring slow for the leanest`)
ok_('both rate findings are cited by the rule',
  (ALIGNMENT.find((a) => a.rule.includes('targetRatePerWeek'))?.findings ?? []).includes('RES-015'),
  'RES-005 gave the principle; RES-015 and RES-016 give the numbers')

/* ── Gaps must not masquerade as coverage ──────────────────────────────── */
console.log('\nGAPS STAY GAPS\n')
eq('gaps recorded', KNOWN_GAPS.length, 3)
// NARROWED 3 Dec 2026. This pair used to assert that dietary fat was wholly
// unsourced and that no finding covered it. RES-015 now covers the
// percentage, so both fired -- the tripwire doing its job on a gap that
// became coverage. The gap is now the FLOOR alone, and the checks say so.
ok_('the remaining gap is the FLOOR, not fat generally',
  KNOWN_GAPS.some((g) => /essential-fat floor/i.test(g.topic)),
  'the 27.5% is sourced to RES-015; the 0.3 g/lb is still ours')
ok_('  and a finding does now cover the percentage',
  FINDINGS.some((f) => /dietary fat/i.test(f.topic)),
  'RES-015, 15-30% of calories from fat')
ok_('  so the rule is no longer gap-only',
  ALIGNMENT.some((a) => a.rule.includes('deriveMacros fat')),
  'it has an ALIGNMENT entry as well as a narrowed gap, which is the correct end state')

/* ── The supported three must stay supported ───────────────────────────── */
console.log('\nTHE RULES THE EVIDENCE BACKS\n')
// RES-005: harder deficits for higher body fat, slower for leaner clients.
const atWeight = (currentWeight: number, height: number): number => {
  const setup: NutritionGoalSetup = {
    currentWeight, goalWeight: currentWeight * 0.85, height, age: 35,
    sex: 'male', activityLevel: 'moderate', goal: 'lose_fat',
  }
  return Math.abs(calculateNutritionTargets(setup).expectedRatePctPerWeek)
}
const heavier = atWeight(260, 70) // BMI ~37
const leaner = atWeight(165, 70) // BMI ~24
ok_('a heavier client gets a faster prescribed rate', heavier > leaner,
  `BMI 37: ${heavier}%/wk vs BMI 24: ${leaner}%/wk`)
ok_('which is what RES-005 supports',
  ALIGNMENT.find((a) => a.rule.includes('targetRatePerWeek'))?.alignment === 'supported',
  'higher baseline body fat tolerates a more aggressive deficit')

// RES-006: no advanced method beats traditional. The engine stays plain.
const plain = nextTarget('Barbell Bench Press', '8-12', ctx, [S(100, 12), S(100, 12)])
ok_('progression still returns plain verdicts only',
  ['add_load', 'push_reps', 'repeat', 'cut_back', 'change_exercise', 'returning', 'first_time']
    .includes(plain?.verdict ?? ''),
  `${plain?.verdict} -- no drop sets, no cluster sets, as RES-006 supports`)

/* ── What the SEEDED LIBRARY prescribes, not what the defaults say ──────── *
 *
 * The check this exists to make impossible. ALIGNMENT claimed "nothing is
 * prescribing the short condition" on the strength of the three defaults
 * above, and never looked at the 1,502 prescriptions that actually ship. All
 * 406 in the lean_out programs are at or under 60 seconds.
 *
 * Measured live rather than copied here, because a copied number is the thing
 * that drifts — which is exactly how the sentence it replaces survived.
 */
console.log('\nREST AS THE 68 PROGRAMS ACTUALLY PRESCRIBE IT  vs RES-008\n')
{
  const url = (() => {
    try {
      const raw = readFileSync('.env.local', 'utf8')
      for (const line of raw.split(/\r?\n/)) {
        const m = /^\s*DATABASE_URL\s*=\s*(.*)$/.exec(line)
        if (!m) continue
        let v = m[1].trim()
        if (v.length > 1 && v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1)
        return v
      }
    } catch {
      /* no local env */
    }
    return process.env.DATABASE_URL ?? null
  })()

  if (!url) {
    console.log('  SKIPPED — no DATABASE_URL. Every check above still ran.')
  } else {
    const pg = (await import('pg')).default
    const c = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } })
    await c.connect()
    const rows = await c.query(`
      select p.goal, p.id, pe.rest_seconds r
      from programs p
      join program_days pd on pd.program_id = p.id
      join program_exercises pe on pe.program_day_id = pd.id
      where p.source = 'blueprint' and pe.rest_seconds is not null`)
    await c.end()

    const byGoal: Record<string, number[]> = {}
    const progs: Record<string, Set<string>> = {}
    const allShort: Record<string, Set<string>> = {}
    for (const x of rows.rows as Array<{ goal: string; id: string; r: number }>) {
      ;(byGoal[x.goal] ??= []).push(Number(x.r))
      ;(progs[x.goal] ??= new Set()).add(x.id)
      if (Number(x.r) > 60) (allShort[x.goal] ??= new Set()).add(x.id)
    }
    const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]

    console.log('    GOAL       PROGRAMS  PRESCRIPTIONS  <=60s  MEDIAN')
    for (const g of ['muscle', 'strength', 'lean_out']) {
      const xs = byGoal[g] ?? []
      const short = xs.filter((v) => v <= 60).length
      console.log(
        `    ${W(g, 10)} ${W(progs[g]?.size ?? 0, 9)} ${W(xs.length, 14)} ${W(`${Math.round((100 * short) / xs.length)}%`, 6)} ${med(xs)}s`
      )
    }

    const lean = byGoal.lean_out ?? []
    eq('every lean_out prescription is in the SHORT condition',
      lean.filter((v) => v <= 60).length, lean.length,
      'if this moved, the library was rebuilt -- re-read the ALIGNMENT entry')
    eq('  and no lean_out program escapes it', (allShort.lean_out ?? new Set()).size, 0,
      'a single prescription above 60s in any lean_out program would show here')
    ok_('  so the claim that nothing prescribes short rest was false',
      lean.length > 0 && lean.every((v) => v <= 60),
      `${lean.length} prescriptions, median ${med(lean)}s, max ${Math.max(...lean)}s`)

    // The other two goals are mixed, which is the honest contrast: 40% of
    // their prescriptions are short too, but neither is wholly so.
    for (const g of ['muscle', 'strength']) {
      const xs = byGoal[g] ?? []
      ok_(`${g} is mixed, not short`, xs.some((v) => v > 60) && med(xs) > 60,
        `median ${med(xs)}s, ${Math.round((100 * xs.filter((v) => v <= 60).length) / xs.length)}% at or under 60s`)
    }

    ok_('recorded as below_evidence against the library, not supported',
      ALIGNMENT.find((a) => a.rule.includes('seeded programs, rest periods'))?.alignment === 'below_evidence',
      `recorded as ${ALIGNMENT.find((a) => a.rule.includes('seeded programs, rest periods'))?.alignment ?? 'MISSING'}`)
  }
}

/* ── The goal-mismatch check that was measured and NOT built ────────────── */
console.log('\nGOAL MATCHING: THE CHECK THAT SHOULD NOT EXIST\n')
{
  /* Section 11 asks for a goal-mismatch validator. Reading a client's
     nutrition goal against their program's goal makes half the roster
     disagree, and acting on that would be wrong: RES-005 says fat loss comes
     from the deficit, and RES-004 makes retention the training priority in
     one. A lose_fat client on a hypertrophy program is correct practice.

     Asserted here so the decision is recorded as a decision. The day somebody
     adds that warning, this check tells them to read the entry first. */
  const entry = ALIGNMENT.find((a) => a.rule.includes('matching a client goal'))
  ok_('the decision is written down', entry != null, entry?.current ?? 'MISSING')
  ok_('  recorded as supported, meaning NOT building it is the right call',
    entry?.alignment === 'supported', `recorded as ${entry?.alignment ?? 'MISSING'}`)
  ok_('  and it names the findings that say so',
    ['RES-005', 'RES-004'].every((id) => entry?.findings.includes(id) === true),
    (entry?.findings ?? []).join(', '))
  for (const id of entry?.findings ?? []) {
    ok_(`  ${id} exists`, findingById(id) != null, findingById(id)?.topic ?? 'MISSING')
  }

  /* The bridge is lossy and the entry leans on that. Pinned so the claim and
     the code cannot part company. */
  ok_('lose_fat still reads as lean_out', trainingGoalFromNutrition('lose_fat') === 'lean_out',
    String(trainingGoalFromNutrition('lose_fat')))
  ok_('  and maintain still reads as nothing at all',
    trainingGoalFromNutrition('maintain') === null,
    'which is why 1 of 18 clients cannot be compared either way')
}

console.log('\n' + (fail === 0 ? 'ALL EVIDENCE-ALIGNMENT CHECKS PASSED' : `*** ${fail} FAILURES ***`))
