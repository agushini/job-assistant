// Mirrors the object built in scanAndReportFieldsOnce() in chrome-extension/content.js.
// The extension is plain JS, so keep this in step by hand when that object changes.
export type ScannedField = {
  index: number;
  tag: string;
  type: string | null;
  name: string | null;
  id: string | null;
  placeholder: string | null;
  ariaLabel: string | null;
  associatedLabel: string | null;
  nearbyText: string | null;
  groupContext: { legend: string | null; otherLabels: string[] } | null;
  options: string[] | null;
  optionCount: number | null;
  // True for a checkbox group, where the value may name several options joined by " | "
  multiSelect: boolean;
  isLikelyEeo: boolean;
};

export type FieldCategory = "factual" | "subjective_rating" | "open_ended" | "eeo";

export type FieldMapping = {
  fieldIndex: number;
  value: string;
  confidence: "high" | "medium" | "low";
  fieldCategory: FieldCategory;
  // Set when the value came from the profile's stored answers, not a model
  source?: "standard_answers";
  // Set by the model when it answered from standardAnswers: a phrasing the regex rules missed
  standardAnswerKey?: string;
};

export type GeneratedAnswer = {
  fieldIndex: number;
  value: string;
};
