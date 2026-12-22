import type { FieldMapping, ScannedField } from "@/types/form-fields";
import type { StandardAnswers } from "@/types/profile";

export type StandardAnswerKey = keyof StandardAnswers;

type Rule = {
  key: StandardAnswerKey;
  matches: RegExp[]; // any one of these identifies the question
  excludes?: RegExp[]; // any one of these means it's a look-alike, so skip it
};

// Checked in order and the first hit wins, so sponsorship comes before authorization:
// "authorized to work ... without sponsorship?" is a sponsorship question.
const RULES: Rule[] = [
  {
    key: "requiresSponsorship",
    // Needs visa or "require/need" context: a bare "sponsor" also appears in "who sponsored your referral"
    matches: [
      /\b(visa|immigration|h-?1b|employment|work)\b.*\bsponsor/,
      /\bsponsor(ship)?\b.*\b(visa|immigration|h-?1b)\b/,
      /\b(require|need)\b.*\bsponsorship\b/,
    ],
    excludes: [
      // Asking about the past, not about what you'll need
      /\b(previous|past|former|prior)\b/,
      /\bhave you (ever )?been sponsored\b/,
      /\breferr/,
    ],
  },
  {
    key: "workAuthorized",
    matches: [
      /\b(legally|lawfully)? ?(authori[sz]ed|eligible|permitted)\b.*\bwork\b/,
      /\bwork (authori[sz]ation|permit)\b/,
      /\bright to work\b/,
    ],
    excludes: [
      // Anything mentioning sponsorship that the rule above passed on is a combined question: model's call
      /\bsponsor/,
      // "Eligible to work weekends?" is about schedule, not legal status
      /\b(weekends?|overtime|nights?|shifts?|holidays?|evenings?|hours|travel)\b/,
    ],
  },
  {
    key: "over18",
    matches: [/\b(18|eighteen)\b.*\b(years|yrs|age|older)\b/, /\b(at least|over) (18|eighteen)\b/, /\blegal (working )?age\b/],
  },
  {
    key: "willingToRelocate",
    matches: [/\brelocat/],
    // Relocation assistance is a per-company benefit, not the candidate's standing answer
    excludes: [/\b(assistance|package|support|reimburs|stipend)/],
  },
  {
    key: "workArrangement",
    matches: [
      /\bwork (arrangement|model|setting|style|environment) preference/,
      /\bprefer(red|ence)?\b.*\b(work (arrangement|model|setting|style)|remote|hybrid|on-?site|in-office)\b/,
    ],
  },
  {
    key: "startDate",
    // Only questions that ask for a date or period. No bare "start date" (education and work-history rows),
    // and no "Are you available to begin within 30 days?", which wants Yes/No, not "2 weeks"
    matches: [
      /\b(earliest|desired|anticipated|available|preferred)\b.*\bstart(ing)? date\b/,
      /\bwhen (can|could|would) you (start|begin)\b/,
      /\bnotice period\b/,
    ],
    excludes: [/\b(month|year)\b/, /^(are|can|could|would|will|do) you\b/],
  },
  {
    key: "salaryExpectation",
    matches: [/\b(desired|expected|expectations?|target)\b.*\b(salary|compensation|pay)\b/, /\bsalary (expectation|requirement|range)/],
    // Salary history is a different question, and banned in many US states
    excludes: [/\b(current|previous|past|prior|history)\b/],
  },
  {
    key: "securityClearance",
    // Anchored on the kind of clearance: "medical clearance" or "background clearance" is a different question
    matches: [/\b(security|secret|ts\/sci|government|federal|dod|public trust) clearance\b/, /\bclearance level\b/],
    // "Can you obtain one?" isn't "do you hold one?"
    excludes: [/\b(obtain|eligible|willing|able to get)\b/],
  },
  {
    key: "nonCompete",
    matches: [/\bnon-?compete\b/, /\bnon-?solicit/, /\brestrictive covenant/],
  },
];

// Legal attestations are statements the candidate makes, so they stay a human click (#21 out of scope)
const ATTESTATION = /\b(i certify|i attest|i agree|i acknowledge|i understand|i confirm)\b/;

// A question asked in the negative wants the opposite of the stored answer: "Are you UNDER 18?",
// "authorized WITHOUT sponsorship?". A blind copy would invert the truth, so the model handles these.
const NEGATED = /\b(not|never|unwilling|unable|under|younger|below|without|free (of|from))\b/;

// Names a question might use for a country. Only countries worth telling apart are listed;
// a country not on this list can't trigger the "different country" guard.
const COUNTRY_ALIASES: Record<string, string[]> = {
  "united states": ["united states", "u.s.", "us", "usa", "u.s.a.", "america"],
  canada: ["canada"],
  "united kingdom": ["united kingdom", "uk", "u.k.", "britain", "england"],
  "european union": ["european union", "eu", "e.u."],
  australia: ["australia"],
  india: ["india"],
  germany: ["germany"],
  mexico: ["mexico"],
};

function canonicalCountry(name: string | null | undefined): string | null {
  const lower = name?.trim().toLowerCase();
  if (!lower) return null;
  for (const [canonical, aliases] of Object.entries(COUNTRY_ALIASES)) {
    if (aliases.includes(lower)) return canonical;
  }
  return lower;
}

// Countries a question names, matched as whole words so "us" in "tell us" needs care (see below)
function countriesNamed(question: string): string[] {
  const found = new Set<string>();
  for (const [canonical, aliases] of Object.entries(COUNTRY_ALIASES)) {
    for (const alias of aliases) {
      // Bare "us" is too common a word; only count it as a country after "in"/"the"
      const pattern =
        alias === "us"
          ? /\b(in|the) us\b/
          : new RegExp(`(?<![a-z])${alias.replace(/\./g, "\\.")}(?![a-z])`);
      if (pattern.test(question)) found.add(canonical);
    }
  }
  return [...found];
}

// Same order of checks as pickBestOption() in chrome-extension/content.js, so a value that
// passes here will be clicked there; a value that fails would be a "high" outline on a blank field.
function fitsOptions(field: ScannedField, value: string): boolean {
  if (!field.options) return true; // free text, or a long dropdown matched by the extension
  const target = value.trim().toLowerCase();
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const startsWithWord = new RegExp(`^${escaped}(?![a-z0-9])`);
  return field.options.some((o) => {
    const text = o.trim().toLowerCase();
    return text === target || startsWithWord.test(text);
  });
}

function questionText(field: ScannedField): string {
  return (field.associatedLabel || field.nearbyText || field.ariaLabel || "").toLowerCase().replace(/\s+/g, " ");
}

/**
 * The standard question this field asks, or null if it doesn't clearly ask one.
 * Null is the safe answer: the field then goes to the model, which also sees the stored answers.
 */
export function matchStandardQuestion(field: ScannedField, profileCountry: string | null): StandardAnswerKey | null {
  const question = questionText(field);
  if (!question || ATTESTATION.test(question) || NEGATED.test(question)) return null;

  const rule = RULES.find(
    (r) => r.matches.some((re) => re.test(question)) && !r.excludes?.some((re) => re.test(question)),
  );
  if (!rule) return null;

  // A stored answer about one country says nothing about another
  if (rule.key === "workAuthorized" || rule.key === "requiresSponsorship") {
    const home = canonicalCountry(profileCountry);
    const named = countriesNamed(question);
    if (named.length > 0 && (!home || named.some((c) => c !== home))) return null;
    // A place the alias list doesn't know ("Ireland", "the country where this role is based") can't be
    // assumed to be home. Only a question naming no place at all is taken to mean the home country.
    const place = question.match(/\b(?:work|employment|employed) in (?:the )?([a-z.' ]+?)(?:\?|,|$| without| for| on| at)/)?.[1];
    if (place && canonicalCountry(place) !== home) return null;
  }

  // A date picker needs a real date, not "2 weeks"
  if (rule.key === "startDate" && field.type === "date") return null;

  return rule.key;
}

/**
 * Answers standard questions straight from the profile. Returns those answers plus the
 * fields left over, which are the only ones that should be sent to a model.
 */
export function answerStandardQuestions(
  fields: ScannedField[],
  answers: StandardAnswers,
  profileCountry: string | null,
): { mappings: FieldMapping[]; remaining: ScannedField[] } {
  const mappings: FieldMapping[] = [];
  const remaining: ScannedField[] = [];

  for (const field of fields) {
    const key = matchStandardQuestion(field, profileCountry);
    const stored = key ? answers[key]?.trim() : undefined;

    if (!key || (stored && !fitsOptions(field, stored))) {
      // A stored answer that fits none of the options ("Yes" vs "US Citizen / Green card / H-1B")
      // needs judgement, so the model gets it, with the stored answer in its context
      remaining.push(field);
      continue;
    }

    // Stored: it's the candidate's own answer, not an inference. Not stored: blank and low, like EEO,
    // because guessing here can put a false statement on the application.
    mappings.push({
      fieldIndex: field.index,
      value: stored ?? "",
      confidence: stored ? "high" : "low",
      fieldCategory: "factual",
      source: "standard_answers",
    });
  }

  return { mappings, remaining };
}
