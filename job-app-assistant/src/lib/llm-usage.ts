import type Anthropic from "@anthropic-ai/sdk";
import type { GenerateContentResponse } from "@google/genai";

// One greppable line per real LLM call, so cost is visible without waiting on provider consoles.
// Wrapped in try/catch: logging must never throw into a route and change which model gets called.
export function logAnthropicUsage(route: string, response: Anthropic.Message) {
  try {
    const u = response.usage;
    console.log(
      `[token use] ${route} · ${response.model}: ` +
        `${u.input_tokens} in, ${u.output_tokens} out, ` +
        `${u.cache_read_input_tokens ?? 0} cache read, ${u.cache_creation_input_tokens ?? 0} cache write ` +
        `(stop: ${response.stop_reason})`
    );
  } catch (error) {
    console.warn(`[token use] ${route}: could not log usage`, error);
  }
}

// Gemini bills thinking tokens as output, so log them separately from the visible answer.
// "in" adds tool-use prompt tokens so it compares with Anthropic's input count, which includes tools.
export function logGeminiUsage(route: string, model: string, response: GenerateContentResponse) {
  try {
    const u = response.usageMetadata;
    const input = (u?.promptTokenCount ?? 0) + (u?.toolUsePromptTokenCount ?? 0);
    console.log(
      `[token use] ${route} · ${response.modelVersion ?? model}: ` +
        `${input} in, ${u?.candidatesTokenCount ?? 0} out, ` +
        `${u?.thoughtsTokenCount ?? 0} thinking, ${u?.cachedContentTokenCount ?? 0} cache read ` +
        `(stop: ${response.candidates?.[0]?.finishReason ?? "unknown"})`
    );
  } catch (error) {
    console.warn(`[token use] ${route}: could not log usage`, error);
  }
}
