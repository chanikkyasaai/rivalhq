// ─────────────────────────────────────────────────────────────
// RivalHQ — TinyFish API Client
//
// Single endpoint: POST /v1/automation/run-sse
// Sends a URL + goal, receives an SSE stream of agent events.
// ─────────────────────────────────────────────────────────────

import type { RunAgentOptions, RunAgentResult, TinyFishEvent } from "../types/index.js";
import { TINYFISH_API_URL, TINYFISH_HEADERS, TIMEOUTS } from "../config/index.js";
import { logger } from "../utils/logger.js";

export async function runAgent(options: RunAgentOptions): Promise<RunAgentResult> {
  const { url, goal, browserProfile = "lite", onEvent, timeoutMs = TIMEOUTS.AGENT_MS } = options;
  const events: TinyFishEvent[] = [];

  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(TINYFISH_API_URL, {
      method: "POST",
      headers: { ...TINYFISH_HEADERS },
      body: JSON.stringify({ url, goal, browserProfile }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      logger.error("TinyFish request failed", { status: response.status, body });
      clearTimeout(timeout);
      return {
        success: false,
        data: null,
        events,
        error: `TinyFish API error ${response.status}: ${body}`,
      };
    }

    if (!response.body) {
      clearTimeout(timeout);
      return { success: false, data: null, events, error: "No response body from TinyFish" };
    }

    // Stream the SSE response body line by line
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      // Keep the last (possibly incomplete) line in the buffer
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(":")) continue;

        // SSE data lines start with "data: "
        const dataLine = trimmed.startsWith("data: ") ? trimmed.slice(6) : trimmed;

        let parsed: TinyFishEvent;
        try {
          parsed = JSON.parse(dataLine) as TinyFishEvent;
        } catch {
          continue;
        }

        events.push(parsed);
        if (onEvent) onEvent(parsed);

        if (parsed.type === "COMPLETE") {
          clearTimeout(timeout);
          const runStatus = (parsed.status ?? "COMPLETED").toUpperCase();
          if (runStatus === "COMPLETED") {
            return {
              success: true,
              data: parsed.resultJson ?? null,
              events,
            };
          }

          const errorMessage =
            typeof parsed.error === "string"
              ? parsed.error
              : parsed.error?.message ?? `TinyFish run ended with status ${runStatus}`;

          return {
            success: false,
            data: null,
            events,
            error: errorMessage,
          };
        }

        if (parsed.type === "ERROR") {
          const errorMessage =
            typeof parsed.error === "string"
              ? parsed.error
              : parsed.error?.message ?? "TinyFish agent reported an error";
          clearTimeout(timeout);
          return {
            success: false,
            data: null,
            events,
            error: errorMessage,
          };
        }
      }
    }

    clearTimeout(timeout);
    return {
      success: false,
      data: null,
      events,
      error: "TinyFish stream ended without a COMPLETE event",
    };
  } catch (err) {
    clearTimeout(timeout);

    if (err instanceof Error && err.name === "AbortError") {
      return {
        success: false,
        data: null,
        events,
        error: `TinyFish agent timed out after ${timeoutMs / 1000}s`,
      };
    }

    logger.error("TinyFish network error", { error: String(err) });
    return {
      success: false,
      data: null,
      events,
      error: String(err),
    };
  }
}
