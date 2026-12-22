import { NextRequest, NextResponse } from "next/server";
import { db, TEST_USER_ID } from "@/db";
import {
  profiles,
  workExperiences,
  education,
  certificationsAwards,
  supplementalQa,
} from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import Anthropic from "@anthropic-ai/sdk";
import {
  ApiError,
  FunctionCallingConfigMode,
  GoogleGenAI,
  type FunctionDeclaration,
} from "@google/genai";
import { logAnthropicUsage, logGeminiUsage } from "@/lib/llm-usage";
import { checkScreeningSource, SCREENING_SOURCES, SCREENING_TOPICS } from "@/lib/standard-answers";
import type { FieldMapping, ScannedField } from "@/types/form-fields";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const googleGenAi = new GoogleGenAI({
  apiKey: process.env.GOOGLEGENAI_API_KEY,
});

// Standard JSON Schema (Lowercase types for standard compatibility)
const mappingParameters = {
  type: "object",
  properties: {
    mappings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          fieldIndex: {
            type: "number",
            description: "The index of the field being mapped",
          },
          value: {
            type: "string",
            description:
              "The value to fill into this field, or empty string if no confident match exists",
          },
          confidence: {
            type: "string",
            description:
              '"high", "medium", or "low" — how confident this mapping is',
          },
          fieldCategory: {
            type: "string",
            enum: ["factual", "subjective_rating", "open_ended", "eeo", "screening"],
            description:
              'factual = answered by facts anywhere in the profile (name, dates, schools, "Do you have a bachelor\'s degree?"). subjective_rating = self-assessment scale (e.g. "rate your familiarity 1-5"). open_ended = free-text question needing a real written answer (e.g. "why do you want to work here"). eeo = demographic self-ID field. screening = only the topics listed under screeningTopic.',
          },
          screeningTopic: {
            type: "string",
            enum: SCREENING_TOPICS,
            description: 'Required when fieldCategory is "screening", omit otherwise: what the question asks about.',
          },
          screeningSource: {
            type: "string",
            enum: SCREENING_SOURCES,
            description:
              'Required when fieldCategory is "screening", omit otherwise: where the value came from. "profile" = any other profile section, such as work experience. "none" = nothing answers it.',
          },
        },
        required: ["fieldIndex", "value", "confidence", "fieldCategory"],
      },
    },
  },
  required: ["mappings"],
};

// Claude schema adapter
const anthropicMappingSchema: Anthropic.Tool = {
  name: "map_fields",
  description: "Map form fields to profile data values",
  input_schema: mappingParameters as Anthropic.Tool.InputSchema,
};

// Gemini schema adapter: parametersJsonSchema takes plain JSON Schema, so one schema serves both providers
const geminiMappingSchema: FunctionDeclaration = {
  name: "map_fields",
  description: "Map form fields to profile data values",
  parametersJsonSchema: mappingParameters,
};

// Free-tier models, tried in order; each has its own capacity and quota. Flash-Lite goes first:
// mapping is mostly lookups, and with no thinking step it answered in ~2s while Flash took 53s+.
const GEMINI_MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash"];
const GEMINI_RETRY_DELAY_MS = 1500;
// Generous on purpose: only catches truly hung calls, never a slow-but-working one (Flash has taken 53s)
const GEMINI_CALL_TIMEOUT_MS = 60_000;

async function callGemini(model: string, promptText: string) {
  const response = await googleGenAi.models.generateContent({
    model,
    contents: promptText,
    config: {
      abortSignal: AbortSignal.timeout(GEMINI_CALL_TIMEOUT_MS),
      maxOutputTokens: 4000,
      tools: [{ functionDeclarations: [geminiMappingSchema] }],
      toolConfig: {
        functionCallingConfig: {
          mode: FunctionCallingConfigMode.ANY,
          allowedFunctionNames: ["map_fields"],
        },
      },
    },
  });

  // Log before validating: a malformed reply is still a billed call
  logGeminiUsage("map-fields", model, response);

  // Throwing on a missing array lets the chain try the next model instead of returning nothing
  const args = response.functionCalls?.[0]?.args as { mappings?: unknown } | undefined;
  if (!Array.isArray(args?.mappings)) {
    throw new Error(`${model} did not return a mappings array.`);
  }
  return { mappings: args.mappings as FieldMapping[] };
}

// Returns null only when every Gemini model has failed.
async function mapWithGemini(promptText: string) {
  for (const [i, model] of GEMINI_MODELS.entries()) {
    const next = GEMINI_MODELS[i + 1] ? `trying ${GEMINI_MODELS[i + 1]}` : "no Gemini models left";

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        return { result: await callGemini(model, promptText), model };
      } catch (error) {
        const status = error instanceof ApiError ? error.status : undefined;
        // 5xx (demand spike) and 429 (often a per-minute limit) usually clear within seconds, so retry once.
        // Anything else (timeout, bad reply, 404) won't fix itself, so move on.
        const isTransient = status !== undefined && (status >= 500 || status === 429);

        if (isTransient && attempt === 1) {
          console.warn(`${model} returned ${status}, retrying once`);
          await new Promise((resolve) => setTimeout(resolve, GEMINI_RETRY_DELAY_MS));
          continue;
        }
        if (status === 404 || status === 400) {
          // Usually a wrong or retired model id, which would silently disable this backup
          console.error(`${model} returned ${status}; check the model id in GEMINI_MODELS. ${next}`, error);
        } else if (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) {
          // One line instead of the full DOMException dump
          console.warn(`${model} timed out after ${GEMINI_CALL_TIMEOUT_MS / 1000}s, ${next}`);
        } else {
          console.warn(`${model} failed, ${next}:`, error);
        }
        break;
      }
    }
  }
  return null;
}

// The "type" content.js sends for a grouped choice field. Mirrors getChoiceType() and
// CHOICE_FIELD_TYPES in chrome-extension/content.js; update all three together.
const CHOICE_TYPES = new Set(["radio", "checkbox", "switch", "toggle_buttons"]);

const buildMappingPrompt = (profileContext: object, fillableFields: ScannedField[]) => `
Here is a candidate's profile data:
${JSON.stringify(profileContext, null, 2)}

Here are form fields detected on a job application page:
${JSON.stringify(fillableFields, null, 2)}

For each field, determine what profile value (if any) should fill it. Use the field's associatedLabel first, 
falling back to nearbyText, placeholder, or name/id if needed.
If a field has a "groupContext", it lists the labels of the fields grouped right next to it — use it to disambiguate
short labels. For example, a "Country" field grouped with "Phone" is the phone number's country code, not where the
candidate lives; a "Year" field grouped with "Graduation" refers to the graduation year.
Every field gets a "fieldCategory". Choose it with these rules, checked in order:
1. The field asks for demographic self-identification (gender, race/ethnicity, veteran or disability status, pronouns,
   sexual orientation) → "eeo", with an empty value and "low" confidence. Never answer these from the profile.
2. The field asks about work authorization, visa sponsorship, age, relocation, work arrangement, start date or notice
   period, salary expectations, security clearance, or a non-compete agreement → "screening", whatever its type. See the
   screening rules below. Only these topics are "screening": questions about degrees, experience, skills, certifications
   or location are not.
3. The field has an "options" array or an "optionCount" → "factual" (or "subjective_rating" if it is a self-assessment scale).
4. The field asks the candidate to write their own answer in sentences → "open_ended". Examples: "Why do you want to work
   here?", "Describe a time when...", "Tell us about a project you're proud of", "Anything else you'd like us to know?",
   cover letter or "additional information" boxes. A "tag" of "TEXTAREA" is a strong sign, but a plain text input asking
   one of these questions is still "open_ended".
5. Anything else that can be answered by looking up a fact in the profile (name, email, dates, school, URLs, years of
   experience) → "factual".
For "factual" fields, use any section of the profile, and work out the answer when the facts settle it. For example, "Do you
have a bachelor's degree?" is answered from "education", "Have you worked with React?" from "skills" and "workExperiences",
and "Are you AWS certified?" from "certificationsAwards". A missing fact is not a "No": if the profile doesn't settle the
question, return an empty value with "low" confidence.
The "open_ended" label is what routes a field to a separate, stronger writing model. If you label a free-text question
"factual", it is left blank and never answered — so when in doubt between "factual" and "open_ended" for a question that
asks for sentences, choose "open_ended".
For "open_ended" fields, return an empty string with "low" confidence. Do not write the answer yourself.
If a field includes an "options" array, you MUST return a value that exactly matches one of the given strings
(or empty string if none genuinely apply).
If a field has an "optionCount" but "options" is null, it is a dropdown whose list was too long to include (e.g. every
university). Return the plain value as it would most likely appear in such a list (e.g. the full official school name,
not an abbreviation), categorize it as "factual", and it will be matched against the list automatically.
Fields with a "type" of "radio", "checkbox", "switch" or "toggle_buttons" are groups of choices: "associatedLabel" is the
question and "options" are the choices. Pick from "options" exactly as above.
- If "multiSelect" is true (a checkbox group), several options may apply: return every one that applies, each copied
  exactly from "options", joined by " | " (e.g. "LinkedIn | Company website").
- A single checkbox is sent with options ["Yes", "No"] and its statement as the label (e.g. "I agree to the privacy
  policy"). Return "Yes" to check it or "No" to leave it unchecked.

For fields categorized "screening":
- Look in "standardAnswers" first, then "supplementalQa", then the rest of the profile. Prefer "supplementalQa" when it is
  more specific to the question.
- Use the rest of the profile only when it states the answer outright (e.g. a job entry listing an active Secret clearance).
- For work authorization, sponsorship and age, use ONLY "standardAnswers" or "supplementalQa". Never infer them from
  location, education, or work history: a wrong answer is a false statement on a real application.
- If nothing answers the question, return an empty value, "low" confidence and "screeningSource" "none".
- Work out what the question is really asking before copying a saved answer:
  - "Will you require our assistance with work authorization?" or "Do you need a work permit?" asks about sponsorship.
  - Reversed wording needs the reversed answer: with "requiresSponsorship" "No", "Can you work without sponsorship?" is
    "Yes"; with "over18" "Yes", "Are you under 18?" is "No".
  - A question asking for details ("Which visa type?", "Describe your non-compete") needs those details, not "Yes" or "No".
- "workAuthorized" and "requiresSponsorship" are about the candidate's own "country". If the question names a different
  country, they don't answer it. If it says "the country where this job is located" without naming one, assume the
  candidate's own country with "medium" confidence.
- Map the answer onto the field's options (e.g. a saved "No" for sponsorship → "No, I will not require sponsorship"). If
  no option clearly matches, return an empty value with "low" confidence.
- Use "high" confidence when a saved answer directly settles the question, including reversed wording. Use "medium" when
  you had to interpret or combine.
- Always set "screeningTopic" and "screeningSource".

For fields categorized "subjective_rating" (self-assessment/rating-scale questions):
- If the field includes an "options" array, you MUST select one of those exact option strings — never write free text.
- Ground your choice in the candidate's actual resume data (skills, work experience descriptions) and supplemental Q&A answers. 
  Look for concrete evidence: specific tools mentioned, described usage patterns, years of experience. Do not make up any experience.
  Only infer from the canidates data. 
- Match evidence to the option whose described criteria the evidence actually supports. Do not default to the highest or lowest 
  option — read each option's parenthetical description carefully and pick the one that fits.
- Confidence should be "medium" when evidence reasonably supports a choice (this is inherently an inference, never "high").
- Only return empty value + "low" confidence if there is truly no relevant evidence anywhere in the resume or supplemental 
  answers to base a choice on — not just because the question is subjective in nature.
`;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const fields: ScannedField[] = body.fields ?? [];

    // Skip EEO fields entirely for this mapping pass — handled separately later
    const fillableFields = fields.filter((f) => !f.isLikelyEeo);

    // Fetch the saved profile
    const [profile] = await db
      .select()
      .from(profiles)
      .where(eq(profiles.userId, TEST_USER_ID))
      .orderBy(desc(profiles.createdAt))
      .limit(1);

    if (!profile) {
      return NextResponse.json({ error: "No profile found" }, { status: 404 });
    }

    // Independent reads, so run them in parallel: total wait is the slowest query, not the sum
    const [workExp, edu, certRows, supplementalQaRows] = await Promise.all([
      db.select().from(workExperiences).where(eq(workExperiences.profileId, profile.id)),
      db.select().from(education).where(eq(education.profileId, profile.id)),
      db.select().from(certificationsAwards).where(eq(certificationsAwards.profileId, profile.id)),
      db.select().from(supplementalQa).where(eq(supplementalQa.profileId, profile.id)),
    ]);

    // Refactored to act as a master switch for ALL LLM calls
    const useRealApi = process.env.USE_LLM_API === "true";

    if (!useRealApi) {
      const mockMappings = fillableFields.map((f): FieldMapping => {
        const label = (
          f.associatedLabel ||
          f.nearbyText ||
          f.placeholder ||
          f.id ||
          ""
        ).toLowerCase();

        let value = "";
        let confidence: FieldMapping["confidence"] = "low";
        const fieldCategory = "factual";

        if (f.options?.length && CHOICE_TYPES.has(f.type ?? "")) {
          // A plausible pick, so radio/checkbox filling can be tested without a paid call
          const hasYes = f.options.includes("Yes") && f.options.includes("No");
          value = hasYes ? (label.includes("sponsor") ? "No" : "Yes") : f.options[0];
          confidence = "medium";
        } else if (label.includes("first name")) {
          value = "Jordan";
          confidence = "high";
        } else if (label.includes("last name")) {
          value = "Rivera";
          confidence = "high";
        } else if (label.includes("preferred name")) {
          value = "Jordan";
          confidence = "high";
        } else if (label.includes("email")) {
          value = "jordan.rivera@example.com";
          confidence = "high";
        } else if (label.includes("phone")) {
          value = "555-0182";
          confidence = "high";
        } else if (label.includes("location") || label.includes("city")) {
          value = "Austin, TX";
          confidence = "high";
        } else if (label.includes("country")) {
          value = "United States";
          confidence = "medium";
        } else if (label.includes("school") || label.includes("university")) {
          value = "Sample State University";
          confidence = "high";
        } else if (label.includes("degree")) {
          value = "Bachelor's";
          confidence = "high";
        } else if (label.includes("discipline") || label.includes("major")) {
          value = "Computer Science";
          confidence = "high";
        } else if (label.includes("start-month")) {
          value = "August";
          confidence = "high";
        } else if (label.includes("start-year")) {
          value = "2018";
          confidence = "high";
        } else if (label.includes("end-month")) {
          value = "May";
          confidence = "high";
        } else if (label.includes("end-year")) {
          value = "2022";
          confidence = "high";
        } else if (f.tag === "SELECT" || f.tag === "INPUT") {
          // Leave unmatched fields (free-text questions, unknowns) empty, as real mapping would
          value = "";
          confidence = "low";
        }

        return {
          fieldIndex: f.index,
          value,
          confidence,
          fieldCategory,
        };
      });
      return NextResponse.json({ mappings: mockMappings, mock: true });
    }

    const standardAnswers = profile.standardAnswers ?? {};
    const profileContext = {
      fullName: profile.fullName,
      email: profile.email,
      phone: profile.phone,
      location: profile.location,
      country: profile.country,
      summary: profile.summary,
      skills: profile.skills,
      workExperiences: workExp,
      education: edu,
      certificationsAwards: certRows,
      supplementalQa: supplementalQaRows,
      standardAnswers,
    };

    const promptText = buildMappingPrompt(profileContext, fillableFields);

    let result: { mappings: FieldMapping[] } | null = null;
    let providerUsed = "";

    // --- 1. Free Gemini models first, in order ---
    const gemini = await mapWithGemini(promptText);
    if (gemini) {
      result = gemini.result;
      providerUsed = gemini.model;
    } else if (process.env.USE_CLAUDE_FALLBACK !== "true") {
      // Haiku is paid, so in development an outage should be visible rather than quietly billed
      return NextResponse.json(
        { error: "All Gemini models unavailable and USE_CLAUDE_FALLBACK is off" },
        { status: 503 }
      );
    } else {
      // --- 2. Paid fallback: Anthropic Claude ---
      providerUsed = "claude-haiku-4-5-20251001";
      let messageAnthropic: Anthropic.Message;
      try {
        messageAnthropic = await anthropic.messages.create({
          model: "claude-haiku-4-5-20251001",
          max_tokens: 4000,
          tools: [anthropicMappingSchema],
          tool_choice: { type: "tool", name: "map_fields" },
          messages: [{ role: "user", content: promptText }],
        });
      } catch (claudeError) {
        // Name both providers so a double outage isn't mistaken for a bug in this route
        console.error("Claude fallback also failed:", claudeError);
        return NextResponse.json(
          { error: "Gemini and Claude fallback both failed" },
          { status: 502 }
        );
      }
      logAnthropicUsage("map-fields", messageAnthropic);

      // Use a type predicate to narrow block to ToolUseBlock
      const toolUseBlock = messageAnthropic.content.find(
        (block): block is Anthropic.ToolUseBlock => block.type === "tool_use"
      );

      if (toolUseBlock) {
        result = toolUseBlock.input as { mappings: FieldMapping[] };
      } else {
        result = { mappings: [] };
      }
    }

    // Safety net: the prompt makes the right label likely, not certain. An empty
    // "factual" TEXTAREA with no options is almost always a written answer.
    for (const m of result?.mappings ?? []) {
      const field = fillableFields.find((f) => f.index === m.fieldIndex);
      if (field?.tag === "TEXTAREA" && !field.optionCount && m.fieldCategory === "factual" && !m.value) {
        m.fieldCategory = "open_ended";
      }
    }

    // The prompt asks for a real source; this enforces it
    const mappings = (result?.mappings ?? []).map((m) =>
      checkScreeningSource(m, standardAnswers, supplementalQaRows.length > 0),
    );

    return NextResponse.json({ mappings, provider: providerUsed, mock: false });
  } catch (error) {
    console.error("Map-fields error:", error);
    return NextResponse.json(
      { error: "Failed to map fields" },
      { status: 500 }
    );
  }
}