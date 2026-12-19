import type Anthropic from "@anthropic-ai/sdk";
import type { GenerateContentResponse } from "@google/genai";

// One greppable line per real LLM call, so cost is visible without waiting on provider consoles.
export function logAnthropicUsage(route: string, response: Anthropic.Message) {
  const u = response.usage;
  console.log(
    `[token use] ${route} · ${response.model}: ` +
      `${u.input_tokens} in, ${u.output_tokens} out, ` +
      `${u.cache_read_input_tokens ?? 0} cache read, ${u.cache_creation_input_tokens ?? 0} cache write`
  );
}

// Gemini bills thinking tokens as output, so log them separately from the visible answer.
export function logGeminiUsage(route: string, model: string, response: GenerateContentResponse) {
  const u = response.usageMetadata;
  console.log(
    `[token use] ${route} · ${response.modelVersion ?? model}: ` +
      `${u?.promptTokenCount ?? 0} in, ${u?.candidatesTokenCount ?? 0} out, ` +
      `${u?.thoughtsTokenCount ?? 0} thinking`
  );
}
