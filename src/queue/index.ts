// ─────────────────────────────────────────────────────────────
// RivalHQ — BullMQ Queue
// ─────────────────────────────────────────────────────────────

import { Queue } from "bullmq";
import { config } from "../config/index.js";

export interface ScanJobData {
  scanId: string;
  competitorId: string;
  orgId: string;
  isSelfScan?: boolean;
}

export const scanQueue = new Queue<ScanJobData>("scans", {
  connection: { url: config.REDIS_URL },
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 50 },
  },
});

export async function addScanJob(
  scanId: string,
  competitorId: string,
  orgId: string,
  priority = 5,
  isSelfScan = false
): Promise<void> {
  await scanQueue.add(
    "run-scan",
    { scanId, competitorId, orgId, ...(isSelfScan ? { isSelfScan: true } : {}) },
    { priority }
  );
}

export async function checkRedisHealth(): Promise<boolean> {
  try {
    const client = scanQueue.client;
    await (await client).ping();
    return true;
  } catch {
    return false;
  }
}
