import type { FieldMapping } from "@/types/form-fields";
import type { StandardAnswers } from "@/types/profile";

// `satisfies` makes TypeScript reject a missing or misspelled key, so this list can't drift from the type
const TOPICS = {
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

// Sent to the model as enums, so it can't invent a topic or a source
export const SCREENING_TOPICS = Object.keys(TOPICS);
export const SCREENING_SOURCES = ["standardAnswers", "supplementalQa", "profile", "none"];

// Resumes hint at these without settling them (a US degree isn't work authorization), so a guess
// here would be a false legal statement. Only the candidate's own saved answers count.
const SAVED_ANSWERS_ONLY = new Set(["workAuthorized", "requiresSponsorship", "over18"]);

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

  const { value, screeningTopic: topic, screeningSource: source } = mapping;
  const isKnownTopic = topic !== undefined && Object.hasOwn(TOPICS, topic);

  if (value && isKnownTopic) {
    if (source === "standardAnswers" && standardAnswers[topic as keyof StandardAnswers]?.trim()) {
      return mapping;
    }
    const isAllowed =
      (source === "supplementalQa" && hasSupplementalQa) ||
      (source === "profile" && !SAVED_ANSWERS_ONLY.has(topic));
    if (isAllowed) {
      // These take more interpretation than a saved answer, so they never get a "high" outline
      return { ...mapping, confidence: mapping.confidence === "high" ? "medium" : mapping.confidence };
    }
  }
  return { ...mapping, value: "", confidence: "low" };
}
