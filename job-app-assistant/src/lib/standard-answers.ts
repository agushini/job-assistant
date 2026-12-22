import type { FieldMapping } from "@/types/form-fields";
import type { StandardAnswers } from "@/types/profile";

// `satisfies` makes TypeScript reject a missing or misspelled key, so this list can't drift from the type
const KEYS = {
  workAuthorized: true,
  requiresSponsorship: true,
  over18: true,
  willingToRelocate: true,
  workArrangement: true,
  startDate: true,
  salaryExpectation: true,
  securityClearance: true,
  nonCompete: true,
} satisfies Record<keyof StandardAnswers, true>;

// Every place a screening answer may come from. Sent to the model as an enum, so it can't invent a source.
export const SCREENING_SOURCES = [...Object.keys(KEYS), "supplementalQa", "none"];

/**
 * Blanks any screening answer that doesn't cite something the candidate saved.
 * The model interprets the question's wording; this check stops it from guessing the answer.
 */
export function checkScreeningSource(
  mapping: FieldMapping,
  standardAnswers: StandardAnswers,
  hasSupplementalQa: boolean,
): FieldMapping {
  if (mapping.fieldCategory !== "screening") return mapping;

  const source = mapping.screeningSource;
  if (mapping.value && source === "supplementalQa" && hasSupplementalQa) {
    // Free-text notes take more interpretation than a saved answer, so they never get a "high" outline
    return { ...mapping, confidence: mapping.confidence === "high" ? "medium" : mapping.confidence };
  }

  const isStandardKey = source !== undefined && Object.hasOwn(KEYS, source);
  if (mapping.value && isStandardKey && standardAnswers[source as keyof StandardAnswers]?.trim()) {
    return mapping;
  }
  return { ...mapping, value: "", confidence: "low" };
}
