import type { eeoResponses } from "@/db/schema";

// The five EEO answers, typed from the schema so a renamed column breaks the build here
export type EeoAnswers = Pick<
  typeof eeoResponses.$inferSelect,
  "gender" | "raceEthnicity" | "hispanicLatino" | "veteranStatus" | "disabilityStatus"
>;
export type EeoQuestion = keyof EeoAnswers;

export type EeoOption = { value: string; label: string };

export const DECLINE: EeoOption = { value: "decline_to_answer", label: "Decline to answer" };

// Canonical values follow the US federal categories (EEO-1, VEVRAA veterans, Section 503 disability)
// that Greenhouse, Lever and Ashby forms use. Stored as stable keys, not labels, so the
// form filler can map one value onto each site's own wording.
export const EEO_QUESTIONS: Record<EeoQuestion, { label: string; options: EeoOption[] }> = {
  gender: {
    label: "Gender",
    options: [
      { value: "male", label: "Male" },
      { value: "female", label: "Female" },
      { value: "non_binary", label: "Non-binary" },
      DECLINE,
    ],
  },
  hispanicLatino: {
    label: "Hispanic or Latino?",
    options: [
      { value: "yes", label: "Yes" },
      { value: "no", label: "No" },
      DECLINE,
    ],
  },
  raceEthnicity: {
    label: "Race / ethnicity",
    options: [
      { value: "american_indian_alaska_native", label: "American Indian or Alaska Native" },
      { value: "asian", label: "Asian" },
      { value: "black_african_american", label: "Black or African American" },
      { value: "native_hawaiian_pacific_islander", label: "Native Hawaiian or Other Pacific Islander" },
      { value: "white", label: "White" },
      { value: "two_or_more", label: "Two or more races" },
      DECLINE,
    ],
  },
  veteranStatus: {
    label: "Veteran status",
    options: [
      { value: "protected_veteran", label: "I am a protected veteran" },
      { value: "not_protected_veteran", label: "I am not a protected veteran" },
      DECLINE,
    ],
  },
  disabilityStatus: {
    label: "Disability status",
    options: [
      { value: "yes", label: "Yes, I have a disability (or previously had one)" },
      { value: "no", label: "No, I do not have a disability" },
      DECLINE,
    ],
  },
};

// Object.keys returns string[]; the cast restores the narrower key type
export const EEO_QUESTION_KEYS = Object.keys(EEO_QUESTIONS) as EeoQuestion[];

export const EMPTY_EEO_ANSWERS: EeoAnswers = {
  gender: null,
  raceEthnicity: null,
  hispanicLatino: null,
  veteranStatus: null,
  disabilityStatus: null,
};

// Runtime check for PUT bodies: each answer must be null or one of its question's canonical values
export function isValidEeoAnswers(body: unknown): body is EeoAnswers {
  if (typeof body !== "object" || body === null) return false;
  const record = body as Record<string, unknown>;
  return EEO_QUESTION_KEYS.every((key) => {
    const value = record[key];
    return value === null || EEO_QUESTIONS[key].options.some((o) => o.value === value);
  });
}
