/**
 * The AJM Fit research knowledge base.
 *
 * WHAT THIS IS FOR. Before this file, the programming logic in this codebase
 * had no external evidence behind it at all. Grepping every line of lib/ for
 * a PMID, DOI, ACSM or NSCA reference returned zero hits. The rules were well
 * reasoned and the thresholds in lib/program-health.ts were measured, but
 * measured from AJM Fit's own 68 shipped programs -- which makes them
 * self-consistent, not evidence-based. If the shipped programs were wrong, the
 * checker agreed with them.
 *
 * So this holds findings from the literature, each one tied to a paper that
 * can be looked up, so a programming rule can point at a reason that is not
 * "we have always done it this way".
 *
 * WHAT THIS IS NOT. It is not a copy of the papers. Every entry is a concise
 * summary plus the citation needed to find the original, which is deliberate:
 * lib/knowledge-base.json used to hold three copyrighted textbooks in full in
 * a public repo, and that is precisely the mistake not to repeat. Numbers and
 * facts are not copyrightable; wholesale text is. Quoted phrases are short and
 * attributed.
 *
 * HOW IT WAS BUILT. Every finding below was fetched and read on 2 Dec 2026 via
 * the NCBI E-utilities API, not recalled from memory. The verbatim metadata is
 * in the `citation` fields. Note for anyone extending this: pubmed.ncbi.nlm.nih.gov
 * and europepmc.org both refuse automated requests (a cookie wall and a 403).
 * Use eutils.ncbi.nlm.nih.gov/entrez/eutils/, which is the documented public
 * API for this.
 *
 * NOTHING HERE CHANGES A SINGLE PRESCRIPTION YET. This file is data. The
 * comparisons in ALIGNMENT below say where AJM Fit's current rules agree and
 * disagree with the evidence, and that is a report, not a patch. Changing a
 * live rule is a coaching decision and per the Phase 5 brief needs qualified
 * review first.
 */

/* ── Evidence standards (brief section 3) ──────────────────────────────── */

/**
 * How much weight a finding carries.
 *
 * Deliberately six levels rather than a score out of ten. A number implies a
 * precision the underlying literature does not have, and the brief is explicit
 * that we should not invent rankings the evidence does not support.
 */
export type EvidenceGrade =
  /** Position stand, umbrella review, or large meta-analysis with robust sensitivity analysis. */
  | 'strong'
  /** Meta-analysis or systematic review with real limitations: small n, few studies per outcome. */
  | 'moderate'
  /** Individual trials, or findings the authors themselves flag as uncertain. */
  | 'limited'
  /** A professional body's agreed position where the trial evidence is thin. */
  | 'consensus'
  /** Documented coaching practice. Useful, not evidence. */
  | 'practice'
  /** Something we think may be true and have not established. Never ships as a rule. */
  | 'hypothesis'

export type StudyDesign =
  | 'position_stand'
  | 'overview_of_reviews'
  | 'network_meta_analysis'
  | 'meta_analysis'
  | 'systematic_review'
  | 'randomised_trial'
  | 'observational'
  | 'narrative_review'

/** Who a finding may be applied to. Nothing here is validated for minors. */
export type Population =
  | 'healthy_adults'
  | 'untrained'
  | 'trained'
  | 'resistance_trained'
  | 'older_adults'
  | 'women'
  | 'mixed'

export interface Citation {
  title: string
  authors: string
  journal: string
  /** As printed by the publisher. */
  published: string
  doi: string
  pmid: string
  /** Where the full text can be read without payment, when it can. */
  openAccess: string | null
  /** The licence, when it matters for what we may reproduce. */
  licence: string | null
}

export interface Finding {
  /** Stable identifier. Programming rules cite these. */
  id: string
  topic: string
  citation: Citation
  design: StudyDesign
  populations: Population[]
  /** Participants, where the paper gives a number. Null when not applicable. */
  sampleSize: number | null
  /** Training status of participants, in the paper's own terms. */
  participantExperience: string
  /** What the paper found, in plain language with its numbers. */
  outcome: string
  /** What that means for prescribing. Our interpretation, flagged as such. */
  practicalRecommendation: string
  /** What the paper cannot tell us. Taken from the authors where stated. */
  limitations: string
  grade: EvidenceGrade
  /** Who this may NOT be applied to. */
  contraindications: string
  /** Declared conflicts of interest, where they bear on the finding. */
  conflicts: string | null
  /** ISO date. Brief section 22 wants these re-read, not trusted forever. */
  lastReviewed: string
}

/* ── The findings ──────────────────────────────────────────────────────── */

export const FINDINGS: Finding[] = [
  {
    id: 'RES-001',
    topic: 'resistance training prescription: load, sets, frequency',
    citation: {
      title:
        'American College of Sports Medicine Position Stand. Resistance Training Prescription for Muscle Function, Hypertrophy, and Physical Performance in Healthy Adults: An Overview of Reviews',
      authors:
        'Currier BS, D’Souza AC, Fiatarone Singh MA, Lowisz CV, Rawson ES, Schoenfeld BJ, Smith-Ryan AE, Steen JP, Thomas GA, Triplett NT, Washington TA, Werner TJ, Phillips SM',
      journal: 'Medicine & Science in Sports & Exercise 58(4):851-872',
      published: '2026-04',
      doi: '10.1249/MSS.0000000000003897',
      pmid: '41843416',
      openAccess: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC12965823/',
      licence: 'CC BY-NC-ND 4.0',
    },
    design: 'overview_of_reviews',
    populations: ['healthy_adults', 'mixed'],
    sampleSize: null,
    participantExperience:
      'Healthy adults 18+, any training status. The authors include obesity, sarcopenia and physical frailty under "healthy".',
    outcome:
      'For strength: heavier loads (>=80% 1RM), full range of motion, 2-3 sets, placed early in the session, >=2 sessions/week. For hypertrophy: higher weekly volume (>=10 sets/week) and eccentric overload. For power: moderate loads (30-70% 1RM) and low-to-moderate volume (<=24 repetitions x sets). Reported as NOT consistently impactful: training to momentary muscle fatigue, equipment type, exercise complexity, set structure, time under tension, blood flow restriction, and periodization. Strength specifically was not affected by inter-set rest, time of day, set structure or periodization.',
    practicalRecommendation:
      'Use >=80% 1RM work for strength goals and >=10 sets/week per muscle group for hypertrophy goals. Do not treat training to failure, periodization or set-structure tricks as load-bearing: the evidence does not support them as reliable levers.',
    limitations:
      'An overview of reviews cannot compare interventions head to head. Overlap of primary studies across the included reviews is a known problem and the authors calculated corrected covered area for strength only. Included review quality ranged from AMSTAR 1 to 9 of 11. The authors state there is no standardised method for rating certainty in overviews of reviews.',
    grade: 'strong',
    contraindications:
      'Healthy adults only. The paper defines no disease state and does not cover rehabilitation or clinical populations.',
    conflicts: 'Schoenfeld BJ formerly served on the scientific advisory board of Tonal Corporation.',
    lastReviewed: '2026-12-02',
  },
  {
    id: 'RES-002',
    topic: 'resistance training prescription: dose-response ranking',
    citation: {
      title:
        'Resistance training prescription for muscle strength and hypertrophy in healthy adults: a systematic review and Bayesian network meta-analysis',
      authors:
        'Currier BS, Mcleod JC, Banfield L, Beyene J, Welton NJ, D’Souza AC, Keogh JAJ, Lin L, Coletta G, Yang A, Colenso-Semple L, Lau KJ, Verboom A, Phillips SM',
      journal: 'British Journal of Sports Medicine 57(18):1211-1220',
      published: '2023-09',
      doi: '10.1136/bjsports-2023-106807',
      pmid: '37414459',
      openAccess: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10579494/',
      licence: 'CC BY-NC',
    },
    design: 'network_meta_analysis',
    populations: ['healthy_adults', 'mixed', 'women'],
    sampleSize: 5097,
    participantExperience:
      'Healthy adults in randomised trials. Strength network 178 studies, n=5097, 45% women. Hypertrophy network 119 studies, n=3364, 47% women.',
    outcome:
      'Every prescription beat doing nothing, for both strength and hypertrophy. Higher loads (>80% 1RM) maximised strength. Critically, ALL prescriptions promoted hypertrophy comparably. Highest-ranked for strength was higher-load, multiset, thrice-weekly (SMD 1.60, 95% CrI 1.38-1.82 vs control); highest-ranked for hypertrophy was higher-load, multiset, twice-weekly (SMD 0.66, 95% CrI 0.47-0.85 vs control). Threshold analysis showed the rankings were, in the authors’ word, extremely robust.',
    practicalRecommendation:
      'Stop treating hypertrophy prescription as a solved optimisation problem: within the range studied, how you arrange it matters far less than that you do it with multiple sets. Reserve the load prescription for strength goals, where it genuinely separates.',
    limitations:
      'Compares the 12 predefined prescriptions only, so it says nothing about arrangements outside that grid. Searched to February 2022. Many calculated effects were similar to each other, so ranking order carries less information than the rankings imply.',
    grade: 'strong',
    contraindications: 'Healthy adults. Not validated for minors or clinical populations.',
    conflicts:
      'Phillips SM reports grants or research contracts from the US National Dairy Council, Dairy Farmers of Canada, Nestle Health Sciences, Myos, Roquette Freres and others, and patents licensed to Exerkine. Relevant because the same group authors RES-001.',
    lastReviewed: '2026-12-02',
  },
  {
    id: 'RES-003',
    topic: 'workout splits: split versus full-body',
    citation: {
      title:
        'Efficacy of Split Versus Full-Body Resistance Training on Strength and Muscle Growth: A Systematic Review With Meta-Analysis',
      authors:
        'Ramos-Campo DJ, Benito-Peinado PJ, Andreu-Caravaca L, Rojo-Tirado MA, Rubio-Arias JÁ',
      journal: 'Journal of Strength and Conditioning Research 38(7):1330-1340',
      published: '2024-07',
      doi: '10.1519/JSC.0000000000004774',
      pmid: '38595233',
      openAccess: null,
      licence: 'Copyright NSCA. Abstract read via NCBI E-utilities.',
    },
    design: 'meta_analysis',
    populations: ['healthy_adults', 'mixed'],
    sampleSize: 392,
    participantExperience: 'Healthy adults across 14 studies. The abstract does not break down training status.',
    outcome:
      'No significant difference between split and full-body routines once weekly volume is equated. Bench press mean difference 1.19 (95% CI -1.28 to 3.65, p=0.34, k=14); lower-limb strength 2.47 (-2.11 to 7.05, p=0.29, k=14). Same for growth: elbow extensor CSA 0.30 (p=0.84, k=4), elbow flexors 0.17 (p=0.91, k=5), vastus lateralis -0.08 (p=0.93, k=5), lean body mass -0.07 (p=0.92, k=6). The authors conclude people "are free to confidently select a resistance training routine based on their personal preferences".',
    practicalRecommendation:
      'Offering a client a choice of splits at the same day count is defensible, and preference is a legitimate basis for choosing. What is NOT defensible is letting the splits differ in weekly volume and calling them equivalent: the finding is conditional on volume being equated.',
    limitations:
      'Only 392 participants across 14 studies, and the hypertrophy outcomes rest on 4 to 6 studies each. Absence of a detected difference at this sample size is weak evidence of absence. Volume equating was a condition of the comparison, not a finding about real-world programs.',
    grade: 'moderate',
    contraindications: 'Healthy adults. Says nothing about which split suits a given individual.',
    conflicts: null,
    lastReviewed: '2026-12-02',
  },
  {
    id: 'RES-004',
    topic: 'protein intake',
    citation: {
      title: 'International Society of Sports Nutrition Position Stand: protein and exercise',
      authors:
        'Jäger R, Kerksick CM, Campbell BI, Cribb PJ, Wells SD, Skwiat TM, Purpura M, Ziegenfuss TN, Ferrando AA, Arent SM, Smith-Ryan AE, Stout JR, Arciero PJ, Ormsbee MJ, Taylor LW, Wilborn CD, Kalman DS, Kreider RB, Willoughby DS, Hoffman JR, Krzykowski JL, Antonio J',
      journal: 'Journal of the International Society of Sports Nutrition 14:20',
      published: '2017-06-20',
      doi: '10.1186/s12970-017-0177-8',
      pmid: '28642676',
      openAccess: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5477153/',
      licence: 'Open access, BMC',
    },
    design: 'position_stand',
    populations: ['healthy_adults', 'resistance_trained', 'trained'],
    sampleSize: null,
    participantExperience: 'Healthy, exercising individuals.',
    outcome:
      'Daily protein of 1.4-2.0 g per kg BODYWEIGHT per day is sufficient for most exercising people to build and maintain muscle. Higher intakes of 2.3-3.1 g/kg/d may be needed to maximise retention of lean mass in resistance-trained subjects during hypocaloric periods. Intakes above 3.0 g/kg/d may additionally promote fat loss in resistance-trained individuals. Per serving, about 0.25 g/kg bodyweight or an absolute 20-40 g, containing 700-3000 mg leucine, distributed evenly every 3-4 hours. Timing is a matter of individual tolerance; the anabolic effect of exercise lasts at least 24 hours.',
    practicalRecommendation:
      'A client in a deficit needs MORE protein per kg than one at maintenance, not the same. Note the denominator carefully: this stand specifies bodyweight. See CONFLICTS below, because the companion stand says fat-free mass.',
    limitations:
      'Published 2017 and due a re-read against newer work. A position stand summarises a literature rather than generating an estimate, so the ranges are bands of agreement, not measurements.',
    grade: 'consensus',
    contraindications:
      'Not for anyone with kidney disease: protein targets for them must come from their care team. lib/nutrition-goals.ts already blocks calculation in that case.',
    conflicts:
      'Several authors are affiliated with supplement companies, including Increnovo LLC, BioTRUST Nutrition and Metabolic Precision Certifications. The stand also recommends protein supplementation as practical. Worth weighing on the supplementation claim specifically.',
    lastReviewed: '2026-12-02',
  },
  {
    id: 'RES-005',
    topic: 'energy balance and rate of fat loss',
    citation: {
      title: 'International society of sports nutrition position stand: diets and body composition',
      authors:
        'Aragon AA, Schoenfeld BJ, Wildman R, Kleiner S, VanDusseldorp T, Taylor L, Earnest CP, Arciero PJ, Wilborn C, Kalman DS, Stout JR, Willoughby DS, Campbell B, Arent SM, Bannock L, Smith-Ryan AE, Antonio J',
      journal: 'Journal of the International Society of Sports Nutrition 14:16',
      published: '2017-06-14',
      doi: '10.1186/s12970-017-0174-y',
      pmid: '28630601',
      openAccess: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5470183/',
      licence: 'Open access, BMC',
    },
    design: 'position_stand',
    populations: ['healthy_adults', 'resistance_trained'],
    sampleSize: null,
    participantExperience: 'Healthy adults; the stand notes its evidence skews to trained young men.',
    outcome:
      'Fat loss is driven by a sustained caloric deficit. Two findings bear directly on how aggressive that deficit should be: the higher the baseline body fat, the more aggressively the deficit may be imposed; and slower rates of weight loss better preserve lean mass in leaner subjects. Lean-mass gain is driven by a sustained surplus whose composition and magnitude, plus training status, shape what is gained. A wide range of dietary approaches from low-fat to ketogenic are similarly effective for body composition. Higher protein of 2.3-3.1 g/kg FAT-FREE MASS may be required to maximise muscle retention in lean, resistance-trained subjects under hypocaloric conditions. Intermittent caloric restriction shows no significant advantage over daily restriction. Long-term success depends on compliance and on managing adaptive thermogenesis.',
    practicalRecommendation:
      'Scale the aggressiveness of a deficit to how much fat the client is carrying, rather than applying one percentage to everyone. This is the single strongest external support for how lib/nutrition-goals.ts already works.',
    limitations:
      'The authors explicitly note a paucity of research on women and older populations, and that behavioural and lifestyle strategies are poorly researched. Published 2017. It gives no numeric safe rate of loss, so any specific percent-per-week figure is an interpretation and not a quotation.',
    grade: 'consensus',
    contraindications:
      'Not applicable to anyone pregnant or breastfeeding, with a history of disordered eating, or under 18. All already blocked by the health screen.',
    conflicts: 'Not stated in the abstract. Several authors overlap with RES-004.',
    lastReviewed: '2026-12-02',
  },
  {
    id: 'RES-006',
    topic: 'advanced training methods',
    citation: {
      title:
        'The Effects of Advanced Resistance Training Prescription Methods on Strength, Power, Hypertrophy, and Performance Adaptations in Healthy Adults: A Systematic Review and Bayesian Network Meta-analysis',
      authors: 'Cowley N, Nicholson V, Timmins R, Munteanu G, Weakley J',
      journal: 'Sports Medicine 56(8):1955-1977',
      published: '2026-08',
      doi: '10.1007/s40279-026-02428-1',
      pmid: '41951916',
      openAccess: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13457283/',
      licence: 'Open access, Springer',
    },
    design: 'network_meta_analysis',
    populations: ['healthy_adults', 'untrained', 'mixed'],
    sampleSize: null,
    participantExperience:
      'Untrained to moderately trained. The authors call for future work recruiting participants with greater training age and relative strength.',
    outcome:
      'Compared traditional resistance training against seven advanced methods. Strength and power adaptations were similar across all methods, with every relative effect’s 95% credible interval crossing zero. No method consistently produced superior hypertrophy or sprint adaptations. Two exceptions, both narrow: flywheel training was superior for jump adaptations, more so in shorter interventions at lower volume load; and rest redistribution beat flywheel for jump at higher session frequency, and may favour strength development in females over males. The authors conclude there is no clear benefit to advanced methods over traditional training for this population.',
    practicalRecommendation:
      'Do not build advanced methods into the default prescription, and do not sell them as better. AJM Fit’s plain double progression is the traditional approach this paper finds no method beats. That is a positive result for the current engine, not a gap in it.',
    limitations:
      'The evidence base is untrained to moderately trained, so it cannot speak to genuinely advanced lifters, which is exactly the group these methods are marketed to. Rankings should be read cautiously given the lack of meaningful differences.',
    grade: 'strong',
    contraindications:
      'Healthy adults. The jump and sprint findings concern athletic populations and do not transfer to general fitness clients.',
    conflicts: null,
    lastReviewed: '2026-12-02',
  },
]

/* ── Where the sources disagree (brief section 3) ──────────────────────── */

export interface Conflict {
  id: string
  between: string[]
  description: string
  /** What we do about it until it is resolved. */
  resolution: string
}

export const CONFLICTS: Conflict[] = [
  {
    id: 'CONF-001',
    between: ['RES-004', 'RES-005'],
    description:
      'Both ISSN stands give the same figure of 2.3-3.1 g/kg for protein during a deficit, and they use different denominators. The protein stand says per kg of BODYWEIGHT; the diets stand says per kg of FAT-FREE MASS. Same society, same year, published six days apart. The gap is not academic: for a client at 25% body fat the fat-free-mass reading is 25% fewer grams.',
    resolution:
      'AJM Fit collects no body-composition data, so the fat-free-mass version is not computable for any current client and the bodyweight version is the only one we could act on. Treat the bodyweight figure as the ceiling of what the evidence asks for rather than a target, and do not describe either as settled. Revisit if body-fat estimates are ever collected.',
  },
]

/* ── How current rules compare (a report, not a change) ────────────────── */

export type Alignment = 'supported' | 'below_evidence' | 'above_evidence' | 'unsupported' | 'contradicted'

export interface RuleAlignment {
  /** Where the rule lives. */
  rule: string
  /** What it currently does. */
  current: string
  findings: string[]
  alignment: Alignment
  note: string
}

/**
 * Read this as the first evidence review AJM Fit has ever had, not a to-do
 * list. Three rules come out supported, which matters as much as the gaps.
 */
export const ALIGNMENT: RuleAlignment[] = [
  {
    rule: 'lib/nutrition-goals.ts targetRatePerWeek',
    current:
      'Fat-loss rate is banded by BMI: 0.85%/wk of bodyweight at BMI>=30, 0.65% at >=25, 0.5% at >=22, 0.4% below that.',
    findings: ['RES-005'],
    alignment: 'supported',
    note:
      'RES-005 states the higher the baseline body fat, the more aggressively a deficit may be imposed, and that slower loss better preserves lean mass in leaner subjects. That is exactly this design. The specific percentages are still ours: the stand gives no numeric rate, so the bands are a coaching decision resting on a supported principle.',
  },
  {
    rule: 'lib/progression.ts double progression',
    current: 'Plain double progression, with experience-scaled increments and no advanced methods.',
    findings: ['RES-006', 'RES-001'],
    alignment: 'supported',
    note:
      'RES-006 found no advanced method beats traditional training in untrained to moderately trained adults, and RES-001 lists set structure, time under tension and periodization as not consistently impactful. The simple engine is the evidence-backed choice. Resist pressure to add drop sets and cluster sets as selling points.',
  },
  {
    rule: 'lib/splits.ts SPLIT_OPTIONS',
    current: 'Multiple splits offered per day count, chosen by client preference.',
    findings: ['RES-003'],
    alignment: 'supported',
    note:
      'RES-003 found no difference between split and full-body when volume is equated, and explicitly endorses choosing on preference. BUT the finding is conditional on equated volume and AJM Fit does not check that two splits at the same day count carry comparable weekly volume. That check does not exist yet.',
  },
  {
    rule: 'lib/program-health.ts SHIPPED_FLOOR',
    current:
      'Weekly set floors per muscle group, derived from AJM Fit’s own 68 programs: chest 6, back 6, shoulders 2, arms 2, legs 12, core 2.',
    findings: ['RES-001'],
    alignment: 'below_evidence',
    note:
      'RES-001 puts hypertrophy at >=10 sets/week per muscle group. Five of the six floors sit below that: only legs, at 12, meets it, while shoulders, arms and core sit at 2 and chest and back at 6. The floors were honestly derived but from the wrong reference: they describe what AJM Fit happens to ship, not what produces growth. This is the clearest single gap the review found. Raising them changes what clients are told about live programs, so it needs coaching review first.',
  },
  {
    rule: 'lib/nutrition-goals.ts PROTEIN_PER_LB',
    current:
      'lose_fat 0.95 g/lb (2.09 g/kg), body_recomposition 1.0 (2.20), build_muscle 0.85 (1.87), maintain 0.75 (1.65).',
    findings: ['RES-004', 'RES-005'],
    alignment: 'below_evidence',
    note:
      'Maintenance and muscle-gain targets sit inside RES-004’s 1.4-2.0 g/kg band. The fat-loss target is the question: RES-004 asks for 2.3-3.1 g/kg of bodyweight during a deficit and we give 2.09. Under RES-005’s fat-free-mass reading the same number is adequate or generous. So the two stands bracket our figure and CONF-001 is unresolved. Do not move this number on one reading of one stand. Separately, the 1.25x goal-weight cap in proteinReferenceWeight takes a heavy client well below both readings, which is a real finding.',
  },
  {
    rule: 'lib/splits.ts 5day_bro',
    current: 'A bodybuilding split training one muscle group per day, each muscle once weekly.',
    findings: ['RES-002'],
    alignment: 'below_evidence',
    note:
      'RES-002’s highest-ranked hypertrophy prescription was higher-load, multiset, TWICE weekly. Once-weekly frequency is below that. This is not grounds for withdrawing the split: the same paper found all prescriptions promoted hypertrophy comparably, so the honest statement is that this option is not the best-ranked arrangement rather than that it does not work.',
  },
  {
    rule: 'lib/progression.ts stall detection via RIR',
    current: 'A stall needs 4-6 flat sessions, and rir<=1 is read as evidence of real effort.',
    findings: ['RES-001'],
    alignment: 'unsupported',
    note:
      'RES-001 lists training to momentary muscle fatigue as not consistently impactful, and reports strength unaffected by lifting to failure. Using proximity to failure as a signal that training is working hard enough is therefore not evidence-backed. It may still be a fine engineering signal for "is this person stuck", which is what the code actually uses it for. Worth re-reading rather than changing.',
  },
]

/* ── Lookups ───────────────────────────────────────────────────────────── */

export function findingById(id: string): Finding | null {
  return FINDINGS.find((f) => f.id === id) ?? null
}

export function findingsByGrade(grade: EvidenceGrade): Finding[] {
  return FINDINGS.filter((f) => f.grade === grade)
}

export function alignmentsNeedingReview(): RuleAlignment[] {
  return ALIGNMENT.filter((a) => a.alignment !== 'supported')
}

/** A citation a client or coach could actually look up. */
export function formatCitation(c: Citation): string {
  return `${c.authors.split(',')[0]} et al. ${c.title}. ${c.journal}, ${c.published}. doi:${c.doi}. PMID ${c.pmid}.`
}

/**
 * Findings whose last review is older than the given number of months.
 *
 * Brief section 22 asks for a maintainable review process. This is the part a
 * cron or a coach checklist can call; it does not decide anything itself,
 * because automatically changing a prescription when a date rolls over is
 * exactly what that section says not to do.
 */
export function findingsDueReview(asOf: string, months = 12): Finding[] {
  const cutoff = new Date(asOf)
  cutoff.setMonth(cutoff.getMonth() - months)
  const iso = cutoff.toISOString().slice(0, 10)
  return FINDINGS.filter((f) => f.lastReviewed < iso)
}
