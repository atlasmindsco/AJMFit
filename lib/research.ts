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
 * THIS FILE WAS DATA ONLY UNTIL 6 DEC 2026, and the header said so: "nothing
 * here changes a single prescription yet". That is no longer true, so it is
 * corrected rather than quietly left standing. RES-017 caused two rules in
 * lib/nutrition-goals.ts to change: an unsourced 0.3 g/lb fat floor was
 * DELETED, and the carbohydrate flag moved from an invented 100 g to the IOM's
 * 130 g RDA.
 *
 * The distinction that makes those two defensible, and which should govern
 * anything similar: NEITHER ADDED A RULE. One removed an invented threshold so
 * that a sourced one governs alone, and the other replaced an invented
 * threshold with the sourced equivalent. Activating a NEW training or
 * nutrition rule still needs qualified review first, per brief section 22, and
 * the places where that review is genuinely owed are marked -- the fat-loss
 * protein figure under CONF-001, the protein share under CONF-003, and the
 * 1.25x protein reference cap. Those have not been touched.
 *
 * Nor do these two changes reach any existing client on their own. Targets are
 * stored per user and only rewritten when a client re-runs setup or Anthony
 * applies a recalculation, so the before-and-after measured in ALIGNMENT is
 * what a recalculation WOULD do, not what has happened. That recalculation is
 * Anthony's to approve.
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
  /**
   * A mathematical model fitted to measured data, not an observation of
   * anybody. Added 29 Dec 2026 for [[RES-027]], whose abstract describes "a
   * mathematical modelling approach to adult human metabolism". Calling it a
   * systematic review would overstate it and calling it observational would
   * misdescribe it: a model predicts, it does not observe.
   */
  | 'modelling_study'
  | 'narrative_review'

/** Who a finding may be applied to. Nothing here is validated for minors. */
export type Population =
  | 'healthy_adults'
  | 'untrained'
  | 'trained'
  | 'resistance_trained'
  | 'older_adults'
  | 'women'
  /**
   * Adults with obesity, as a population in their own right. Added 29 Dec 2026
   * for [[RES-026]], where the whole point is WHO was measured -- people with
   * obesity presenting for treatment, with a history of reporting that they
   * could not lose weight. Folding them into 'mixed' would lose the fact that
   * the under-reporting figure comes from the group most likely to be asking
   * the question.
   */
  | 'adults_with_obesity'
  | 'mixed'

/**
 * What kind of thing is being cited, because the identifiers differ and a
 * schema that assumes a journal article makes the others untraceable.
 *
 * This was added on 7 Dec 2026 after RES-017 and RES-018 were recorded. The
 * traceability checks required a DOI and a PMID of every entry, which is right
 * for a paper and impossible for the other two: a National Academies consensus
 * report has a DOI and no PMID, and a federal regulation has neither. Both were
 * entered with empty strings, which collided in the "every PMID is unique"
 * check and made formatCitation emit "PMID ." -- and the broken exit code in
 * tools/verify-research.ts meant the four resulting failures went unreported.
 */
export type SourceType = 'journal' | 'report' | 'regulation'

export interface Citation {
  title: string
  authors: string
  /** Journal, publisher, or the code a regulation sits in. */
  journal: string
  /**
   * The date the cited text was published or last amended, as the publisher
   * gives it. For a continuously revised source such as the eCFR this is the
   * amendment date of the version read, NOT the day it was read -- see
   * `accessed` for that. A year alone is acceptable where that is all there is.
   */
  published: string
  /**
   * When a continuously revised source was read. Null for a fixed publication,
   * whose `published` date already identifies the text.
   */
  accessed?: string
  sourceType: SourceType
  doi: string
  pmid: string
  /** Where the full text can be read without payment, when it can. */
  openAccess: string | null
  /** The licence, when it matters for what we may reproduce. */
  licence: string | null
  /**
   * A published correction, retraction or erratum, when one exists.
   *
   * Brief section 22 asks for retracted publications to be tracked, and the
   * only way that happens is if the field exists to put them in. A paper with
   * a correction is not discredited; it is a paper to re-read before leaning
   * on a specific number from it.
   */
  erratum?: string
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
      sourceType: 'journal',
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
      sourceType: 'journal',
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
      sourceType: 'journal',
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
      sourceType: 'journal',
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
      sourceType: 'journal',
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
      sourceType: 'journal',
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
  {
    id: 'RES-007',
    topic: 'proximity to failure and reps in reserve',
    citation: {
      title:
        'Exploring the Dose-Response Relationship Between Estimated Resistance Training Proximity to Failure, Strength Gain, and Muscle Hypertrophy: A Series of Meta-Regressions',
      authors: 'Robinson ZP, Pelland JC, Remmert JF, Refalo MC, Jukic I, Steele J, Zourdos MC',
      journal: 'Sports Medicine 54(9):2209-2231',
      published: '2024-09',
      doi: '10.1007/s40279-024-02069-2',
      sourceType: 'journal',
      pmid: '38970765',
      openAccess: null,
      licence: 'Springer, subscription. Abstract read via NCBI E-utilities.',
    },
    design: 'meta_analysis',
    populations: ['healthy_adults', 'trained', 'untrained', 'mixed'],
    sampleSize: null,
    participantExperience: 'Mixed. Models were adjusted for training status alongside load, volume-equating method and duration.',
    outcome:
      'Treats reps-in-reserve as a continuous variable rather than failure-versus-not. The two outcomes come apart. For STRENGTH, every best-fit model had confidence intervals for the RIR slope containing a null point estimate: a negligible relationship, with strength gains similar across a wide range of RIR. For HYPERTROPHY, the slopes were negative and their intervals excluded null: muscle size increased as sets were terminated closer to failure.',
    practicalRecommendation:
      'Proximity to failure should not be one setting for everybody. A strength client can leave a comfortable buffer and lose nothing. A muscle client gains from working closer to failure. Giving both the same target discards the only place this variable does work.',
    limitations:
      'The authors are emphatic: overall model fit was of modest quality, the analysis is exploratory, and crucially the RIR for each effect was ESTIMATED from how each study described its training rather than measured. They state the exact relationship remains unclear and urge caution.',
    grade: 'moderate',
    contraindications:
      'Says nothing about energy-restricted clients, where fatigue management may argue for a larger buffer than hypertrophy alone would suggest.',
    conflicts: null,
    lastReviewed: '2026-12-03',
  },
  {
    id: 'RES-008',
    topic: 'rest between sets',
    citation: {
      title:
        'The effects of short versus long inter-set rest intervals in resistance training on measures of muscle hypertrophy: A systematic review',
      authors: 'Grgic J, Lazinica B, Mikulic P, Krieger JW, Schoenfeld BJ',
      journal: 'European Journal of Sport Science 17(8):983-993',
      published: '2017-09',
      doi: '10.1080/17461391.2017.1340524',
      sourceType: 'journal',
      pmid: '28641044',
      openAccess: null,
      licence: 'Taylor & Francis, subscription. Abstract read via NCBI E-utilities.',
    },
    design: 'systematic_review',
    populations: ['healthy_adults', 'trained', 'untrained'],
    sampleSize: null,
    participantExperience:
      'Six studies met inclusion, in participants without chronic disease or injury. The clearest signal came from the trained subset.',
    outcome:
      'Compared short rest (<=60 s) against long rest (>60 s) over interventions of at least four weeks at two or more sessions a week. Both were found useful for hypertrophy. The novel part: in trained participants, using measures sensitive enough to detect change, there was a possible advantage to LONGER rest intervals for hypertrophy.',
    practicalRecommendation:
      'Do not prescribe short rest as a way to make a session feel harder or run shorter. If anything the evidence leans the other way for a trained client. Sixty seconds is the boundary between the two conditions, not a recommendation.',
    limitations:
      'Only six studies met the criteria and the authors call the wider findings equivocal, with the practical implications unclear and further research needed. This is a weak base to move a number on.',
    grade: 'limited',
    contraindications: 'Hypertrophy outcomes only. It does not address rest for strength or for power work.',
    conflicts: 'Schoenfeld BJ is an author here and of RES-001; the two are not independent readings.',
    lastReviewed: '2026-12-03',
  },
  {
    id: 'RES-009',
    topic: 'concurrent resistance and endurance training',
    citation: {
      title: 'Maximizing Adaptations in Concurrent Training: An Umbrella Review of Meta-analyses',
      authors: 'Held S, Wolf L, Rappelt L, Bloch W, Donath L, Micke F, Geisler S, Isenmann E',
      journal: 'Sports Medicine 56(6):1489-1512',
      published: '2026-06',
      doi: '10.1007/s40279-026-02401-y',
      sourceType: 'journal',
      pmid: '41762427',
      openAccess: null,
      licence: 'Springer, subscription. Abstract read via NCBI E-utilities.',
    },
    design: 'overview_of_reviews',
    populations: ['healthy_adults', 'trained', 'mixed'],
    sampleSize: 1492,
    participantExperience:
      'Recreationally trained, across 17 meta-analyses and 144 individual studies. The authors note data from highly trained to elite athletes remain scarce.',
    outcome:
      'The feared interference effect did not show up for this population. Against endurance training alone, concurrent training gave significantly greater strength (SMD 0.59, p<0.001). Against resistance training alone, concurrent training improved aerobic capacity (SMD 0.77, p=0.02) while strength, power AND hypertrophy outcomes were comparable. Training sequence showed no significant effect, though a trend suggested resistance before endurance may favour strength (SMD 1.69, p<0.001) and hypertrophy (SMD 0.83, but p=0.36, so not significant).',
    practicalRecommendation:
      'Mixing lifting and running does not cost a recreational client their strength or their muscle, and it buys aerobic capacity. Where a session contains both, put the lifting first: that is a trend rather than a finding for hypertrophy, but it is free to follow.',
    limitations:
      'An umbrella review inherits the overlap and the quality of what it summarises. The sequence result is a trend the authors decline to call a difference, and the hypertrophy half of it was not significant. Nothing here transfers to elite athletes.',
    grade: 'strong',
    contraindications:
      'Recreationally trained healthy adults. Not a basis for programming an endurance athlete or anyone training at elite volume.',
    conflicts: null,
    lastReviewed: '2026-12-03',
  },
  {
    id: 'RES-010',
    topic: 'range of motion',
    citation: {
      title: 'Effects of range of motion on resistance training adaptations: A systematic review and meta-analysis',
      authors: 'Pallarés JG, Hernández-Belmonte A, Martínez-Cava A, Vetrovsky T, Steffl M, Courel-Ibáñez J',
      journal: 'Scandinavian Journal of Medicine & Science in Sports 31(10):1866-1881',
      published: '2021-10',
      doi: '10.1111/sms.14006',
      sourceType: 'journal',
      pmid: '34170576',
      openAccess: null,
      licence: 'Wiley. Abstract read via NCBI E-utilities.',
    },
    design: 'meta_analysis',
    populations: ['healthy_adults', 'mixed'],
    sampleSize: null,
    participantExperience: 'Sixteen studies in healthy adults; the abstract does not break down training status.',
    outcome:
      'Full range of motion beat partial range for muscle strength (ES 0.56, p=0.004) and for lower-limb hypertrophy (ES 0.88, p=0.027). Functional performance also favoured full range but not significantly (ES 0.44, p=0.186). Neither range was superior for muscle architecture: thickness, pennation angle and fascicle length did not differ (ES 0.28, p=0.226). Registered as PROSPERO CRD42020160976, with RoB 2 and GRADE applied.',
    practicalRecommendation:
      'Coach full range as the default and treat partial-range work as a specific tool rather than an equivalent option. This is the one variable in the set where a clear winner emerged.',
    limitations:
      'Sixteen studies, and the functional-performance and architecture results did not reach significance. The hypertrophy benefit was demonstrated for the lower limb; the abstract does not establish it upper-body.',
    grade: 'moderate',
    contraindications:
      'Range must be range the client can control. Someone with a joint restriction or an injury is a coaching case, not a candidate for being pushed deeper.',
    conflicts: null,
    lastReviewed: '2026-12-03',
  },
  {
    id: 'RES-011',
    topic: 'periodization',
    citation: {
      title:
        'Effects of Periodization on Strength and Muscle Hypertrophy in Volume-Equated Resistance Training Programs: A Systematic Review and Meta-analysis',
      authors: 'Moesgaard L, Beck MM, Christiansen L, Aagaard P, Lundbye-Jensen J',
      journal: 'Sports Medicine 52(7):1647-1666',
      published: '2022-07',
      doi: '10.1007/s40279-021-01636-1',
      sourceType: 'journal',
      pmid: '35044672',
      openAccess: null,
      licence: 'Springer, subscription. Abstract read via NCBI E-utilities.',
    },
    design: 'meta_analysis',
    populations: ['healthy_adults', 'trained', 'untrained'],
    sampleSize: null,
    participantExperience: 'Thirty-five studies, with subgroup analyses splitting trained from untrained participants.',
    outcome:
      'With volume equated, periodized training beat non-periodized for 1RM strength, but modestly: ES 0.31 (95% CI 0.04 to 0.57, p=0.02). Hypertrophy did not differ at all (ES 0.13, CI -0.10 to 0.36, p=0.27). Undulating periodization beat linear for 1RM (ES 0.31, CI 0.02 to 0.61, p=0.04), and the subgroup split is the important part: that advantage appeared in TRAINED participants (ES 0.61, p=0.05) and vanished in UNTRAINED ones (ES 0.06, CI -0.20 to 0.31, p=0.67). Hypertrophy did not differ between the two models.',
    practicalRecommendation:
      'For an untrained client there is no demonstrated reason to periodize, and for hypertrophy there is none at any training level. The small strength benefit is real but it is a trained lifter’s concern. Not periodizing a beginner is a defensible choice rather than a shortcoming.',
    limitations:
      'Effects are small and the confidence intervals nearly touch null. Meta-analyses of other periodization models were not possible for want of studies, so this speaks only to periodized-versus-not and linear-versus-undulating.',
    grade: 'moderate',
    contraindications: 'Volume-equated comparisons only. It does not license adding volume under the name of periodization.',
    conflicts: null,
    lastReviewed: '2026-12-03',
  },
  {
    id: 'RES-012',
    topic: 'diet breaks and metabolic adaptation',
    citation: {
      title:
        'Effects of intermittent dieting with break periods on body composition and metabolic adaptation: a systematic review and meta-analysis',
      authors: 'Poon ET, Tsang JH, Sun F, Zheng C, Wong SH',
      journal: 'Nutrition Reviews 83(1):59-71',
      published: '2025-01',
      doi: '10.1093/nutrit/nuad168',
      sourceType: 'journal',
      pmid: '38193357',
      openAccess: null,
      licence: 'Oxford University Press, subscription. Abstract read via NCBI E-utilities.',
      erratum: 'Nutr Rev 2025;83(1):200, doi:10.1093/nutrit/nuae018. Re-read before quoting a specific figure.',
    },
    design: 'meta_analysis',
    populations: ['healthy_adults', 'resistance_trained', 'mixed'],
    sampleSize: 881,
    participantExperience:
      'Twelve randomised trials. Subgroups split people with overweight or obesity from resistance-trained participants.',
    outcome:
      'Compared intermittent dieting with break periods against continuous energy restriction. On BODY COMPOSITION they were equivalent: both produced significant improvements in body mass, fat mass, BMI, body-fat percentage and waist circumference, with no significant differences between groups. The difference was metabolic. Resting metabolic rate fell significantly following continuous restriction only, and the compensatory drop in RMR was significantly smaller with diet breaks. The benefit to RMR retention was larger in people with overweight or obesity than in resistance-trained participants. PROSPERO CRD42023448959.',
    practicalRecommendation:
      'A diet break is worth prescribing, and for the right reason. It does not make a client lose more fat than dieting straight through -- that was equivalent. What it does is blunt the drop in resting metabolic rate. Say that, rather than implying faster progress.',
    limitations:
      'Twelve trials, 881 participants, and the protocols varied in what counted as a break. The paper carries a published erratum. The RMR benefit was weaker in the resistance-trained subgroup, which is the group a training app skews toward.',
    grade: 'moderate',
    contraindications:
      'Not for anyone with a history of disordered eating, where cycling restriction and release is its own risk. Already blocked by the health screen.',
    conflicts: null,
    lastReviewed: '2026-12-03',
  },
  {
    id: 'RES-013',
    topic: 'detraining and time away',
    citation: {
      title:
        'Use It or Lose It? A Meta-Analysis on the Effects of Resistance Training Cessation (Detraining) on Muscle Size in Older Adults',
      authors: 'Grgic J',
      journal: 'International Journal of Environmental Research and Public Health 19(21):14048',
      published: '2022-10',
      doi: '10.3390/ijerph192114048',
      sourceType: 'journal',
      pmid: '36360927',
      openAccess: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9657634/',
      licence: 'Open access, MDPI',
    },
    design: 'meta_analysis',
    populations: ['older_adults'],
    sampleSize: null,
    participantExperience:
      'OLDER ADULTS ONLY, across six studies and eight groups. Training interventions ran 9-24 weeks, cessation 12-52 weeks. PEDro quality fair to good.',
    outcome:
      'Training built muscle (d 0.99, CI 0.63 to 1.36) and stopping lost it (d -0.83, CI -1.30 to -0.36). The subgroup split is the useful part: after 12-24 WEEKS of cessation there was no significant decrease (d -0.60, CI -1.21 to 0.01), while after 31-52 weeks there was (d -1.11, CI -1.75 to -0.47). Loss tracked the duration of the layoff.',
    practicalRecommendation:
      'Muscle does not evaporate over a few weeks off, so a returning client has not lost what they built and should not be told they have. This says nothing about what they can safely LIFT on their first session back, which is a different question about technique, connective tissue and confidence rather than muscle size.',
    limitations:
      'Older adults only, six studies, and it measures muscle SIZE and nothing else. It cannot be read across to strength, to younger clients, or to the risk of a hard comeback session. The author calls for work establishing the time course.',
    grade: 'moderate',
    contraindications:
      'Do not generalise to younger trainees or to performance readiness. The population and the outcome are both narrower than the question most callers would want answered.',
    conflicts: 'None declared.',
    lastReviewed: '2026-12-03',
  },
  {
    id: 'RES-014',
    topic: 'carbohydrate and resistance training',
    citation: {
      title: 'The Effect of Carbohydrate Intake on Strength and Resistance Training Performance: A Systematic Review',
      authors: 'Henselmans M, Bjørnsen T, Hedderman R, Vårvik FT',
      journal: 'Nutrients 14(4):856',
      published: '2022-02',
      doi: '10.3390/nu14040856',
      sourceType: 'journal',
      pmid: '35215506',
      openAccess: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8878406/',
      licence: 'Open access, MDPI',
    },
    design: 'systematic_review',
    populations: ['healthy_adults', 'resistance_trained', 'trained', 'untrained'],
    sampleSize: null,
    participantExperience:
      'Forty-nine studies: strength trainees or athletes in 39, recreationally active in 6, untrained in 4.',
    outcome:
      'High carbohydrate intake is routinely recommended to strength trainees and this review does not find the basis for it. Acutely, higher intake did not improve performance in 13 studies and did in 6, and those 6 were primarily studies with FASTED control groups or workouts exceeding 10 sets per muscle group. No dose-response effect. None of the seven short-term manipulation studies found a benefit. Over the longer term, performance was unaffected in 15 of 17 studies, with one favouring higher carbohydrate and one favouring LOWER. The authors conclude carbohydrate intake per se is unlikely to affect strength performance in a fed state in workouts of up to 10 sets per muscle group, while higher volumes may benefit.',
    practicalRecommendation:
      'The threshold that matters is not how many days a week somebody trains, it is how many sets per muscle group they do in a session, and the figure is about 10. Below that, in a fed state, carbohydrate intake is not the lever. Note this is the same number RES-001 gives as the weekly hypertrophy volume target, arrived at independently.',
    limitations:
      'The authors ask for more studies with isocaloric controls, sensory-matched placebos and locally measured glycogen. Performance outcomes only: it does not address how carbohydrate affects training enjoyment, adherence or recovery between sessions.',
    grade: 'moderate',
    contraindications:
      'Performance in a fed state. Says nothing about clients training fasted, nor about anyone managing blood glucose, who the health screen already blocks.',
    conflicts: 'None declared by any author.',
    lastReviewed: '2026-12-03',
  },
  {
    id: 'RES-015',
    topic: 'dietary fat, and macronutrients in a fat-loss phase',
    citation: {
      title: 'Evidence-based recommendations for natural bodybuilding contest preparation: nutrition and supplementation',
      authors: 'Helms ER, Aragon AA, Fitschen PJ',
      journal: 'Journal of the International Society of Sports Nutrition 11:20',
      published: '2014-05-12',
      doi: '10.1186/1550-2783-11-20',
      sourceType: 'journal',
      pmid: '24864135',
      openAccess: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4033492/',
      licence: 'Open access, BMC',
    },
    design: 'narrative_review',
    populations: ['resistance_trained', 'trained'],
    sampleSize: null,
    participantExperience: 'Natural bodybuilders preparing for competition. A lean, disciplined and unusually extreme population.',
    outcome:
      'The source that finally puts a number on dietary fat: 15-30% OF CALORIES FROM FAT, within a calorie intake set to lose roughly 0.5-1% of bodyweight per week to maximise muscle retention, with 2.3-3.1 g/kg of LEAN BODY MASS of protein and carbohydrate taking the remainder. Three to six meals, 0.4-0.5 g/kg bodyweight of protein before and after training, though the authors note nutrient timing and frequency appear to have little effect on fat loss or lean-mass retention. It also warns of the raised risk of eating and body-image disorders in aesthetic sport and says competitors should have access to mental health professionals.',
    practicalRecommendation:
      'Fat as a share of calories has a defensible band rather than a point, and it is wide. Anything from 15% to 30% is supportable, which means the exact figure matters far less than that it sits in the range. Note the protein denominator: this paper says LEAN BODY MASS, siding with RES-005 against RES-004.',
    limitations:
      'A narrative review, not a meta-analysis, and twelve years old. Written for contest preparation in natural bodybuilders, who are leaner, more experienced and more compliant than any client this app serves. The fat range is broad enough to survive that gap; the rest of the paper should not be read across to a general-fitness client without thought.',
    grade: 'limited',
    contraindications:
      'Contest preparation is not a model for ordinary fat loss. The paper’s own warning about disordered eating in aesthetic sport applies doubly to anyone applying it outside that context.',
    conflicts: 'Not stated in the abstract. Aragon AA also authors RES-005.',
    lastReviewed: '2026-12-03',
  },
  {
    id: 'RES-016',
    topic: 'fat-loss phase for resistance-trained clients',
    citation: {
      title: 'Achieving an Optimal Fat Loss Phase in Resistance-Trained Athletes: A Narrative Review',
      authors: 'Ruiz-Castellano C, Espinar S, Contreras C, Mata F, Aragon AA, Martínez-Sanz JM',
      journal: 'Nutrients 13(9):3255',
      published: '2021-09-18',
      doi: '10.3390/nu13093255',
      sourceType: 'journal',
      pmid: '34579132',
      openAccess: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8471721/',
      licence: 'Open access, MDPI',
    },
    design: 'narrative_review',
    populations: ['resistance_trained', 'trained'],
    sampleSize: null,
    participantExperience: 'Resistance-trained athletes cutting for aesthetics or for a weight class.',
    outcome:
      'Sets calorie intake from a target of 0.5-1.0% of bodyweight lost per week to maximise fat-free-mass retention -- the same rate band as RES-015, reached separately. Protein 2.2-3.0 g/kg of BODYWEIGHT per day across 3-6 meals at 0.40-0.55 g/kg per meal. Carbohydrate 2-5 g/kg of bodyweight per day, adapted to the athlete’s activity level rather than fixed. Caffeine and creatine monohydrate are endorsed; micronutrient complexes are not, except for a demonstrated deficiency.',
    practicalRecommendation:
      'Gives the carbohydrate figure RES-014 withheld, and it is per kilogram rather than a flat gram count: 2-5 g/kg bodyweight for a resistance-trained client in a deficit. For an 80 kg client that is 160-400 g, which puts AJM Fit’s low-carb flag well below the bottom of the band rather than near it -- 100 g when this was written, 130 g since 6 Dec 2026, and both well under 160.',
    limitations:
      'A narrative review. Aimed at athletes rather than general-fitness clients, and the protein figure is per kg of BODYWEIGHT where RES-015 and RES-005 say lean or fat-free mass -- the same ambiguity as CONF-001, in a paper sharing an author with both sides.',
    grade: 'limited',
    contraindications:
      'Athletes. Does not address clients who are not resistance training, nor anyone the health screen blocks.',
    conflicts: 'The authors declare none. Aragon AA also authors RES-005 and RES-015.',
    lastReviewed: '2026-12-03',
  },
  {
    id: 'RES-017',
    topic: 'macronutrient distribution ranges, the essential fatty acids, and the carbohydrate requirement',
    citation: {
      title:
        'Dietary Reference Intakes for Energy, Carbohydrate, Fiber, Fat, Fatty Acids, Cholesterol, Protein, and Amino Acids',
      authors:
        'Institute of Medicine (US), Food and Nutrition Board, Panel on Macronutrients',
      journal: 'National Academies Press, Washington DC. Consensus Study Report',
      published: '2005',
      sourceType: 'report',
      doi: '10.17226/10490',
      // A National Academies consensus report is not indexed in PubMed as an
      // article. Its stable identifiers are the DOI above and the NCBI
      // Bookshelf id NBK56068, which the openAccess link resolves to.
      pmid: '',
      openAccess: 'https://www.ncbi.nlm.nih.gov/books/NBK56068/table/summarytables.t5/',
      licence:
        'Copyright National Academy of Sciences. Figures and nutrient values are facts and not copyrightable; summarised here with no reproduced text beyond short attributed fragments. The summary tables are readable without payment at the NCBI Bookshelf link above.',
    },
    design: 'position_stand',
    populations: ['healthy_adults'],
    sampleSize: null,
    participantExperience:
      'The general adult population of the United States and Canada. Not athletes, and not people in a deliberate caloric deficit.',
    outcome:
      'THE SOURCE FOR THE THRESHOLDS THIS CODEBASE HAD BEEN INVENTING. Read off the Food and Nutrition Board summary tables on 6 Dec 2026. The Acceptable Macronutrient Distribution Ranges, as percentages of energy for adults 19+: FAT 20-35, protein 10-35, carbohydrate 45-65, with n-6 polyunsaturated fat (linoleic acid) 5-10 and n-3 (alpha-linolenic acid) 0.6-1.2. The essential fatty acid requirements, the only fat figures given in grams: linoleic acid Adequate Intake 17 g/day for men 19-50 and 14 g/day for men 51+, 12 g/day for women 19-50 and 11 g/day for women 51+; alpha-linolenic acid 1.6 g/day for men and 1.1 g/day for women at every adult age. And the most load-bearing single number: the carbohydrate RDA of 130 g/day for all adults, set from the brain’s glucose requirement. THE MOST IMPORTANT ENTRY IS A BLANK ONE. Total fat for adults is listed as "ND" -- not determined -- with no EAR, no RDA, no Adequate Intake and no Tolerable Upper Intake Level. The committee set no minimum for total fat, and explicitly set no UL because no intake level of fat has a defined adverse effect.',
    practicalRecommendation:
      'An "essential intake floor" for TOTAL FAT has no counterpart here, which is what the 3 Dec search was looking for and could not find: the thing does not exist. What exists is a requirement for two specific fatty acids, in grams, totalling 18.6 g/day for an adult man aged 19-50 and 13.1 g/day for a woman, plus a percentage band for the total. A fat prescription is therefore judged on its share of energy, not on grams per pound of bodyweight. Note also that the bands are a useful CHECK and a poor PRESCRIPTION for this app’s clients: the protein ceiling of 35% of energy is below what the sports-nutrition literature asks of a trained client in a deficit, which is CONF-003.',
    limitations:
      'Graded consensus rather than strong, and the grade matters. The AMDRs are chronic-disease-risk ranges for a general population, derived partly from observed intake distributions rather than from measured requirements, and the linoleic and alpha-linolenic Adequate Intakes are explicitly set from MEDIAN US INTAKES rather than from a requirement estimate -- an AI is what the committee uses when the evidence will not support an EAR. The carbohydrate figure is the exception and is a genuine RDA. The report is twenty-one years old, and the National Academies published a letter report in 2024 (PMID 39680697) reconsidering whether the AMDR concept still belongs in the DRI framework -- worth reading before leaning on the band edges. Nothing here is specific to resistance training or to a deficit.',
    grade: 'consensus',
    contraindications:
      'The adult bands do not apply to children, who have their own (fat 30-40% at 1-3 years, 25-35% at 4-18), nor to pregnancy or lactation, which have their own values. None of that is relevant to AJM Fit, which prescribes to adults only -- but it is the reason the adult row is the one to cite and not the table as a whole.',
    conflicts:
      'A national academy consensus report. Conflicts of interest are managed through the National Academies’ own process rather than declared per author.',
    lastReviewed: '2026-12-06',
  },
  {
    id: 'RES-018',
    topic: 'how far a food label may legally be from the food, which bounds how far two numbers on one label may be from each other',
    citation: {
      title:
        '21 CFR 101.9(g) — Nutrition labeling of food: compliance. Paragraphs (g)(4)(ii) and (g)(5)',
      authors: 'US Food and Drug Administration, Code of Federal Regulations, Title 21',
      journal: 'Electronic Code of Federal Regulations, Title 21',
      // The date section 101.9 was last AMENDED, which is what identifies the
      // text that was read. Verified on 7 Dec 2026 against the eCFR versioner
      // API (/api/versioner/v1/versions/title-21?part=101&section=101.9),
      // whose newest content version for 101.9 carries amendment_date
      // 2023-05-24, issued through 2026-10-27. The first draft of this entry
      // put "current as read 2026-12-06" here, which conflates the text with
      // the day somebody looked at it: had the section been amended since,
      // nothing in the record would have said which version the 25% threshold
      // was reasoned from.
      published: '2023-05-24',
      accessed: '2026-12-06',
      sourceType: 'regulation',
      doi: '',
      pmid: '',
      openAccess: 'https://www.ecfr.gov/current/title-21/chapter-I/subchapter-B/part-101/subpart-A/section-101.9',
      licence: 'US federal regulation. Public domain as a work of the US government.',
    },
    design: 'position_stand',
    populations: ['healthy_adults'],
    sampleSize: null,
    participantExperience: 'Not a study. A regulatory compliance standard for packaged food sold in the United States.',
    outcome:
      'The regulation bounds a label’s accuracy ASYMMETRICALLY, by nutrient, and the two halves are read off the text directly. (g)(5): a food declaring calories, total sugars, total fat, saturated fat, trans fat, cholesterol or sodium is misbranded if the measured content is "greater than 20 percent in excess of the value for that nutrient declared on the label" -- so those may not be UNDERSTATED by more than a fifth. (g)(4)(ii): a naturally occurring (Class II) vitamin, mineral, protein, total carbohydrate, dietary fibre or mono/polyunsaturated fat "must be at least equal to 80 percent of the value for that nutrient declared on the label" -- so those may not be OVERSTATED by more than a fifth. Class I nutrients, meaning those added to a fortified or fabricated food, are held to 100% of the declared value. (g)(6) then allows "reasonable excesses" of protein and carbohydrate and "reasonable deficiencies" of calories and fat within good manufacturing practice, which is to say the permitted error runs the other way without a numeric bound at all.',
    practicalRecommendation:
      'Used here for ONE narrow purpose: to say what size of internal disagreement in a logged food is explainable and what size is not. BE CLEAR ABOUT WHAT THIS DOES NOT COVER. The regulation bounds a label against the food in the packet; it says nothing about a label’s calorie figure against that same label’s own macronutrients, which is what lib/food-log-quality.ts reconcile() compares. The inference is only this: if calories may legitimately sit 20% below the truth while protein and carbohydrate may legitimately sit 20% above it, then two figures printed on one label can disagree with each other by around a fifth without anything being wrong, and a disagreement much past that is not explained by labelling allowance. That is why the warning threshold is 25% and not 10%. It is a bound on the explanation, not a finding about nutrition.',
    limitations:
      'A legal tolerance, not evidence about anything physiological, and the grade reflects that rather than the authority of the source. It applies to packaged food sold in the US, so it says nothing about a restaurant meal, a home-cooked dish, or a model’s estimate of either -- which between them are most of what AJM Fit’s clients log. It also does not license the 10% note threshold, which remains ours: nothing in the regulation suggests 10% is where a figure becomes worth a second look. And it bounds the DECLARED value, so a food whose label is itself wrong in the permitted direction is compliant and still wrong.',
    grade: 'consensus',
    contraindications:
      'Must not be read as saying a 24% internal disagreement is fine. It says such a row cannot be called a labelling error with confidence, which is a different and much weaker claim.',
    conflicts: 'None. A federal regulation.',
    lastReviewed: '2026-12-06',
  },
  {
    id: 'RES-019',
    topic: 'what load people pick when nobody tells them',
    citation: {
      title:
        'Are Trainees Lifting Heavy Enough? Self-Selected Loads in Resistance Exercise: A Scoping Review and Exploratory Meta-analysis',
      authors: 'Steele J, Malleron T, Har-Nir I, Androulakis-Korakakis P, Wolf M, Fisher JP, Halperin I',
      journal: 'Sports Medicine 52(12):2909-2923',
      published: '2022-12',
      doi: '10.1007/s40279-022-01717-9',
      sourceType: 'journal',
      pmid: '35790622',
      openAccess: null,
      licence: 'Springer, subscription. Abstract read via NCBI E-utilities.',
    },
    design: 'meta_analysis',
    populations: ['healthy_adults', 'trained', 'untrained', 'mixed'],
    sampleSize: 368,
    participantExperience:
      'Eighteen studies, 368 participants, in the main model. Training experience had little moderating effect -- the pattern is not confined to beginners.',
    outcome:
      'Left to choose their own weights, participants selected a load averaging 53% of their one-repetition maximum (95% credible interval 49-58%). Training experience, age, sex, number of sets, and upper versus lower body made little difference. Participants did pick heavier loads when given fewer repetitions.',
    practicalRecommendation:
      'This is the finding behind the gap AJM Fit describes on /about. The honest number is that people choose about HALF of what they can lift, not 60%: 60-70% of 1RM is the ACSM RECOMMENDATION, which is the benchmark the observed 53% falls short of. Quoting 60% as what people do confuses the target with the behaviour and understates the real gap.',
    limitations:
      'The authors are explicit that most included studies gave vague instructions about how to pick a load and had participants complete only a single self-selected session, so this measures an unfamiliar one-off choice more than a settled training habit. Load as a percentage of 1RM is also not the same thing as "capacity" in the everyday sense.',
    grade: 'moderate',
    contraindications:
      'Does NOT establish that a 53% load is inadequate. The authors state such a load taken to or near task failure can sufficiently stimulate hypertrophy, and for novices can also increase maximal strength. Whether picking light matters depends on proximity to failure -- see [[RES-007]], which is the variable that actually governs the outcome. This finding must not be used to tell a client their training is wasted.',
    conflicts: null,
    lastReviewed: '2026-12-20',
  },
  {
    id: 'RES-020',
    topic: 'what load people pick when nobody tells them (novices)',
    citation: {
      title: 'Self-selected resistance training intensity in novice weightlifters',
      authors: 'Glass SC, Stanton DR',
      journal: 'Journal of Strength and Conditioning Research 18(2):324-7',
      published: '2004-05',
      doi: '10.1519/R-12482.1',
      sourceType: 'journal',
      pmid: '15142014',
      openAccess: null,
      licence: 'NSCA, subscription. Abstract read via NCBI E-utilities.',
    },
    design: 'observational',
    populations: ['healthy_adults', 'untrained'],
    sampleSize: 30,
    participantExperience: 'Thirteen men and seventeen women, all novice lifters, across five exercises.',
    outcome:
      'Self-selected loads were ALL below 60% of 1RM, ranging 42-57%, and did not differ between men and women. The authors concluded participants do not choose an intensity sufficient to drive hypertrophy or strength gains.',
    practicalRecommendation:
      'The older, smaller study behind the same point as [[RES-019]], and the direct source for the claim that people train below 60% of capacity. Note what it actually says: below 60%, not at 60%.',
    limitations:
      'Thirty participants, one session, novices only, 2004. Superseded in weight by [[RES-019]], which pools eighteen studies and finds the same thing.',
    grade: 'limited',
    contraindications:
      'Same caution as [[RES-019]]: a light load is not automatically ineffective training. See [[RES-007]].',
    conflicts: null,
    lastReviewed: '2026-12-20',
  },
  {
    id: 'RES-021',
    topic: 'the 3,500-calorie-per-pound rule: where it comes from',
    citation: {
      title: 'Caloric equivalents of gained or lost weight',
      authors: 'Wishnofsky M',
      journal: 'American Journal of Clinical Nutrition 6(5):542-546',
      published: '1958-09',
      doi: '10.1093/ajcn/6.5.542',
      sourceType: 'journal',
      pmid: '13594881',
      openAccess: null,
      licence:
        'Oxford Academic, subscription. NOT READ IN FULL. Recorded from the citation and the quotation given by [[RES-023]], which is explicit about that; the figure itself is uncontested and the point here is its provenance.',
    },
    design: 'narrative_review',
    populations: ['healthy_adults'],
    sampleSize: null,
    participantExperience:
      'Not a trial. An argument from the energy content of adipose tissue, originally published in Metabolism in 1952 and restated here.',
    outcome:
      'A pound of body weight is taken to be worth about 3,500 calories, so a 3,500-calorie cumulative deficit should produce a pound of loss. [[RES-023]] quotes Wishnofsky himself noting the limit that is usually dropped when the rule is repeated: "as weight loss occurs, caloric expenditure decreases."',
    practicalRecommendation:
      'This is the source of CALORIES_PER_POUND in lib/nutrition-goals.ts. It is kept, because converting one week of energy imbalance into pounds needs some figure and this is the accepted one. It is NOT used alone for anything longer: see [[RES-022]] and [[RES-023]] for why, and projectGoal for what the app does instead.',
    limitations:
      'Nearly seventy years old, not a trial, and states a constant for a quantity the same author said is not constant. It cannot support a projection of more than about a week.',
    grade: 'limited',
    contraindications:
      'Must not be extrapolated across months or years. See [[RES-023]], which measures what happens when it is.',
    conflicts: null,
    lastReviewed: '2026-12-28',
  },
  {
    id: 'RES-022',
    topic: 'the 3,500-calorie rule measured against real weight loss',
    citation: {
      title:
        'Can a weight loss of one pound a week be achieved with a 3,500 kcal deficit? Commentary on a commonly accepted rule',
      authors: 'Thomas DM, Martin CK, Lettieri S, Bredlau C, Kaiser K, Church T, Bouchard C, Heymsfield SB',
      journal: 'International Journal of Obesity 37(12):1611-1613',
      published: '2013-04',
      doi: '10.1038/ijo.2013.51',
      sourceType: 'journal',
      pmid: '23628852',
      openAccess: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4024447/',
      licence: 'Author manuscript on PMC (NIHMS580043).',
    },
    design: 'systematic_review',
    populations: ['healthy_adults', 'mixed'],
    sampleSize: 103,
    participantExperience:
      'Seven confined or objectively monitored weight-loss studies, 103 adults (71 men, 32 women), baseline weight 82.1 +/- 22.0 kg. Intake was measured rather than self-reported, which is what makes the comparison worth anything.',
    outcome:
      'The rule overestimated loss for most participants. Measured loss was 20.1 +/- 11.3 lb against the rule\'s predicted 27.6 +/- 16.0 lb -- short by 7.4 +/- 12.6 lb. The authors write that the rule "grossly overestimates actual weight loss". A dynamic model over five of the studies came far closer: 17.0 +/- 11.0 lb measured against 18.4 +/- 13.8 lb predicted.',
    practicalRecommendation:
      'A client told a flat-rule date will on average reach the goal LATER than the date says. This is the evidence behind showing a range whose fast end is the flat figure, rather than showing the flat figure as the answer.',
    limitations:
      '103 adults across seven studies, so the spread is wide -- the standard deviation on the shortfall (12.6 lb) is larger than the shortfall itself (7.4 lb), meaning some individuals did match or beat the prediction. It establishes a direction of error reliably and a magnitude only loosely.',
    grade: 'moderate',
    contraindications:
      'Adults in monitored weight-loss trials. Says nothing about weight gain, and nothing about minors.',
    conflicts: null,
    lastReviewed: '2026-12-28',
  },
  {
    id: 'RES-023',
    topic: 'what the 3,500-calorie rule does over a year and a decade',
    citation: {
      title:
        'Linear extrapolation results in erroneous overestimation of plausible stressor-related yearly weight changes',
      authors: 'Bohan Brown MM, Brown AW, Allison DB',
      journal: 'Biological Psychiatry 78(4):e10-e11',
      published: '2014-12',
      doi: '10.1016/j.biopsych.2014.10.028',
      sourceType: 'journal',
      pmid: '25842201',
      openAccess: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4459915/',
      licence: 'Author manuscript on PMC.',
    },
    design: 'narrative_review',
    populations: ['healthy_adults'],
    sampleSize: null,
    participantExperience:
      'Not a trial. A worked comparison of the flat rule against Hall and colleagues\' dynamic model (Hall KD, Sacks G, Chandramohan D, Chow CC, Wang YC, Gortmaker SL, Swinburn BA. Lancet 2011;378:826-37, doi:10.1016/S0140-6736(11)60812-X) on a stated energy gap.',
    outcome:
      'On the same -435 kJ/d change in resting energy expenditure: over one year the flat rule gives 10.8 lb where the dynamic model gives 6.4 lb; OVER TEN YEARS the flat rule gives 108.4 lb where the model gives 12.3 lb. The authors write that linear extrapolation for long-term projections "will grossly misestimate weight change", and that it can produce "biologically implausible weight gain or loss, including zero and negative weights".',
    practicalRecommendation:
      'THIS IS THE ENTRY THAT GOVERNS PROJECTION_HORIZON_WEEKS. The error is not proportional -- it grows with the horizon, from a factor of about 1.7 at a year to about 9 at ten years. A long projection is not a slightly worse short one; it is a different kind of statement. The app refuses to put a figure past six months for this reason.',
    limitations:
      'A letter, not a study. It demonstrates the arithmetic of the two models rather than measuring either against people, and it rests on the dynamic model being the better description -- which [[RES-022]] supports with measured data but this paper does not itself test.',
    grade: 'limited',
    contraindications:
      'The specific figures belong to the energy gap the authors chose and must not be reused as general conversion factors. What transfers is the shape of the error, not its size.',
    conflicts:
      'Disclosure statement, verbatim: "MMBB, AWB, DBA - No pertinent commercial support." Funded by NIDDK award R25DK099080. (Checked against the page, 28 Dec 2026, after a first draft of this entry asserted an extensive commercial disclosure from memory. It says the opposite.)',
    lastReviewed: '2026-12-28',
  },
  {
    id: 'RES-024',
    topic: 'the equation that sets every calorie target in this app',
    citation: {
      title: 'A new predictive equation for resting energy expenditure in healthy individuals',
      authors: 'Mifflin MD, St Jeor ST, Hill LA, Scott BJ, Daugherty SA, Koh YO',
      journal: 'American Journal of Clinical Nutrition 51(2):241-247',
      published: '1990-02',
      doi: '10.1093/ajcn/51.2.241',
      sourceType: 'journal',
      pmid: '2305711',
      openAccess: null,
      licence: 'Oxford Academic, subscription. Abstract read via NCBI E-utilities, 29 Dec 2026.',
    },
    design: 'observational',
    populations: ['healthy_adults', 'mixed', 'women'],
    sampleSize: 498,
    participantExperience:
      '247 women and 251 men, AGED 19-78 (45 +/- 14). 264 of normal weight and 234 obese. Resting energy expenditure measured by indirect calorimetry, not estimated.',
    outcome:
      'Multiple regression on weight, height and age gave R2 = 0.71. The simplified sex-separated form is the one in use here and is quoted from the abstract exactly: "REE (males) = 10 x weight (kg) + 6.25 x height (cm) - 5 x age (y) + 5; REE (females) = 10 x weight (kg) + 6.25 x height (cm) - 5 x age (y) - 161." Adding relative body weight and body-weight distribution "did not significantly improve the predictive value". Harris-Benedict, derived 1919, overestimated measured REE by 5%. Fat-free mass alone was the best single predictor (R2 = 0.64).',
    practicalRecommendation:
      'This is lib/nutrition-goals.ts calculateBMR, implemented exactly once and matching the published form to the digit -- verified 28 Dec 2026, including the 0.453592 and 2.54 conversions. TWO THINGS FOLLOW FOR THE PRODUCT. R2 = 0.71 means roughly 29% of the variation between people is not explained by weight, height, age and sex, which is the arithmetic behind telling a client this is a starting estimate and not a measurement of them. And fat-free mass predicts better than the equation does, which is exactly the body-composition data AJM Fit does not collect -- so the honest position is that a better estimate is available in principle and not to us.',
    limitations:
      'DERIVED ON AGES 19-78. The app accepts 18 to 100, deliberately wider at both ends, so a client at either extreme is outside the range this equation was fitted on. 498 people in one US study in 1990; the paper reports a group-level R2 and no individual error bound, which is what [[RES-025]] was found to address.',
    grade: 'moderate',
    contraindications:
      'Healthy adults. Says nothing about minors -- lib/nutrition-goals.ts gates those out at MIN_AGE -- nor about pregnancy, which the health screen blocks. See [[RES-025]] for the groups where the authors of the validation work advise suspicion.',
    conflicts: null,
    lastReviewed: '2026-12-29',
  },
  {
    id: 'RES-025',
    topic: 'how well that equation actually predicts a single person',
    citation: {
      title:
        'Comparison of predictive equations for resting metabolic rate in healthy nonobese and obese adults: a systematic review',
      authors: 'Frankenfield D, Roth-Yousey L, Compher C',
      journal: 'Journal of the American Dietetic Association 105(5):775-789',
      published: '2005-05',
      doi: '10.1016/j.jada.2005.02.005',
      sourceType: 'journal',
      pmid: '15883556',
      openAccess: null,
      licence: 'Elsevier, subscription. Abstract read via NCBI E-utilities, 29 Dec 2026.',
    },
    design: 'systematic_review',
    populations: ['healthy_adults', 'older_adults', 'mixed'],
    sampleSize: null,
    participantExperience:
      'A systematic review for the American Dietetic Association across the four equations most used in clinical practice: Harris-Benedict, Mifflin-St Jeor, Owen and WHO/FAO/UNU. "Because these equations are applied by dietetics practitioners to individuals, a key inclusion criterion was research reports of individual data."',
    outcome:
      'Mifflin-St Jeor came out best: "the Mifflin-St Jeor equation was the most reliable, predicting RMR within 10% of measured in more nonobese and obese individuals than any other equation, and it also had the narrowest error range." The abstract states no percentage for how many individuals fall within 10%, and none is recorded here rather than inferred. Its own conclusion carries the limit in the same sentence: Mifflin-St Jeor "is more likely than the other equations tested to estimate RMR to within 10% of that measured, but noteworthy errors and limitations exist when it is applied to individuals and possibly when it is generalized to certain age and ethnic groups."',
    practicalRecommendation:
      'This is the entry that justifies the choice of equation AND bounds the claim made for it. AJM Fit applies it to one person at a time, which is precisely the use the authors flag. It is still the right pick -- it beat the other three on individual error -- so the response is not to change the formula but to describe its output as an estimate wherever a client sees it, which lib/nutrition-goals.ts and the setup screen now do. DO NOT AVERAGE IT WITH ANOTHER EQUATION to split the difference: this review tested four and found one better, and blending them would discard that result.',
    limitations:
      'The authors name their own gap: "Older adults and US-residing ethnic minorities were underrepresented both in the development of predictive equations and in validation studies", and "For members of groups that are greatly underrepresented by existing validation studies of predictive equations, a high level of suspicion regarding the accuracy of the equations is warranted." 2005, so twenty years of later validation work is not in it.',
    grade: 'moderate',
    contraindications:
      'The Expert Panel "advises clinical judgment regarding when to accept estimated RMR using predictive equations in any given individual" -- judgment AJM Fit cannot exercise and Anthony is not qualified to substitute for. Where an estimate matters clinically the paper points to indirect calorimetry, which is a measurement no app can make.',
    conflicts: null,
    lastReviewed: '2026-12-29',
  },
  {
    id: 'RES-026',
    topic: 'whether a calorie figure a person logs can be used to work out what they burn',
    citation: {
      title:
        'Discrepancy between self-reported and actual caloric intake and exercise in obese subjects',
      authors: 'Lichtman SW, Pestone M, Dowling H, Offenbacher E, Weisel H, Heshka S, Matthews DE, Heymsfield SB',
      journal: 'New England Journal of Medicine 327(27):1893-1898',
      published: '1992-12',
      doi: '10.1056/NEJM199212313272701',
      sourceType: 'journal',
      pmid: '1454084',
      openAccess: null,
      licence:
        'Massachusetts Medical Society, subscription. Abstract read via NCBI E-utilities, 29 Dec 2026.',
    },
    design: 'observational',
    populations: ['adults_with_obesity'],
    sampleSize: 224,
    participantExperience:
      '224 consecutive people with obesity presenting for treatment. Ten of them -- nine women and one man -- had "a history of diet resistance", reporting that they could not lose weight while eating under 1,200 calories a day. Their actual intake and total expenditure were measured for 14 days by indirect calorimetry and body-composition analysis, against 80 controls.',
    outcome:
      'THE REPORTED NUMBERS WERE WRONG, NOT THE METABOLISMS. Measured total energy expenditure and resting metabolic rate in the diet-resistant group "were within 5 percent of the predicted values for body composition", and there was no difference between the groups in the thermic effects of food and exercise, so "Low energy expenditure was thus excluded as a mechanism of self-reported diet resistance." Instead, those subjects "underreported their actual food intake by an average (+/- SD) of 47 +/- 16 percent and overreported their physical activity by 51 +/- 75 percent."',
    practicalRecommendation:
      'THIS IS THE REASON lib/adaptive-expenditure.ts REFUSES RATHER THAN ESTIMATES. Working out what somebody burns from what they logged minus what the scale did requires the logged figure to be roughly true. In the population most likely to be asking, it was out by about half, and in the direction that makes a normal metabolism look slow. An app doing that arithmetic would hand a client the exact false conclusion this paper was written to refute -- and would say it in the app\'s own voice, which carries more weight than a guess. Note which way the error runs: under-reported intake makes the derived maintenance figure too LOW, so the advice that follows is to eat even less.',
    limitations:
      'Ten people in the diet-resistant group, selected for that history, so the 47% figure is not a population average for everybody who logs food -- it is what happened in the group whose reports were most in question. 1992, and paper diaries rather than a phone app with a barcode scanner, which plausibly helps accuracy on packaged food and not at all on a restaurant meal. It measures reporting, not logging software.',
    grade: 'moderate',
    contraindications:
      'Studied adults with obesity. Says nothing directly about lean or athletic clients, though the mechanism -- people misremember what they ate -- has no obvious reason to spare them.',
    conflicts: null,
    lastReviewed: '2026-12-29',
  },
  {
    id: 'RES-027',
    topic: 'how fast bodyweight actually responds to eating differently',
    citation: {
      title: 'Quantification of the effect of energy imbalance on bodyweight',
      authors: 'Hall KD, Sacks G, Chandramohan D, Chow CC, Wang YC, Gortmaker SL, Swinburn BA',
      journal: 'Lancet 378(9793):826-837',
      published: '2011-08',
      doi: '10.1016/S0140-6736(11)60812-X',
      sourceType: 'journal',
      pmid: '21872751',
      openAccess: null,
      licence: 'Elsevier, subscription. Abstract read via NCBI E-utilities, 29 Dec 2026.',
    },
    design: 'modelling_study',
    populations: ['healthy_adults', 'adults_with_obesity', 'mixed'],
    sampleSize: null,
    participantExperience:
      'A mathematical model of adult human metabolism that "simulates energy expenditure adaptations during weight loss", with a population-averaged version fitted to the US adult obesity epidemic.',
    outcome:
      'TWO FINDINGS THAT BOUND WHAT ANY SHORT WINDOW CAN SHOW. First: "the bodyweight response to a change of energy intake is slow, with half times of about 1 year." Second, expenditure itself moves -- the model exists because it "simulates energy expenditure adaptations during weight loss" -- and "adults with greater adiposity have a larger expected weight loss for the same change of energy intake, and to reach their steady-state weight will take longer than it would for those with less initial body fat."',
    practicalRecommendation:
      'THIS IS WHY A FOUR-WEEK WINDOW CANNOT SETTLE THE QUESTION, and why the static 3,500-calories-per-pound rule is a short-horizon approximation rather than a law. If weight takes about a year to come halfway to its new level, then a fortnight of weigh-ins measures mostly water, gut contents and noise, whatever the arithmetic says. AJM Fit already caps its goal-date projection at 26 weeks for this reason, and lib/adaptive-expenditure.ts uses the same logic to require a long window and to report a RANGE rather than a figure. It also means expenditure genuinely does adapt, so the question Phase 7 asks is a real one -- it is the data that cannot answer it yet, not the concept that is wrong.',
    limitations:
      'A model, not a trial: its predictions are calibrated against measured data but it is not itself an observation of any individual. The half-time of about a year is a population property and says nothing about how fast one particular client will move. The paper is about the dynamics of energy imbalance and does not validate any app\'s method of inferring expenditure from logs.',
    grade: 'moderate',
    contraindications:
      'Adults. The model is not presented as applying to children, pregnancy or clinical weight-loss contexts, all of which AJM Fit\'s health screen blocks anyway.',
    conflicts: null,
    lastReviewed: '2026-12-29',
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
      'Both ISSN stands give the same figure of 2.3-3.1 g/kg for protein during a deficit, and they use different denominators. The protein stand says per kg of BODYWEIGHT; the diets stand says per kg of FAT-FREE MASS. Same society, same year, published six days apart. The gap is not academic: for a client at 25% body fat the fat-free-mass reading is 25% fewer grams. The literature stays split as it grows -- RES-015 says lean body mass, RES-016 says bodyweight -- so it is now two sources each way, with Aragon AA an author on three of the four.',
    resolution:
      'Narrowed rather than settled, 3 Dec 2026. AJM Fit collects no body-composition data, so the fat-free-mass version cannot be computed directly. But measuring what the code delivers shows it is already the FFM reading in effect: the 1.25x goal-weight cap in proteinReferenceWeight approximates lean mass, and across clients from 165 to 300 lb the delivered protein lands at 2.50-2.98 g per kg of estimated fat-free mass, inside the range in every case. So the app is not picking a side on the denominator question so much as sidestepping it with a proxy that happens to land where the FFM reading asks. That is a better position than it looks, and it is still a proxy: it holds because validateSetup refuses a goal weight below BMI 18.5, and it would stop holding if body-fat estimates were ever collected and used directly without revisiting the cap.',
  },
  {
    id: 'CONF-002',
    between: ['RES-001', 'RES-011'],
    description:
      'Periodization. The ACSM position stand lists it among the variables that are NOT consistently impactful, and reports strength unaffected by it. The volume-equated meta-analysis finds periodized training beating non-periodized for 1RM strength, ES 0.31 with a confidence interval of 0.04 to 0.57. Both cannot be read as the last word.',
    resolution:
      'They are less far apart than they look. The effect RES-011 found is small, confined to strength (hypertrophy did not differ at all), and its clearest form -- undulating over linear -- appeared only in TRAINED participants and vanished in untrained ones. RES-001 summarises reviews across all training statuses, where a trained-only effect of that size would wash out. For AJM Fit, whose clients are overwhelmingly new and self-guided, the untrained subgroup is the relevant one and it shows nothing. So: not periodizing stays correct here, and this stops being settled the day the client base is mostly experienced lifters.',
  },
  {
    id: 'CONF-003',
    between: ['RES-017', 'RES-004'],
    description:
      'Protein, as a share of energy, for a client in a deficit. The IOM sets the Acceptable Macronutrient Distribution Range for protein at 10-35% OF ENERGY for adults. The ISSN protein position stand asks for 2.3-3.1 g/kg of bodyweight during a caloric deficit. For a lightly built client on a low target the two cannot both be satisfied: at 1,400 calories a 75 kg client needs 173-233 g of protein on the ISSN reading, which is 49-67% of energy -- not near the IOM ceiling but roughly double it. This is live. Measured on 6 Dec 2026, two of the seven clients with a calculated target sit above 35% of energy from protein: Ramon Castillo at 39.5% and Priya Raman at 44.6%. Both are prescribed LESS protein than RES-004 would ask for, and more than RES-017 permits, at the same time.',
    resolution:
      'Left standing, deliberately, because the two documents are not answering the same question. An AMDR is a chronic-disease-risk range for a general population eating at maintenance; the ISSN figure is a muscle-retention target for a trained person in a deficit. Neither is wrong and neither governs the other. What follows for the code is that a client outside the band is REPORTED and not corrected -- lib/nutrition-goals.ts outsideAmdrFor exists for exactly this, and nothing downstream of it adjusts a gram. Picking a side would mean either cutting a cutting client’s protein to satisfy a general-population range, which the sports literature says costs lean mass, or raising it past a national academy’s ceiling on the strength of narrative reviews. Per brief section 22 that is a reviewer’s decision and not an engineering one. THE MORE USEFUL READING: when a split cannot satisfy either framework, the binding constraint is the calorie target, not the macro split. At 1,400 calories there is no distribution of protein, fat and carbohydrate that lands inside the AMDR while meeting the ISSN protein figure. That is worth saying to a coach plainly, because it is an argument about the deficit rather than about the macros.',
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
    rule: 'lib/adaptive-expenditure.ts compareToEquation',
    current:
      'Switched OFF (ADAPTIVE_EXPENDITURE_ENABLED = false) and wired to nothing. When enabled it would not produce an expenditure figure at all: it compares a client\'s own logged intake and weight change against the equation estimate, reports a range rather than a point, and when the two disagree downward it names under-logging rather than metabolism as the likely cause.',
    findings: ['RES-026', 'RES-027'],
    alignment: 'below_evidence',
    note:
      'ADDED 29 December 2026, deliberately refusing everybody. Phase 7 of the brief asks for adaptive expenditure, and the concept is real -- RES-027 exists precisely because expenditure "adapts during weight loss". What cannot support it is the data. MEASURED THE SAME DAY: 7 weigh-ins exist across 18 clients; five clients have exactly one, one client has three, and ZERO clients clear the gates (14 fully logged days, 3 weigh-ins, a 28-day span, 70% of the window logged). The nearest miss is one client with 12 logged days and 3 weigh-ins over 25 days. MARKED BELOW THE EVIDENCE BECAUSE THAT IS WHAT IT IS: the brief says "Do not claim the adaptive model is validated until it has undergone appropriate testing", and it has had none, so the module is more cautious than the science would license rather than less. The two findings govern the two inputs. RES-026 governs intake: Lichtman measured ten people who could not lose weight under a reported 1,200 calories, found their expenditure "within 5 percent of the predicted values" and their food reports out by "47 +/- 16 percent". Feed that error into maintenance = intake - (pounds x 3500 / days) and the answer comes out too LOW, so an app doing the arithmetic would tell a normal metabolism it is slow and advise eating less -- the exact conclusion the paper refutes, said in the app\'s own voice. That asymmetry is why the disagreement branch names logging first and why RANGE_SHARE is set from that paper\'s own standard deviation rather than from a confidence calculation nobody here can do. RES-027 governs the weight term: a response "half time of about 1 year" means a four-week window is near the floor of usefulness, which is why MIN_SPAN_DAYS is 28 and not 14. WHAT WOULD CHANGE THIS. Clients weighing in regularly, a dietitian reviewing the method, and a back-test against clients whose weight actually moved. Until then the flag stays false; flipping it wires nothing up by itself.',
  },
  {
    rule: 'lib/nutrition-goals.ts calculateBMR',
    current:
      'Resting energy expenditure from the Mifflin-St Jeor equation, sex-separated, implemented once. Every calorie target in the app is built on its output.',
    findings: ['RES-024', 'RES-025'],
    alignment: 'supported',
    note:
      'RECORDED 29 December 2026, and it should have been recorded long before: this equation set the calories of every client in the app while lib/research.ts said nothing about it at all. The code was right -- the implementation matches the published form to the digit, conversions included -- but a rule nobody has sourced is a rule nobody can check. RES-025 is why the choice is defensible: of the four equations in common clinical use it was "the most reliable, predicting RMR within 10% of measured in more nonobese and obese individuals than any other equation". Its own authors bound that in the next clause -- "noteworthy errors and limitations exist when it is applied to individuals" -- which is exactly what AJM Fit does, one client at a time. TWO RULES FOLLOW AND BOTH ARE ALREADY KEPT. Do not average it with another equation to hedge: the review tested four and found one better, so blending discards the finding. And describe the output as an estimate wherever a client reads it, which the setup screen does in words ("a starting estimate from your height, weight, age and activity, not a measurement of you"). WHAT IS NOT COVERED. RES-024 was derived on ages 19-78 and the app accepts 18 to 100. Nobody on the roster is outside 19-78 -- measured 29 Dec 2026, eight clients have an age on file and they run 20 to 38 -- so this is latent rather than live, and the gate is left wider on purpose because refusing to coach an eighty-year-old is a business decision and not an engineering one. RES-025 names the same gap from the other side: older adults were "underrepresented both in the development of predictive equations and in validation studies".',
  },
  {
    rule: 'lib/nutrition-goals.ts projectGoal and PROJECTION_HORIZON_WEEKS',
    current:
      'The goal timeline is a RANGE of weeks, refused entirely past 26 weeks. The fast end is the flat 3,500-calorie arithmetic; the slow end re-runs the app\'s own calculateBMR and maintenanceFor week by week at the client\'s changing weight, with intake held at the target.',
    findings: ['RES-021', 'RES-022', 'RES-023'],
    alignment: 'above_evidence',
    note:
      'FIXED 28 December 2026. BEFORE: a single number from the flat rule, which the setup screen turned into a calendar month. On the live roster, measured 28 Dec 2026, that produced projections of 13, 14, 22, 34, 65, 67, 79 and 1000 weeks for the eight clients who have completed setup -- all eight shown a specific calendar month, the last rendered as "February 2046", nineteen years ahead, for a client with ten pounds to lose. Afterwards three of the eight see a range and five see no figure. That is a visible loss of something clients were shown, so it was put to Anthony with the measured count; HE ACCEPTED IT ON 29 DEC 2026, which is what makes the horizon a decision rather than an engineering preference. Widening it is a one-line change to PROJECTION_HORIZON_WEEKS if he ever reverses that, and the verifier pins the figure at 26 so the change cannot be silent. RES-023 is the entry that governs this: on one worked example the flat rule gives 10.8 lb at one year where a dynamic model gives 6.4, and 108.4 lb at ten years where the model gives 12.3. The error is not proportional, it compounds with the horizon, so a long projection is a different kind of statement rather than a slightly worse short one. RES-022 measured the direction against 103 adults in monitored trials: 20.1 lb actual against 27.6 lb predicted. WHY THIS IS MARKED ABOVE THE EVIDENCE RATHER THAN SUPPORTED, AND IT MATTERS. Three things. First, 26 weeks is OURS. No source names a horizon at which a linear projection becomes unacceptable; RES-023 shows the error at one year and ten years and says nothing about six months, so the cut-off is a judgment about how far ahead this app should speak, not a finding. Second, the slow end is the app\'s own Mifflin-St Jeor expenditure applied iteratively -- which is the right direction, because expenditure is no longer frozen, but it is NOT the Hall model RES-023 compares against, and it has not been validated against measured weight change by anyone. Third, CALORIES_PER_POUND still converts energy to mass at both ends, which is the part RES-021 is weakest on; removing it needs body-composition data AJM Fit does not collect. So the range is better founded than the single number it replaces and is still an estimate from a simplified model. The client-facing copy says "a guide and not a date" for that reason, and no date at all past the horizon.',
  },
  {
    rule: 'app/(site)/about/page.tsx "The Other Half"',
    current:
      'The public About page states "Most people lift about half of what they are capable of", under a heading reading "The Other Half".',
    findings: ['RES-019', 'RES-020'],
    alignment: 'supported',
    note:
      'FIXED 20 December 2026, and worth keeping the history. The page used to say "Most people train at about 60% of their actual capacity" under a heading "The 40% Gap". Asked where the figure came from, Anthony said it had a source -- and it did. The literature was searched and the two papers found. They do not say 60%. Steele et al. 2022 (RES-019) pooled eighteen studies and 368 participants and found people self-select an average of 53% of their 1RM (95% CI 49-58%); Glass and Stanton 2004 (RES-020) found novices picked 42-57%, describing them as ALL BELOW 60%. 60-70% of 1RM is the ACSM RECOMMENDATION -- the benchmark those loads fall short of, so the old copy quoted the target and reported it as the behaviour. The direction of that error matters: it UNDERSTATED the gap. People pick about half of what they can lift, so the accurate claim is also the stronger one, and Anthony approved the rewording on that basis. The copy now says "about half" rather than "53%" deliberately: the credible interval runs 49-58%, and a two-digit figure on a marketing page would be false precision. TWO CAUTIONS THAT STILL BIND. The authors of RES-019 are explicit that a 53% load taken near failure can still drive hypertrophy, so this must never become "your training is wasted" -- proximity to failure (RES-007) governs the outcome, not the load alone. And load as a percentage of 1RM is not "capacity" in the everyday sense, which is why the copy says what people LIFT rather than what they are worth.',
  },
  {
    rule: 'lib/nutrition-goals.ts targetRatePerWeek',
    current:
      'Fat-loss rate is banded by BMI: 0.85%/wk of bodyweight at BMI>=30, 0.65% at >=25, 0.5% at >=22, 0.4% below that.',
    findings: ['RES-005', 'RES-015', 'RES-016'],
    alignment: 'supported',
    note:
      'RES-005 states the higher the baseline body fat, the more aggressively a deficit may be imposed, and that slower loss better preserves lean mass in leaner subjects. That is exactly this design. The specific percentages were ours, because that stand gives no numeric rate -- but they are no longer unsourced: RES-015 and RES-016 independently both put the target at 0.5-1.0% of bodyweight per week to maximise retention of lean mass. Our bands run 0.4% to 0.85%, which sits inside that range at the top and slightly below it at the bottom. Being more conservative than two narrative reviews for the leanest clients is the right direction to err, and it is now a deliberate position rather than an unexamined number.',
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
      'MEASURED PROPERLY 3 Dec 2026, and it is not a threshold problem. This was first recorded by comparing RES-001’s >=10 sets/week against the SHIPPED_FLOOR constants, which describe the thinnest program in the library rather than what any program carries. Reading the real sets out of the database for all 68, via volumeOf, gives: legs min 12 median 27, back min 6 median 11, chest min 6 median 8, shoulders min 2 median 8, arms min 2 median 7. Legs clear the target everywhere. The upper body does not, and 51 of the 68 programs fall short on at least one group trained for size. Core sits at median 3 and is excluded from the comparison: >=10 sets is a HYPERTROPHY figure and nobody programs core for size, so holding it to that number is a category error rather than a finding. No check was added, because one would fire on three quarters of the library and tell every one of those clients the program Anthony sold them is deficient. RESOLVED FURTHER 5 Dec 2026, and it turns out not to be a threshold question at all: the shortfall tracks TRAINING FREQUENCY. Five groups at ten weekly sets is fifty working sets, which is 25 a session at two days a week and 8.3 at six, and the measured shortfall runs 19.3 sets at two days down to 5.5 at six. So the 51 split in two. Forty programs, all at three days or more, could close the gap inside a 60-minute session for an average of six extra minutes -- 350 sets in total. Eleven could not: adding what they are short takes a 2-day Build Strength program to 85 minutes a session, and two 2-day Lean Out programs to 58, which clears a 60-minute ceiling while more than doubling a 25-minute session. canCloseGap in lib/volume.ts draws that line on two stated product decisions, a session ceiling and a growth limit, neither of them a measurement. RES-001 says >=10 sets a week; it does not say what to do when frequency makes that impractical, and this is where quoting it stops. The forty remain unedited: changing them writes to programs clients are running, which AGENTS.md requires a confirmed write for.',
  },
  {
    rule: 'lib/nutrition-goals.ts PROTEIN_PER_LB',
    current:
      'lose_fat 0.95 g/lb (2.09 g/kg), body_recomposition 1.0 (2.20), build_muscle 0.85 (1.87), maintain 0.75 (1.65).',
    findings: ['RES-004', 'RES-005'],
    alignment: 'supported',
    note:
      'RECLASSIFIED 3 Dec 2026, from below_evidence, and the earlier reading was mine rather than the code’s. Maintenance and muscle-gain sit inside RES-004’s 1.4-2.0 g/kg band, which was never in doubt. The fat-loss target of 2.09 g/kg looks short of RES-004’s 2.3-3.1 g/kg of BODYWEIGHT, and I had recorded the 1.25x cap in proteinReferenceWeight as making that worse for heavy clients. Measuring it says the opposite. Across clients from 165 lb to 300 lb at plausible body-fat levels for their distance above goal weight, the delivered protein lands at 2.50 to 2.98 g per kg of FAT-FREE MASS -- inside RES-005’s 2.3-3.1 g/kg FFM range in every case. The cap is not a shortfall, it is an implicit fat-free-mass calculation: anchoring to 1.25x goal weight approximates lean mass without measuring body fat, which is exactly what RES-005 asks for and what the app has no data to do directly. This also goes some way to settling CONF-001. One dependency to keep in view: it holds because validateSetup refuses a goal weight below BMI 18.5. An unrealistically low goal would shrink the reference weight and push delivered protein under both readings.',
  },
  {
    rule: 'lib/splits.ts 5day_bro',
    current: 'A bodybuilding split training one muscle group per day, each muscle once weekly.',
    findings: ['RES-002'],
    alignment: 'below_evidence',
    note:
      'RES-002’s highest-ranked hypertrophy prescription was higher-load, multiset, TWICE weekly. Once-weekly frequency is below that. This is not grounds for withdrawing the split: the same paper found all prescriptions promoted hypertrophy comparably, so the honest statement is that this option is not the best-ranked arrangement rather than that it does not work. PARTLY ADDRESSED 3 Dec 2026 on the volume side rather than the frequency side: the description used to read "Higher volume, once a week each", and higher was false in the direction that matters -- 5 leg exercises a week against 10 in 5day_ulppl, which sits beside it in the picker. It now says more work per session but less total leg work than the balanced split. The programs themselves are seeded in the database and cannot be rewritten from here, so disclosure was the available fix.',
  },
  {
    rule: 'lib/progression.ts stall detection via RIR',
    current: 'A stall needs 4-6 flat sessions, and rir<=1 is read as evidence of real effort.',
    findings: ['RES-001'],
    alignment: 'unsupported',
    note:
      'RES-001 lists training to momentary muscle fatigue as not consistently impactful, and reports strength unaffected by lifting to failure. Using proximity to failure as a signal that training is working hard enough is therefore not evidence-backed. It may still be a fine engineering signal for "is this person stuck", which is what the code actually uses it for. Worth re-reading rather than changing. RES-007 sharpens this: RIR is negligible for strength but DOES track hypertrophy, so the variable is not inert, it is outcome-specific.',
  },
  {
    rule: 'lib/rep-ranges.ts targetRirFor',
    current: 'strength 2, muscle 1, lean_out 3, and 2 when the goal is unknown.',
    findings: ['RES-007'],
    alignment: 'supported',
    note:
      'CHANGED 3 Dec 2026: muscle moved from 2 to 1. Strength and muscle had the same target, and RES-007 is the finding that says they should differ -- strength gains were similar across a wide range of RIR, while hypertrophy improved as sets ended closer to failure. Strength was left alone because a buffer costs it nothing; muscle was the one leaving something on the table. One is the bottom of the 1-3 band lib/progression.ts already publishes to muscle clients, so this asks nothing of them the app was not already saying. lean_out stays at 3, furthest from failure, on coaching grounds RES-007 cannot speak against because it does not cover energy-restricted training. WIRED UP 3 Dec 2026, so it now has a production effect. saveCustomProgram had no goal in scope and passed null; it now reads users.nutrition_goal -- the only place in the app a goal is actually recorded -- through the new bridge in lib/goals.ts, because that column speaks the nutrition vocabulary and targetRirFor speaks the training one. Measured against production: of 18 clients, 4 are lose_fat and get RIR 3, 2 are build_muscle and get 1, 1 is maintain and 11 have nothing recorded, and all twelve of those fall back to the 2 everyone got before. So the wiring can only make the number more specific, never less. Note what it is NOT read from: onboarding_forms.answers.goal is typed as the training vocabulary and would have needed no bridge, but that object is empty for every client.',
  },
  {
    rule: 'lib/builder-rules.ts defaultRestSeconds',
    current: 'holds 45s, isolation 60s, compound 90s, barbell compound 150s, plyometric and olympic 120s, cardio and stretching 0.',
    findings: ['RES-008', 'RES-001'],
    alignment: 'supported',
    note:
      'RES-008 compared short rest (<=60s) against long (>60s) and found both useful, with a possible advantage to LONGER rest for hypertrophy in trained lifters. RES-001 separately reports strength unaffected by inter-set rest. Worth knowing the base is thin: six studies, and the authors call the practical implications unclear. This is support for not shortening rest, not a mandate to lengthen it. CORRECTED 6 Dec 2026: this entry used to end "so nothing is prescribing the short condition", which was false. It compared RES-008 against the DEFAULTS in this function and never looked at what the seeded library actually prescribes. It does prescribe the short condition, on 406 prescriptions — see the entry below. The defaults themselves are also not all above the boundary: holds sit at 45s.',
  },
  {
    rule: 'the 68 seeded programs, rest periods as prescribed',
    current:
      'muscle: median 75s, 40% of prescriptions at or under 60s. strength: median 90s, 40% under. lean_out: median 45s, and 100% of its 406 prescriptions are at or under 60s — 154 of them at 30s. All 18 lean_out programs are entirely in the short-rest condition.',
    findings: ['RES-008', 'RES-005', 'RES-004'],
    alignment: 'below_evidence',
    note:
      'FOUND 6 Dec 2026 while measuring something else, and it is the reason the entry above was wrong. The claim that nothing prescribes short rest was checked against defaultRestSeconds rather than against the library, and the library disagrees: every lean_out program rests 30 to 60 seconds between sets, with nothing above 60. RES-008 puts both conditions in the useful range, so this is not a contradiction — but its one novel result is a possible advantage to LONGER rest for hypertrophy in trained lifters, and the lean_out client is precisely the one for whom retention of lean mass is the priority: RES-005 says fat loss is driven by the deficit, not by the training variables, and RES-004 asks for more protein in a deficit specifically to retain muscle. So the circuit-style prescription is doing nothing for the fat loss itself while sitting in the rest condition the evidence mildly disfavours for the thing that actually matters here. Recorded, not changed. Shortening rest raises session density and that is a defensible coaching choice Anthony made deliberately across 18 programs; what was not defensible was an evidence record claiming it was not happening. tools/verify-evidence-alignment.ts now measures this against the live library rather than trusting a sentence.',
  },
  {
    rule: 'recording when somebody saves a program past a coaching warning',
    current: 'Not recorded. Warnings interrupt the save, the review screen opens, and saving from there proceeds silently.',
    findings: ['RES-001'],
    alignment: 'supported',
    note:
      'MEASURED 6 Dec 2026 and NOT BUILT, and the brief item it answers rests on a premise that does not hold. Section 11 asks for a record of TRAINER overrides of coaching warnings. The trainer never sees a coaching warning: reviewProgram has one caller, ProgramBuilder, rendered only from the client app, and nothing under /luffy or in components/admin imports lib/program-health.ts. So there is nothing for a trainer to override. What exists is CLIENT overrides, and exactly one custom program has ever been built — by Anthony, through his own client account, on 23 Nov 2026. A log would record one person overriding himself. Two precedents argue the same way: coach_notes already has the right shape for a per-program note and holds 0 rows, and ops_action_log holds 95 rows and has had one consumer. The useful work is one step upstream — surfacing program health on the trainer side, beside the Assign button — which is a UI feature, not a validator, and which any override record needs first in order to have a reader. If a record is ever wanted without that, the honest shape is a COUNT per warning code rather than a row per event: a warning overridden every time it fires is evidence the warning is wrong, which is the only question here worth acting on.',
  },
  {
    rule: 'matching a client experience level against their program',
    current:
      'Not possible against programs.level, which reads "All Levels" on all 69 programs. Checked instead against the shape of the week, in lib/program-match.ts.',
    findings: ['RES-002', 'RES-001'],
    alignment: 'supported',
    note:
      'MEASURED 6 Dec 2026. Section 11 asks for an experience-mismatch validator and programs.level is the obvious column for it. It is a constant: every one of the 68 seeded programs and the one custom program says "All Levels", so there is nothing to mismatch against and no threshold could ever fire. Days per week is the real signal and lib/program-match.ts already flags it, which is where the fix went instead of a new check. Two things worth knowing about how thin the ground is here. users.training_experience is recorded for 3 of 18 clients, because only the self-serve picker asks and the coach-assigned path never does — adding the question to that flow is a UI change. And the panel those flags live in resolves a template for 0 of 18 clients today: it reads the assessment at /studio/onboarding, which asks the right four questions and refuses to submit without them, and which no client has completed since it was rebuilt from seventeen questions to eight. onboarding_forms holds one row with zero keys. So the flags are correct and currently silent, and what stands between them and working is a client filling in a form, not a line of code.',
  },
  {
    rule: 'matching a client goal against their program goal',
    current: 'Not checked anywhere, and deliberately still not checked after measuring it.',
    findings: ['RES-005', 'RES-004', 'RES-015'],
    alignment: 'supported',
    note:
      'MEASURED 6 Dec 2026 and NOT BUILT, which is the finding. Section 11 asks for a goal-mismatch validator, and reading users.nutrition_goal through lib/goals.ts against programs.goal makes 14 of 28 live assignments disagree — almost all of them lose_fat clients on muscle programs. Building a warning on that would have told Anthony half his roster was misassigned, and it would have been wrong. RES-005 is explicit that fat loss is driven by a sustained caloric deficit; RES-004 and RES-015 both make muscle RETENTION the training priority in a deficit, which is what a hypertrophy program is for. A lose_fat client on a Build Muscle program is correct practice, not a mismatch. The vocabularies disagreeing is a fact about the vocabularies — lib/goals.ts says in its own header that the mapping is lossy — and not evidence about the assignment. Three more assignments cannot be compared at all because programs.goal is null on every custom program, which IS a defect and is fixed in this commit.',
  },
  {
    rule: 'lib/splits.ts hybrid tracks',
    current: 'Five of thirteen splits mix lifting with running, sprinting or conditioning.',
    findings: ['RES-009'],
    alignment: 'supported',
    note:
      'The interference effect is the standard objection to these tracks and RES-009 does not find it for this population: against resistance training alone, concurrent training matched it on strength, power AND hypertrophy while adding aerobic capacity (SMD 0.77). So a hybrid client is not quietly trading away their muscle. One thing to look at: the paper found no significant sequence effect but a trend favouring resistance BEFORE endurance, and hybrid_athletic puts sprints and jumps before the strength work. That is defensible, since speed work wants a fresh client and sprinting is not the endurance training the trend concerns, but it is the one place our ordering runs against the trend.',
  },
  {
    rule: 'lib/progression.ts has no periodization',
    current: 'Double progression with no training blocks, waves or planned intensity cycling.',
    findings: ['RES-011', 'RES-001'],
    alignment: 'supported',
    note:
      'See CONF-002, which is where the two sources disagree and where the disagreement resolves. The short version: the strength benefit RES-011 found is small, absent for hypertrophy, and in the undulating-versus-linear comparison it appeared only in trained participants and disappeared in untrained ones. AJM Fit’s clients are overwhelmingly new, which is the subgroup showing nothing. Not periodizing is a supported choice for the client base we have, and becomes questionable if that base changes.',
  },
  {
    rule: 'lib/nutrition-goals.ts deriveMacros fat targets',
    current: 'Fat is 27.5% of calories. Nothing else.',
    findings: ['RES-015', 'RES-017'],
    alignment: 'supported',
    note:
      'THE FLOOR WAS REMOVED ON 6 DEC 2026 AND THIS ENTRY IS THE REASON. Until then fat took the higher of 27.5% of calories and 0.3 g per pound of reference weight, and this entry said the percentage was sourced while the floor was "a floor behaving as a floor -- essential intake outranking a percentage band". That reading was wrong, and RES-017 is what shows it: the IOM sets total fat for adults to ND, not determined -- no EAR, no RDA, no Adequate Intake, no Tolerable Upper Intake Level. There is no essential intake for total fat for the floor to have been protecting. The essential requirement is linoleic acid plus alpha-linolenic acid, in grams, totalling 18.6 g/day for an adult man and 13.1 g/day for a woman, and the percentage alone clears that by 2.8x at the lowest target this file can produce (37 g of fat at the 1,200-calorie female floor). MEASURED BEFORE AND AFTER, through tools/ops/nutrition-recalc-report.mjs against the seven live clients who have a calculated target. TWO move because of this change and no others: Ramon Castillo from 78 g of fat to 76 and 203 g of carbohydrate to 207, and Priya Raman -- the only client the floor was really binding on -- from 49 g of fat to 43 and 86 g of carbohydrate to 99, out of a 31.5% fat share and toward, though not into, the carbohydrate band. Those two are also the only clients whose CALORIE target does not move, which is why the whole difference for them is attributable here. Stating it the other way round would be wrong and the first draft of this entry got it wrong: a recalculation today would move five other clients too, by 50 to 175 calories each, because their stored targets were computed from weights and activity levels that have since changed. That was already pending and has nothing to do with the fat floor. The report prints fat and carbohydrate only since 6 Dec 2026 -- before that it showed calories and protein, so this change would have been invisible in the one tool that exists to catch it. Fat now measures 27.3-27.8% of energy for every live client and for every synthetic case from 1,200 to 3,600 calories, inside both RES-015’s 15-30% and RES-017’s 20-35%. The three alarming numbers this entry used to carry -- 36% at 1500/200 lb, 41% at 1500/300, 49% at 1200/220 -- recompute to 27.6%, 27.6% and 27.8%. They were real, and they were produced by the rule that is now gone. WHAT DID NOT GET FIXED: both clients are still outside the AMDR on protein and carbohydrate, and removing a fat floor was never going to change that, because the binding constraint there is the calorie target. See CONF-003.',
  },
  {
    rule: 'lib/nutrition-goals.ts deriveMacros: no check on the macro split at all',
    current:
      'deriveMacros and calculateNutritionTargets now return outsideAmdr, listing any macro outside the IOM band.',
    findings: ['RES-017'],
    alignment: 'supported',
    note:
      'ADDED 6 DEC 2026, and it is the half of this change that will still matter in a year. The fat floor was one unsourced threshold; the general problem was that nothing compared a finished prescription against anything, so a split could drift outside every published band and no surface in the product would say so. The reason it stayed invisible is worth recording: CalculatedTargets.clamp holds ONE value, the first guardrail to bind, and the live case that most needed flagging hit the BMR floor first -- so the carbohydrate flag was suppressed on exactly the client whose carbohydrate was worst. outsideAmdr is a separate, additive field for that reason. It reports and changes nothing, per CONF-003. Measured on the day it shipped: empty for five of seven live clients, and ["protein","carb"] for the two discussed above.',
  },
  {
    rule: 'lib/nutrition-adjustment.ts diet_break at 12 weeks',
    current:
      'After 12 weeks in a deficit, raise calories 15% or to maintenance, whichever is lower, for a week or two.',
    findings: ['RES-012', 'RES-005'],
    alignment: 'supported',
    note:
      'Prescribing the break is supported, and the reason given to the client was the part to watch. RES-012 found body-composition outcomes EQUIVALENT between dieting straight through and dieting with breaks -- what differed was resting metabolic rate, which fell with continuous restriction and fell less with breaks. RES-005 independently reports no body-composition advantage to intermittent restriction. So the honest claim is that a break protects metabolic rate, not that it produces more fat loss. REWORDED 3 Dec 2026: the copy said it "makes the next block work better", which is arguable through the RMR mechanism and reads as a promise of faster progress. It now names the mechanism -- eating at maintenance keeps the metabolism from settling to the lower intake -- and tools/verify-evidence-alignment.ts asserts both the new wording and the absence of the old one. Still worth knowing RES-012 found the RMR benefit weaker in resistance-trained participants than in people with overweight or obesity.',
  },
  {
    rule: 'lib/progression.ts LAYOFF_DAYS and LONG_LAYOFF_DAYS',
    current: 'A layoff of 14 days cuts the next session 10%; 28 days cuts it 15%.',
    findings: ['RES-013'],
    alignment: 'above_evidence',
    note:
      'More cautious than the detraining evidence requires, and defensibly so. RES-013 found no significant loss of muscle SIZE even after 12-24 weeks away, which is six to twelve times longer than our 14-day trigger. But it measures size, in older adults, and nothing else. What a deload on a comeback session protects against is not atrophy: it is a client loading their old weight with weeks-stale technique and unprepared connective tissue. The paper cannot speak to that, so it does not license relaxing these numbers. It does say something useful for the client-facing copy: their muscle has not gone, and "it will come back faster than you think" is well founded.',
  },
  {
    rule: 'lib/food-log-quality.ts reconcile(): the 10% note and 25% warning thresholds',
    current:
      'A logged food whose stated calories differ from its own macros at 4/4/9 by more than 10% is noted, and by more than 25% is warned about. Neither number is corrected.',
    findings: ['RES-018'],
    alignment: 'supported',
    note:
      'ADDED 6 DEC 2026, along with the module. THE WARNING IS SOURCED AND THE NOTE IS NOT, and the distinction is the whole content of this entry. RES-018 bounds a US label asymmetrically: calories and fat may not be understated by more than 20% of the declared value, while naturally occurring protein and carbohydrate may not be overstated by more than 20%. Two figures on one label can therefore disagree with each other by around a fifth with nothing wrong, and past that labelling allowance stops explaining it — which is where the 25% comes from. WHAT THE CITATION DOES NOT COVER, stated because the inference is a step longer than it looks: the regulation bounds a label against the food in the packet, not a label’s calories against its own macros, and it covers packaged US food rather than a restaurant meal, a home-cooked dish or a model’s estimate of either — which between them are most of what AJM Fit’s clients log. It bounds the explanation, not the threshold. The 10% note is ours and nothing suggests it; it is set from the live distribution, where the median disagreement across 205 rows is 3.5% and p90 is 17.8%. MEASURED: 31 rows note, 14 warn. The worst states 450 calories against macros summing to 924. Splitting those 205 rows by whether the food name looks model-composed, the dish-style names average 26.1% off and everything else averages 6.9% — 3.8x — which is the measurement that justified recording provenance on the row at all.',
  },
  {
    rule: 'lib/nutrition-goals.ts LOW_CARB_GRAMS',
    current:
      '130 g of carbohydrate per day, below which the calculation reports a low_carb clamp and says the number came out low and Anthony will review it.',
    findings: ['RES-014', 'RES-016', 'RES-017'],
    alignment: 'supported',
    note:
      'PARTLY ADDRESSED 3 Dec 2026. deriveMacros now takes an optional weeklySetsPerMuscle, and when that is supplied and sits at or below LOW_CARB_SETS_PER_MUSCLE (10, from RES-014) the flag does not fire -- the review found carbohydrate intake unlikely to affect strength performance in a fed state below about that volume. The client-facing message was also wrong in a way worth naming: it asserted the target was "low for your training load" when the calculation cannot see the client’s training load at all, nothing in the nutrition path reading their program. It now says the number came out low and that whether it matters depends on their training, which Anthony will review. RECLASSIFIED 3 Dec 2026 from unsupported to below_evidence, because RES-016 finally gives a number to compare against: 2-5 g of carbohydrate per kg of bodyweight per day for a resistance-trained client in a deficit, adapted to activity. For an 80 kg client that is 160-400 g. So 100 g is not merely unsourced, it is well BELOW the bottom of the recommended band -- which means the flag is firing later than it arguably should, not spuriously. That is a more comfortable place to be than the earlier reading suggested. What is still ours: the flat gram count instead of a per-kilogram figure, and the fact that no caller supplies volume yet, so in practice the gram test still stands alone. A per-kg threshold is the obvious next shape. RAISED FROM 100 TO 130 AND RECLASSIFIED TO SUPPORTED, 6 Dec 2026. RES-017 gives the IOM carbohydrate RDA of 130 g/day for all adults, set from the brain’s glucose requirement -- the only macronutrient floor in the DRI tables that is a full RDA rather than an Adequate Intake, which makes it firmer than anything the sports literature offers here, since RES-016’s 2-5 g/kg is a performance range and not a floor for function. So the threshold is no longer ours at all. It is also the right SHAPE of number for this flag: a flat gram count was the weak part of the old figure, and a requirement set by an organ’s fuel demand rather than by bodyweight is correctly expressed as a flat gram count. Raising it changes no prescription -- the flag only reports -- and measured against the live roster it moves exactly one client into it, Priya Raman at 97 g, who is genuinely below the RDA. The per-kg idea is still the right next shape for the PERFORMANCE question, which is a different question from this one and should probably be a second, separate flag rather than a replacement for this threshold.',
  },
  {
    rule: 'lib/cues.ts coaching cues',
    current: 'Cues ask for full lockout and controlled depth, e.g. "Full lockout at the top", "Depth you can control with a flat back".',
    findings: ['RES-010', 'RES-001'],
    alignment: 'supported',
    note:
      'RES-010 is the clearest single result in this whole knowledge base: full range beat partial for strength (ES 0.56, p=0.004) and lower-limb hypertrophy (ES 0.88, p=0.027), and RES-001 independently asks for a complete range of motion. The cues already coach it. The qualifier in "depth you can control" is the right one rather than a hedge: the finding is about range a client owns, and nothing here supports pushing someone deeper than they can control.',
  },
  {
    rule: 'lib/nutrition-adjustment.ts, the whole engine: whether it has ever been applied to anybody',
    current:
      'The weekly review reads body_metrics, requires two weigh-ins in each of two fortnight windows, and proposes a calorie change. It is scheduled and it runs.',
    findings: ['RES-012', 'RES-016'],
    alignment: 'supported',
    note:
      'ADDED 7 DEC 2026, AND IT IS NOT A CLAIM ABOUT EVIDENCE. Every threshold in this engine is sourced and tools/verify-adjustment.ts covers all seven verdicts and all seven escalation codes; that suite has passed throughout. This entry records that none of it had reached a single client. The engine ran for real on Monday 30 November 2026 and wrote "8 reviewed, 0 proposed, 0 applied, 0 escalated" to cron_runs -- which reads as a clean pass over the roster and was in fact eight clients it could not evaluate. A dry run on 6 December gave the same reason for all eight: seven had no weigh-ins at all and the eighth had one per window where two are needed. The cause was in neither the engine nor the evidence. /api/nutrition/setup and /api/nutrition/update wrote the weight a client typed to users.current_weight and never to body_metrics, the table lib/body-metrics.ts says in its own header exists BECAUSE that scalar is overwritten on every update. Six of the seven clients with a weight on file had updated it, Anthony as recently as 5 December, and the engine could see none of it. Fixed by lib/weigh-ins.ts, called from both routes, with tools/verify-weigh-in-path.ts as the tripwire -- a source-level one, because a pure-function suite cannot tell you a route stopped calling it, which is exactly how this survived. NO BACKFILL IS POSSIBLE and that is the part to carry forward: one current_weight per client is a point, not a history, and dating it to manufacture two windows would be fabricating the measurements the engine reasons from. The engine therefore still proposes nothing until clients weigh in afresh, and the Monday run on 7 December will report "0 proposed" again for the same reason it did on 30 November. THE GENERAL LESSON, recorded because it is the third time this phase: a rule being correct, sourced and covered by a green suite says nothing about whether it is connected to anything.',
  },
]

/* ── What we looked for and did not find ───────────────────────────────── */

/**
 * Searched, and no finding resulted.
 *
 * This exists so the absence is a record rather than a silence. Without it the
 * next person cannot tell a topic nobody has examined from one that was
 * examined and came back empty, and they repeat the search. It also keeps an
 * honest answer available to "what does the evidence say about X" when the
 * answer is that we looked and could not establish it.
 *
 * The rule that matters: a gap is never filled from memory. A number recalled
 * rather than read is indistinguishable from a number invented, and for a
 * nutrition prescription that is not a risk worth taking to avoid an empty
 * row in a table.
 */
export interface Gap {
  topic: string
  /** The rule that would cite it, when there is one. */
  rule: string | null
  /** What was searched, so nobody repeats it. */
  searched: string
  /** What came back, and why it did not become a finding. */
  outcome: string
}

export const KNOWN_GAPS: Gap[] = [
  {
    topic: 'the essential-fat floor, specifically',
    rule: 'lib/nutrition-goals.ts deriveMacros: the 0.3 g/lb of reference weight floor -- REMOVED 6 Dec 2026',
    searched:
      'PubMed via E-utilities, 3 Dec 2026. First pass filtered to meta-analyses, systematic reviews and guidelines and found nothing usable. Second pass added the free-full-text filter, on the reasoning that a paywalled abstract with no figures is what blocked the first attempt: "minimum dietary fat intake essential fatty acid requirement adults", "low fat diet testosterone men", "acceptable macronutrient distribution range dietary reference intakes fat", "dietary fat intake athletes performance body composition review". RESOLVED 6 Dec 2026 by not searching PubMed. The third of those queries names the right document and returned nothing because the IOM Dietary Reference Intakes is a National Academies consensus report, not a journal article, and so is not indexed where it was being looked for. Read instead off the Food and Nutrition Board summary tables (NCBI Bookshelf NBK56068, tables 4 and 5) and the publisher record for DOI 10.17226/10490, both of which are free to read.',
    outcome:
      'CLOSED, AND THE ANSWER IS THAT THE THING DID NOT EXIST. RES-017 shows the IOM sets total fat for adults to "ND" -- not determined -- with no EAR, no RDA, no Adequate Intake and no Tolerable Upper Intake Level. There is no minimum for total fat in the DRI, so a 0.3 g/lb "essential intake" floor had no document behind it and could not be given one. The essential requirement is stated for the two fatty acids the body cannot synthesise -- linoleic acid at 17 g/day for men 19-50 and 12 for women, alpha-linolenic at 1.6 and 1.1 -- and 27.5% of calories clears the combined figure by 2.8x even at the 1,200-calorie female floor. The floor was therefore deleted rather than cited, and the ALIGNMENT entry above records what that did to the two live clients it was binding on. ONE LESSON WORTH MORE THAN THE FINDING: a gap that stays open for three days in a literature this well trodden is a sign the wrong index is being searched. The number was in a free public table the whole time.',
  },
  {
    topic: 'deloading within a training block',
    rule: 'lib/progression.ts cut_back: three consecutive declines triggers a 10% load cut',
    searched:
      'PubMed via E-utilities, 3 Dec 2026: "reduced training volume maintenance strength muscle" and "deload planned overreaching resistance training", filtered as above.',
    outcome:
      'Nothing usable. The only on-topic return was a 2013 paper on development, retention and decay of strength in elite rugby players (PMID 23529287), which is an elite athletic population and not transferable to this client base. RES-013 covers detraining -- stopping altogether -- which is a different question from a planned reduction inside a block. The cut_back rule stays unsourced.',
  },
  {
    topic: 'fibre, micronutrients and hydration',
    rule: null,
    searched:
      'Hydration only, incidentally: the leading return was the ACSM position stand on Exercise and Fluid Replacement (PMID 17277604), published 2007. Fibre and micronutrients have not been searched.',
    outcome:
      'Not pursued in this slice. The hydration stand is nineteen years old and would need checking for a current replacement before being cited. AJM Fit prescribes none of these three today, so nothing in the code is waiting on them -- they are brief topics without a corresponding rule, which makes them lower priority than a number already shipping to clients.',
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
/**
 * The one identifier that must be unique across the whole knowledge base.
 *
 * Two findings pointing at the same source is a real error -- it double-counts
 * one paper as two pieces of agreement -- and this is what makes it detectable
 * for every kind of source rather than only for papers. It used to be checked
 * by requiring every PMID to be distinct, which meant the two entries without
 * a PMID collided with each other on the empty string.
 */
export function citationKey(c: Citation): string {
  if (c.sourceType === 'journal') return `pmid:${c.pmid}`
  if (c.sourceType === 'report') return `doi:${c.doi}`
  // A regulation has neither, so the citation itself is the identifier.
  return `cfr:${c.title}`
}

export function formatCitation(c: Citation): string {
  const head = `${c.authors.split(',')[0]} et al. ${c.title}. ${c.journal}, ${c.published}.`
  // Only print an identifier that exists. Appending "doi:. PMID ." to a
  // regulation produced a citation that looked broken and, worse, passed a
  // check that asked whether the string contained the (empty) pmid.
  const bits: string[] = []
  if (c.doi) bits.push(`doi:${c.doi}`)
  if (c.pmid) bits.push(`PMID ${c.pmid}`)
  if (!c.doi && !c.pmid && c.accessed) bits.push(`read ${c.accessed}`)
  return bits.length ? `${head} ${bits.join('. ')}.` : head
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
