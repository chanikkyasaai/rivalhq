// ─────────────────────────────────────────────────────────────
// RivalHQ — SSE Event Bus
// ─────────────────────────────────────────────────────────────

import type { SSEEvent, SSEEventType } from "../types/index.js";
import { logger } from "./logger.js";

type Subscriber = (event: SSEEvent) => void;

const subscribers = new Map<string, Set<Subscriber>>();

export function subscribe(scanId: string, cb: Subscriber): () => void {
  if (!subscribers.has(scanId)) {
    subscribers.set(scanId, new Set());
  }
  subscribers.get(scanId)!.add(cb);

  return () => {
    subscribers.get(scanId)?.delete(cb);
    if (subscribers.get(scanId)?.size === 0) {
      subscribers.delete(scanId);
    }
  };
}

export function emit(scanId: string, type: SSEEventType, payload: unknown): void {
  const event: SSEEvent = { type, scan_id: scanId, payload };
  const subs = subscribers.get(scanId);
  if (!subs) return;

  for (const cb of subs) {
    try {
      cb(event);
    } catch (err) {
      logger.warn("SSE emit failed", { scanId, error: String(err) });
    }
  }
}

export function formatSSE(event: SSEEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}
