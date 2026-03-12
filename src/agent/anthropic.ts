import { config } from "../config/index.js";

export const CLAUDE_BALANCED_MODEL = "claude-3-5-sonnet-latest";

interface ClaudeCompletionInput {
  system: string;
  user: string;
  maxTokens: number;
  model?: string;
  temperature?: number;
}

interface AnthropicResponse {
  content?: Array<{ type?: string; text?: string }>;
  error?: { message?: string };
}

export async function callClaudeCompletion(input: ClaudeCompletionInput): Promise<string | null> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": config.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: input.model ?? CLAUDE_BALANCED_MODEL,
      max_tokens: input.maxTokens,
      temperature: input.temperature ?? 0.2,
      system: input.system,
      messages: [{ role: "user", content: input.user }],
    }),
  });

  const json = (await response.json().catch(() => ({}))) as AnthropicResponse;

  if (!response.ok) {
    const msg = json?.error?.message ?? "Unknown Anthropic API error";
    throw new Error(`Anthropic ${response.status}: ${msg}`);
  }

  const text = json.content?.find((block) => block.type === "text")?.text;
  return text ?? null;
}
