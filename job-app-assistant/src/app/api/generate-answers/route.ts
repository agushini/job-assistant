// src/app/api/generate-answers/route.ts
import Anthropic from "@anthropic-ai/sdk";
import { db, TEST_USER_ID } from "@/db";
import {
  profiles,
  workExperiences,
  education,
  certificationsAwards,
  supplementalQa,
} from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { logAnthropicUsage } from "@/lib/llm-usage";
import type { GeneratedAnswer } from "@/types/form-fields";

type QuestionField = { fieldIndex: number; question: string };

// USE_LLM_API is the master switch; USE_SONNET additionally gates this route,
// since Sonnet answers are the most expensive call in the app.
const useRealApi =
  process.env.USE_LLM_API === "true" && process.env.USE_SONNET === "true";

export async function POST(req: Request) {
  const { jobDescription, fields } = (await req.json()) as {
    jobDescription?: string;
    fields: QuestionField[];
  };

  const [profile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, TEST_USER_ID))
    .orderBy(desc(profiles.createdAt))
    .limit(1);

  if (!profile) {
    return Response.json({ error: "No profile found" }, { status: 404 });
  }

  // Independent reads, so run them in parallel: total wait is the slowest query, not the sum.
  const [workRows, qaRows, eduRows, certRows] = await Promise.all([
    db
      .select()
      .from(workExperiences)
      .where(eq(workExperiences.profileId, profile.id)),
    db
      .select()
      .from(supplementalQa)
      .where(eq(supplementalQa.profileId, profile.id)),
    db
      .select()
      .from(education)
      .where(eq(education.profileId, profile.id)),
    db
      .select()
      .from(certificationsAwards)
      .where(eq(certificationsAwards.profileId, profile.id)),
  ]);

  if (!useRealApi) {
    return Response.json({
      answers: fields.map((f) => ({
        fieldIndex: f.fieldIndex,
        value: `[MOCK] Generated answer would go here for this question.`,
      })),
    });
  }

  const anthropic = new Anthropic();

  const contextBlock = `
RESUME DATA:
${JSON.stringify(
  {
    name: profile.fullName,
    skills: profile.skills,
    workExperiences: workRows,
    education: eduRows,
    certificationsAwards: certRows,
  },
  null,
  2
)}

SUPPLEMENTAL INFO PROVIDED BY THE CANDIDATE (use this heavily — it's their own words about themselves):
${qaRows.map((qa) => `Q: ${qa.question}\nA: ${qa.answer}`).join("\n\n") || "(none provided)"}

JOB DESCRIPTION:
${jobDescription || "(not captured)"}
`;

  const response = await anthropic.messages.create({
    model: "claude-sonnet-5",
    max_tokens: 2000,
    system: `You are filling out job application screener questions on behalf of a candidate, using their real background. Write in first person, natural human tone — not robotic or resume-speak. Ground every answer in the candidate's actual experience or supplemental answers; never invent specifics that aren't given. Keep answers concise (2-4 sentences unless the question implies more, like a "describe a time..." prompt).`,
    messages: [
      {
        role: "user",
        content: `${contextBlock}\n\nQUESTIONS TO ANSWER:\n${fields.map((f) => `[${f.fieldIndex}] ${f.question}`).join("\n")}`,
      },
    ],
    tool_choice: { type: "tool", name: "submit_answers" },
    tools: [
      {
        name: "submit_answers",
        description: "Submit generated answers for each screener question",
        input_schema: {
          type: "object",
          properties: {
            answers: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  fieldIndex: { type: "number" },
                  value: { type: "string" },
                },
                required: ["fieldIndex", "value"],
              },
            },
          },
          required: ["answers"],
        },
      },
    ],
  });

  logAnthropicUsage("generate-answers", response);

  const toolUseBlock = response.content.find((b) => b.type === "tool_use");
  // e.g. hitting max_tokens mid tool call; a clear error beats an empty body the extension can't parse
  if (!toolUseBlock) {
    return Response.json(
      { error: `Sonnet returned no answers (stop: ${response.stop_reason})` },
      { status: 502 }
    );
  }
  return Response.json(toolUseBlock.input as { answers: GeneratedAnswer[] });
}
