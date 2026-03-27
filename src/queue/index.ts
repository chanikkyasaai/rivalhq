// ─────────────────────────────────────────────────────────────
// RivalHQ — In-Memory Job Queue (demo mode, no Redis)
// ─────────────────────────────────────────────────────────────

import { logger } from "../utils/logger.js";

export interface ScanJobData {
  scanId: string;
  competitorId: string;
  orgId: string;
  isSelfScan?: boolean;
}

type JobHandler = (data: ScanJobData) => Promise<void>;

let _handler: JobHandler | null = null;
const _queue: ScanJobData[] = [];
let _running = 0;
const MAX_CONCURRENCY = 1; // Sequential to avoid Groq TPM rate limits on free tier

export function registerJobHandler(handler: JobHandler) {
  _handler = handler;
}

async function processNext() {
  if (!_handler || _running >= MAX_CONCURRENCY || _queue.length === 0) return;
  const job = _queue.shift();
  if (!job) return;
  _running++;
  try {
    await _handler(job);
  } catch (err) {
    logger.error("Scan job failed", { scanId: job.scanId, error: String(err) });
  } finally {
    _running--;
    // Process next job after a short delay
    setTimeout(processNext, 100);
  }
}

export async function addScanJob(
  scanId: string,
  competitorId: string,
  orgId: string,
  _priority = 5,
  isSelfScan = false
): Promise<void> {
  _queue.push({ scanId, competitorId, orgId, isSelfScan });
  logger.info("Scan job queued", { scanId, competitorId, queueLength: _queue.length });
  setTimeout(processNext, 50);
}

export function getQueueStats() {
  return { waiting: _queue.length, running: _running };
}
