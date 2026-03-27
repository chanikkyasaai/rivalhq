import { config } from "../config/index.js";
import { logger } from "../utils/logger.js";

// AICredits.in — Claude 3.5 Haiku via Indian gateway (UPI-friendly)
// OpenAI-compatible endpoint, no daily token cap
export const CLAUDE_BALANCED_MODEL = "anthropic/claude-3.5-haiku";

interface ClaudeCompletionInput {
  system: string;
  user: string;
  maxTokens: number;
  model?: string;
  temperature?: number;
}

interface AICreditsResponse {
  choices?: Array<{ message?: { content?: string } }>;
  error?: { message?: string; code?: string | number };
}

export async function callClaudeCompletion(input: ClaudeCompletionInput): Promise<string | null> {
  const model = input.model ?? CLAUDE_BALANCED_MODEL;
  const response = await fetch("https://api.aicredits.in/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${config.AICREDITS_API_KEY}`,
    },
    body: JSON.stringify({
      model,
      max_tokens: input.maxTokens,
      temperature: input.temperature ?? 0.2,
      messages: [
        { role: "system", content: input.system },
        { role: "user", content: input.user },
      ],
    }),
  });

  const json = (await response.json().catch(() => ({}))) as AICreditsResponse;

  if (!response.ok) {
    const msg = json?.error?.message ?? `HTTP ${response.status}`;
    logger.error("AICredits API error", { status: response.status, message: msg, model });
    throw new Error(`AICredits ${response.status}: ${msg}`);
  }

  const text = json.choices?.[0]?.message?.content;
  if (!text) {
    logger.warn("AICredits returned empty content", { model });
    return null;
  }
  return text;
}
