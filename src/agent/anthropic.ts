import { config } from "../config/index.js";
import { logger } from "../utils/logger.js";

// Groq free tier — llama-3.3-70b-versatile
// 14,400 req/day free, OpenAI-compatible API
export const CLAUDE_BALANCED_MODEL = "llama-3.3-70b-versatile";

interface ClaudeCompletionInput {
  system: string;
  user: string;
  maxTokens: number;
  model?: string;
  temperature?: number;
}

interface GroqResponse {
  choices?: Array<{ message?: { content?: string } }>;
  error?: { message?: string; code?: string | number };
}

export async function callClaudeCompletion(input: ClaudeCompletionInput): Promise<string | null> {
  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${config.GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: input.model ?? CLAUDE_BALANCED_MODEL,
      max_tokens: input.maxTokens,
      temperature: input.temperature ?? 0.2,
      messages: [
        { role: "system", content: input.system },
        { role: "user", content: input.user },
      ],
    }),
  });

  const json = (await response.json().catch(() => ({}))) as GroqResponse;

  if (!response.ok) {
    const msg = json?.error?.message ?? `HTTP ${response.status}`;
    logger.error("Groq API error", { status: response.status, message: msg, model: input.model ?? CLAUDE_BALANCED_MODEL });
    throw new Error(`Groq ${response.status}: ${msg}`);
  }

  const text = json.choices?.[0]?.message?.content;
  if (!text) {
    logger.warn("Groq returned empty content", { model: input.model ?? CLAUDE_BALANCED_MODEL });
    return null;
  }
  return text;
}
