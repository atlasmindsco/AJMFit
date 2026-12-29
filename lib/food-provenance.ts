/**
 * Where a USDA food record's numbers actually came from.
 *
 * THE BUG THIS EXISTS FOR. app/api/food-search/route.ts set `verified: true`
 * on every result it returned -- a literal, not a judgment -- and
 * components/studio/FoodSearchSheet.tsx drew a green shield labelled
 * "Verified nutrition data" wherever that flag was set. So every result
 * carried it.
 *
 * Measured on 29 Dec 2026 against twelve real client queries, 300 results:
 * 123 were Branded, 162 SR Legacy, 15 Foundation. USDA's own documentation
 * describes those three very differently, and only one of them supports the
 * word "verified":
 *
 *   Foundation  "USDA: based on analytically derived values", and "All
 *               nutrient values in Foundation Foods are based on analyses
 *               conducted by USDA under NFNAP or provided by other USDA
 *               units or external organizations."
 *
 *   SR Legacy   "derived from analyses, imputations, and the published
 *               literature", and "released in April 2018, is the final
 *               release of this data type and will not be updated."
 *
 *   Branded     "Manufacturers: based on food label information".
 *               "Information in the GBFPD is received from a number of food
 *               industry data providers, and these organizations are
 *               therefore responsible for the data. USDA supports the GBFPD
 *               by standardizing the presentation of the data." And: "The
 *               food industry organizations who supply the data -- the data
 *               providers -- are responsible for descriptions, nutrient
 *               data, serving size, and ingredient information."
 *
 *   Survey      "USDA: compiled based on values from FDC data types", and
 *   (FNDDS)     "These data are derived from the Foundation Food and SR
 *               Legacy databases."
 *
 * Quotes read from fdc.nal.usda.gov/data-documentation,
 * .../Foundation_Foods_Documentation and .../GBFPD_Documentation on
 * 29 Dec 2026. They are USDA's words, not ours.
 *
 * A manufacturer's own label submission is perfectly usable -- it is what the
 * barcode scanner reads too, and the app already labels that "From the
 * product label". What it is not is verified by anyone. Putting the same
 * green tick on both told the client the two were equally checked, which is
 * the badge the brief forbids.
 *
 * Pure. Imports nothing, so a verifier can load it.
 */

export type FoodProvenance =
  /** USDA laboratory analysis. Foundation Foods. */
  | 'usda_analysed'
  /** USDA's reference data: analyses, imputations and published literature. SR Legacy. */
  | 'usda_reference'
  /** Compiled by USDA from its other datasets rather than measured. Survey/FNDDS. */
  | 'usda_derived'
  /** The manufacturer's own label, standardised but not checked by USDA. Branded. */
  | 'manufacturer'
  /**
   * Entered by a volunteer contributor, not by the manufacturer and not by
   * USDA. Open Food Facts, which is what a barcode scan reads. A step further
   * from the label than 'manufacturer': OFF's own pages describe it as "a
   * collaborative project with contributors from all around the world" who
   * "add products to the database", and say nothing anywhere about the
   * nutrition data being verified, checked or reviewed. Measured 29 Dec 2026
   * across 200 US products: 1 had been checked by a contributor.
   */
  | 'crowdsourced'
  /** A dataType we do not recognise. Never claim anything about it. */
  | 'unknown'

/**
 * USDA's dataType string, mapped to what it means about the numbers.
 *
 * Deliberately exhaustive about what it does NOT know: an unrecognised
 * dataType returns 'unknown' rather than falling into a trusted bucket,
 * because USDA adds data types (Experimental Foods exists now) and a default
 * that assumes the best is how a false badge gets back in.
 */
export function provenanceOf(dataType: string | null | undefined): FoodProvenance {
  const t = String(dataType ?? '').trim().toLowerCase()
  if (t === 'foundation' || t === 'foundation foods') return 'usda_analysed'
  if (t === 'sr legacy' || t === 'sr_legacy' || t === 'srlegacy') return 'usda_reference'
  if (t.startsWith('survey')) return 'usda_derived'
  if (t === 'branded' || t === 'branded foods') return 'manufacturer'
  return 'unknown'
}

/**
 * Whether a green "verified" mark is honest for this record.
 *
 * TRUE FOR TWO OF THE FIVE. Foundation is analysed; SR Legacy is USDA's own
 * reference data and carries its analyses. Branded is the manufacturer's
 * word, Survey is compiled from the other two rather than measured, and an
 * unrecognised type is unknown by definition.
 *
 * SR Legacy is the arguable one and it is included on purpose: USDA describes
 * it as derived from "analyses, imputations, and the published literature",
 * so some values in it ARE imputed. It is still USDA's reference dataset and
 * not a manufacturer's claim, which is the distinction a client needs. The
 * staleness is communicated in the label instead of by withholding the mark.
 */
export function isUsdaVerified(provenance: FoodProvenance): boolean {
  // 'crowdsourced' and 'manufacturer' both fall through to false. Neither
  // has been checked by USDA, which is the only thing this function claims.
  return provenance === 'usda_analysed' || provenance === 'usda_reference'
}

/**
 * What to tell the client, in their words.
 *
 * Each one says who produced the number, because that is the thing the
 * client cannot otherwise know. None of them says "verified" except where
 * USDA's own documentation uses the word analysis.
 */
export function provenanceLabel(provenance: FoodProvenance): string {
  switch (provenance) {
    case 'usda_analysed':
      return 'Measured in a USDA laboratory'
    case 'usda_reference':
      return 'USDA reference data, last updated 2018'
    case 'usda_derived':
      return 'Worked out by USDA from its other food data'
    case 'manufacturer':
      return "From the manufacturer's own label"
    case 'crowdsourced':
      return 'Entered by a volunteer, not checked by anyone'
    case 'unknown':
      return 'Source not recorded'
  }
}

/** A short mark for a cramped row, where the full label will not fit. */
export function provenanceShortLabel(provenance: FoodProvenance): string {
  switch (provenance) {
    case 'usda_analysed':
      return 'USDA lab'
    case 'usda_reference':
      return 'USDA 2018'
    case 'usda_derived':
      return 'USDA est.'
    case 'manufacturer':
      return 'Label'
    case 'crowdsourced':
      return 'Community'
    case 'unknown':
      return 'Unknown'
  }
}
