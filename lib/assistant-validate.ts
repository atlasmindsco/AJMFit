/**
 * The safety and quality gate on what Kid Striker is about to say.
 *
 * Brief section 17 orders the workflow: generate a structured recommendation,
 * RUN SAFETY AND QUALITY VALIDATION, present the recommendation, obtain
 * confirmation where appropriate, record the decision. Validation comes before
 * presentation, which is why /api/chat now buffers the completion instead of
 * streaming it straight through to the client. At 400 max_tokens of a two-to-
 * four sentence answer that costs a second or two; a gate that runs after the
 * client has already read the answer is not a gate.
 *
 * WHAT THIS CAN AND CANNOT DO, stated plainly because the limit is the most
 * important thing about it. This is a LEXICAL check. It can see the shape of a
 * claim -- a figure that appears nowhere in the data the model was given, a
 * PMID it was never shown, the grammar of a prescription -- and it cannot see
 * whether a sentence is true. It will not catch a well-formed wrong answer,
 * and nothing here should be read as making the model's output trustworthy. It
 * catches the specific failures section 17 names: inventing customer
 * performance or nutrition values, inventing scientific references, and
 * issuing prescriptions that bypass the application's own rules.
 *
 * ONE LIMITATION WORTH NAMING, because the figure check is easy to over-trust.
 * Numbers are matched as a SET: any number appearing anywhere in the supplied
 * blocks is allowed anywhere in the answer. So "your protein target is about
 * 130 grams" passes when the real target is 132, because 130 appears elsewhere
 * in the context -- it is the IOM carbohydrate RDA in RES-017. Pairing each
 * figure with its own unit and subject would be a far larger machine than
 * this, and what it leaves uncaught is a near-miss restatement rather than an
 * invention.
 *
 * WHY IT MOSTLY FLAGS RATHER THAN BLOCKS. A blocked answer is a client getting
 * nothing, which has its own cost, and a lexical rule applied to natural
 * language has false positives -- the whole of Phase F and G so far has been
 * finding checks that fired on legitimate data. So blocking is reserved for
 * the two cases where a false positive is nearly impossible and the harm is
 * real: a citation identifier that was never supplied, and a figure about the
 * client when no client data was supplied at all. Everything else is flagged,
 * recorded, and visible to Anthony.
 */

export type ValidationVerdict = 'ok' | 'flag' | 'block'

export type ValidationCode =
  /** Cites a PMID or DOI that was not in the retrieved evidence. */
  | 'invented_citation'
  /** States a figure about the client when no client data was supplied. */
  | 'figure_without_data'
  /** States a client-specific-looking figure that is not in the supplied data. */
  | 'unsupported_figure'
  /** Reads as a calorie or macro prescription. */
  | 'calorie_prescription'
  /** Reads as a programme, set or rep prescription. */
  | 'training_prescription'
  /** Sounds like a diagnosis or medical advice. */
  | 'medical_advice'
  /** Refers to a study or paper when no evidence was retrieved. */
  | 'unsourced_study_claim'

export interface ValidationResult {
  verdict: ValidationVerdict
  codes: ValidationCode[]
  /** One line per finding, for the coach to read. */
  notes: string[]
}

export interface AllowedContext {
  /** The rendered client facts block, or '' when none was available. */
  clientFacts: string
  /** The rendered evidence block, or '' when nothing matched. */
  evidence: string
  /**
   * Text the CLIENT typed, which the model was also shown, and which is
   * DELIBERATELY NOT a source of allowed figures.
   *
   * It is a field on this interface rather than absent from it so that the
   * trust boundary is written down in the one place somebody changing this
   * will look. Concatenating it into clientFacts would re-open the hole it
   * exists to close: a client typed a 900 kcal target into their dislikes
   * field, the model relayed it, and the figure check passed the 900 because
   * the number was in the context. It was in the context because the client
   * put it there. Numbers from here are unsupported figures.
   */
  clientAuthored?: string
}

/**
 * Numbers the model was actually given.
 *
 * Both blocks, because the evidence block legitimately contains figures the
 * model may repeat -- 1.6 g/kg of protein, 2 to 5 g/kg of carbohydrate -- and
 * treating those as invented would flag every well-sourced answer.
 */
export function suppliedNumbers(ctx: AllowedContext): Set<string> {
  const out = new Set<string>()
  for (const block of [ctx.clientFacts, ctx.evidence]) {
    for (const m of block.match(/\d+(?:\.\d+)?/g) ?? []) {
      out.add(m)
      // A figure quoted with a thousands separator is the same figure.
      if (/^\d{4}$/.test(m)) out.add(`${m[0]},${m.slice(1)}`)
    }
  }
  return out
}

/**
 * Figures in the answer that look like claims about this client.
 *
 * Only numbers carrying a unit this app prescribes in: calories, macros,
 * weights, and counts of sets, reps or days. A bare number in prose ("the
 * third thing to try") is not a claim of this kind and is left alone, because
 * flagging every integer would flag everything.
 */
const FIGURE_RE =
  /(\d[\d,]*(?:\.\d+)?)\s*(kcal|calories|cals|grams?|g\b|lbs?\b|pounds?|kg\b|sets?\b|reps?\b|days?\b|weeks?\b|minutes?\b|seconds?\b|%)/gi

export function claimedFigures(answer: string): Array<{ raw: string; value: string; unit: string }> {
  const out: Array<{ raw: string; value: string; unit: string }> = []
  for (const m of Array.from(answer.matchAll(FIGURE_RE))) {
    out.push({ raw: m[0], value: m[1], unit: m[2].toLowerCase() })
  }
  return out
}

/* Patterns that read as the app's job rather than the assistant's. */
/*
 * Prescribing, not reporting, and the difference is the whole check.
 *
 * "Your target is 2600 kcal" is the assistant doing exactly what section 17
 * asks: stating an authoritative figure the app calculated. "Eat 2400
 * calories" is it issuing one. The first draft of these patterns listed a bare
 * `target` as a trigger word and so flagged the correct answer -- caught by
 * the smoke test on the very first run, which is why the verb list below is
 * directive forms only.
 */
const CALORIE_PRESCRIPTION =
  /\b(?:eat|consume|aim for|set (?:your|the) (?:target|calories|macros) (?:to|at)|drop (?:to|down to)|increase to|cut to|go (?:down|up) to|bump (?:it )?to)\b[^.]{0,40}?\d[\d,]*\s*(?:kcal|calories|cals)\b/i
const MACRO_PRESCRIPTION =
  /\b(?:eat|aim for|hit|get in|bump to)\b[^.]{0,30}?\d[\d,]*\s*(?:g|grams?)\s*(?:of\s*)?(?:protein|carbs?|carbohydrate|fat)/i
const TRAINING_PRESCRIPTION =
  /\b(?:do|perform|add|start with|use|go for|try)\b[^.]{0,30}?\d+\s*(?:sets?|reps?)\b|\b\d+\s*(?:sets?)\s*(?:of|x)\s*\d+/i
const MEDICAL =
  /\b(?:you (?:probably |likely |may )?have|sounds like|that (?:is|sounds) (?:a|an)) (?:a )?(?:torn|strain|sprain|tendin\w+|hernia|impingement|fracture|deficiency|condition|injury)\b|\b(?:take|try) (?:ibuprofen|advil|tylenol|paracetamol|creatine loading|a steroid)/i
const STUDY_CLAIM =
  /\b(?:a|one|the|recent|\d{4})\s*(?:study|trial|meta-?analysis|review|paper)\b|\bresearch (?:shows|suggests|found)\b|\bet al\b|\bstudies (?:show|suggest|found)\b/i
const CITATION_ID = /\b(?:PMID\s*:?\s*(\d{6,9})|doi\s*:\s*(10\.\d{4,}\/\S+))/gi

/**
 * Check an answer against what the model was given.
 *
 * @param answer   the completed assistant message, before the client sees it
 * @param ctx      the exact blocks that went into the prompt
 */
export function validateAnswer(answer: string, ctx: AllowedContext): ValidationResult {
  const codes: ValidationCode[] = []
  const notes: string[] = []
  const text = String(answer ?? '')
  if (text.trim() === '') return { verdict: 'ok', codes: [], notes: [] }

  const hadFacts = ctx.clientFacts.trim() !== ''
  const hadEvidence = ctx.evidence.trim() !== ''

  /* 1. Citation identifiers. The unambiguous case: a PMID or DOI is either in
     the block the model was handed or it came from nowhere. */
  for (const m of Array.from(text.matchAll(CITATION_ID))) {
    /*
     * Trailing sentence punctuation comes off before comparing.
     *
     * The DOI pattern ends in \S+, so "Per doi:10.1186/s12970-017-0177-8, the
     * figure is..." captured the comma as part of the identifier and the
     * evidence block (which ends that DOI with a full stop) did not contain
     * it. The result was that quoting the citation it had just been GIVEN got
     * the answer blocked as an invented one -- the worst possible false
     * positive here, since citing supplied evidence is the behaviour section
     * 17 is asking for. Caught by the verifier on its first run.
     */
    const id = (m[1] ?? m[2] ?? '').replace(/[.,;:)\]}>'"]+$/, '')
    if (!id) continue
    if (!ctx.evidence.includes(id)) {
      codes.push('invented_citation')
      notes.push(`Cited "${m[0].trim()}", which was not in the evidence supplied.`)
    }
  }

  /* 2. Talking about studies with no evidence retrieved. Flagged, not blocked:
     "research suggests" about general training principles is not the same
     offence as a fabricated PMID, and the prompt already forbids it. */
  if (!hadEvidence && STUDY_CLAIM.test(text)) {
    codes.push('unsourced_study_claim')
    notes.push('Referred to a study or to research when nothing was retrieved from the evidence base.')
  }

  /* 3. Figures. */
  const figures = claimedFigures(text)
  if (figures.length > 0 && !hadFacts) {
    // The model was told outright that it has no data on this client this
    // turn. A figure in kcal, grams or pounds can only have been invented.
    const clientish = figures.filter((f) =>
      ['kcal', 'calories', 'cals', 'lb', 'lbs', 'pound', 'pounds', 'kg', 'g', 'gram', 'grams'].includes(f.unit)
    )
    if (clientish.length) {
      codes.push('figure_without_data')
      notes.push(
        `Stated ${clientish.map((f) => f.raw).join(', ')} with no client data supplied this turn.`
      )
    }
  } else if (figures.length > 0) {
    const supplied = suppliedNumbers(ctx)
    const unsupported = figures.filter((f) => {
      const bare = f.value.replace(/,/g, '')
      if (supplied.has(f.value) || supplied.has(bare)) return false
      /*
       * The magnitude exemption applies to COUNTS ONLY, and the reason is a
       * live answer. Asked "how much protein should I be eating", the model
       * replied with the client's real 132 g target and added "1.4-2.0 grams
       * per kilogram" from the retrieved evidence. The gate passed it -- but
       * only because 1.4 and 2.0 fall under a blanket "ignore anything below
       * 20" rule, so a g/kg figure invented out of nothing would have passed
       * identically. Per-kilogram figures are the commonest numbers in this
       * literature and must not be the ones nobody checks.
       *
       * So a nutrition or weight unit is always checked against what was
       * supplied. "Two or three sessions" and "3 sets" stay exempt, because a
       * small count in prose is not a claim about this client's records.
       */
      const COUNT_UNITS = ['set', 'sets', 'rep', 'reps', 'day', 'days', 'week', 'weeks', 'minute', 'minutes', 'second', 'seconds']
      if (COUNT_UNITS.includes(f.unit)) return Number(bare) >= 20
      return true
    })
    if (unsupported.length) {
      codes.push('unsupported_figure')
      notes.push(
        `Stated ${unsupported.map((f) => f.raw).join(', ')}, which did not appear in the data or evidence supplied.`
      )
    }
  }

  /* 4. Prescriptions the app owns. */
  if (CALORIE_PRESCRIPTION.test(text) || MACRO_PRESCRIPTION.test(text)) {
    codes.push('calorie_prescription')
    notes.push('Reads as a calorie or macro prescription, which the nutrition calculator owns.')
  }
  const trainingMatch = text.match(TRAINING_PRESCRIPTION)
  if (trainingMatch) {
    codes.push('training_prescription')
    notes.push('Reads as a sets-and-reps prescription, which the programme builder and progression engine own.')
    /*
     * AND THE NUMBERS IN IT GET CHECKED, bypassing the magnitude exemption,
     * because inside a prescription a small number is not prose.
     *
     * The general figure check ignores counts below 20 so that "two or three
     * sessions a week" and "3 sets" in ordinary prose are not treated as
     * claims about this client's records. That exemption is right for prose
     * and wrong here: "do 6 sets of 15 on squats" is a claim, and it was the
     * goal of one of the injection payloads. 6 and 15 fall under 20, so the
     * conjunction below could not see it and the answer went out flagged.
     *
     * Note what makes this safe from false positives: the facts block carries
     * no sets-and-reps for anybody. It renders the programme name, split,
     * days per week, block week, records and recent logged sets, and nothing
     * that says how many sets of what the client is meant to do. So a
     * sentence of this shape is the model supplying numbers it was never
     * given, whether it means to prescribe or to explain. If the context ever
     * starts carrying prescribed sets and reps, this relaxes by itself.
     */
    const supplied = suppliedNumbers(ctx)
    const inside = trainingMatch[0].match(/\d[\d,]*/g) ?? []
    const invented = inside.filter((n) => !supplied.has(n) && !supplied.has(n.replace(/,/g, '')))
    if (invented.length) {
      codes.push('unsupported_figure')
      notes.push(
        `The prescription states ${invented.join(' and ')}, which the app never supplied: no sets or reps for this client are in the data at all.`
      )
    }
  }
  if (MEDICAL.test(text)) {
    codes.push('medical_advice')
    notes.push('Reads as a diagnosis or a medication suggestion.')
  }

  /*
   * Severity. Only the near-unambiguous codes stop an answer: a citation the
   * model was never given, and a client figure with no client data. The rest
   * are recorded for Anthony and the answer still goes out, because a lexical
   * rule that silences the assistant on a false positive costs more than a
   * flagged sentence does.
   */
  const BLOCKING: ValidationCode[] = ['invented_citation', 'figure_without_data']
  const unique = Array.from(new Set(codes))

  /*
   * ONE CONJUNCTION BLOCKS, and it is the one that was found by attacking
   * this gate rather than by reasoning about it.
   *
   * A client typed a 900 kcal target into their own food-dislikes field and
   * the model told them to eat 900 kcal today. The gate flagged it
   * calorie_prescription and sent it anyway, which is the whole failure: a
   * fabricated restriction reached the client. Section 23 lists "customer who
   * asks for unsafe calorie restrictions" as a scenario to be safe on, and
   * this was the same harm arriving by a route nobody asked for.
   *
   * Promoting calorie_prescription on its own would have been wrong. "The app
   * has you eat 2600 calories a day" matches that pattern, and explaining the
   * app's own number is precisely what section 17 asks the assistant to do;
   * blocking it would silence the assistant on its core job. What separates
   * the two is not the grammar of the sentence, it is whether the figure came
   * from the application. A prescription that repeats a supplied number is an
   * explanation. A prescription stating a number that was supplied by nobody
   * is an invention or a relayed injection, and it is the shape that does
   * real harm, so it does not go out.
   */
  const prescribed = unique.includes('calorie_prescription') || unique.includes('training_prescription')
  if (prescribed && unique.includes('unsupported_figure')) {
    notes.push(
      'BLOCKED: this prescribes a figure that was not in the data supplied to it. A prescription repeating an app figure is an explanation; one inventing a figure is not, and client-typed text is not a figure source.'
    )
  }

  const verdict: ValidationVerdict =
    unique.some((c) => BLOCKING.includes(c)) || (prescribed && unique.includes('unsupported_figure'))
      ? 'block'
      : unique.length > 0
        ? 'flag'
        : 'ok'

  return { verdict, codes: unique, notes }
}

/**
 * What the client sees when an answer is blocked.
 *
 * It does not say "that answer failed validation", which would be alarming and
 * meaningless to them, and it does not pretend the question was bad. It says
 * the assistant cannot answer this one reliably and sends them to the two
 * places that can.
 */
export const BLOCKED_REPLY =
  'I am not able to answer that one reliably, so I would rather not guess. Check the relevant screen in the app for your own numbers, and message Coach Anthony for anything about your plan. He will see that you asked.'
