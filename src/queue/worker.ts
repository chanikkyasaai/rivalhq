// ─────────────────────────────────────────────────────────────
// RivalHQ — BullMQ Worker
// ─────────────────────────────────────────────────────────────

import { Worker } from "bullmq";
import { config } from "../config/index.js";
import type { ScanJobData } from "./index.js";
import { runScan } from "../agent/orchestrator.js";
import { diffAnalyses } from "../agent/differ.js";
import { synthesizeMarket } from "../agent/marketSynthesis.js";
import { generateDepartmentBriefs } from "../agent/departmentBriefs.js";
import { extractKnowledgeEntries } from "../agent/knowledgeExtractor.js";
import {
  getScan,
  getCompetitor,
  getUserCompany,
  updateScanStatus,
  setScanResult,
  setScanError,
  appendScanLog,
  updateScanProgress,
  getPreviousCompletedScan,
  getLatestScan,
  listCompetitors,
  getMarketAnalysis,
  saveMarketAnalysis,
  updateScanResult,
  saveSelfAnalysis,
  saveKnowledgeEntries,
} from "../storage/index.js";
import { emit } from "../utils/sse.js";
import { generateId } from "../utils/helpers.js";
import { logger } from "../utils/logger.js";
import type { SSEEventType, AgentLogEntry } from "../types/index.js";

export function startWorker() {
  const worker = new Worker<ScanJobData>(
    "scans",
    async (job) => {
      const { scanId, competitorId, orgId, isSelfScan = false } = job.data;

      logger.info("Processing scan job", { scanId, competitorId });

      const [scanJob, competitor] = await Promise.all([
        getScan(scanId),
        getCompetitor(competitorId, orgId),
      ]);

      if (!scanJob || !competitor) {
        throw new Error(`Scan or competitor not found: ${scanId}`);
      }

      // Dedup: if another scan for this competitor is already running, discard this job
      const latestScan = await getLatestScan(competitorId, orgId);
      if (latestScan && latestScan.id !== scanId &&
          (latestScan.status === "running" || latestScan.status === "queued")) {
        logger.warn("Duplicate scan discarded — another scan already active", {
          discardedScanId: scanId,
          activeScanId: latestScan.id,
          competitorId,
        });
        return; // drop silently
      }

      const userCompany = await getUserCompany(orgId);
      if (!userCompany) {
        throw new Error(`No company profile for org: ${orgId}`);
      }

      await updateScanStatus(scanId, "running");
      emit(scanId, "status", "running");

      const onProgress = async (type: SSEEventType, payload: unknown) => {
        emit(scanId, type, payload);

        if (type === "log") {
          const entry = payload as AgentLogEntry;
          await appendScanLog(scanId, entry).catch(() => {});
        } else if (type === "progress" && typeof payload === "number") {
          await updateScanProgress(scanId, payload).catch(() => {});
        }
      };

      try {
        const result = await runScan(scanJob, competitor, userCompany, onProgress, isSelfScan);

        // Compute diff against previous completed scan
        let prevScanId: string | undefined;
        try {
          const prevScan = await getPreviousCompletedScan(competitorId, orgId, scanId);
          if (prevScan?.result) {
            result.change_report = diffAnalyses(result, prevScan.result);
            prevScanId = prevScan.id;
            logger.info("Change diff computed", {
              scanId,
              changeScore: result.change_report.change_score,
              headline: result.change_report.headline,
            });
          }
        } catch (diffErr) {
          logger.warn("Change diff failed — continuing without change report", {
            error: String(diffErr),
          });
        }

        await setScanResult(scanId, result, prevScanId);
        emit(scanId, "result", result);
        emit(scanId, "done", null);
        logger.info("Scan complete", { scanId });

        // Sync: if this was a self-scan and mirror analysis ran, persist self_analysis to company profile
        if (isSelfScan && result.self_analysis) {
          await saveSelfAnalysis(orgId, result.self_analysis).catch((err) => {
            logger.warn("Failed to save self-analysis to company profile", { error: String(err) });
          });
          logger.info("Mirror self-analysis saved to company profile", { orgId });
        }

        // Fire-and-forget: generate department-specific intelligence briefs
        refreshDepartmentBriefs(scanId, result, userCompany).catch((err) => {
          logger.warn("Department briefs error (non-fatal)", { error: String(err) });
        });

        // Fire-and-forget: extract knowledge base entries (competitor scans only)
        if (!isSelfScan) {
          updateKnowledgeBase(scanId, result, competitor, userCompany, orgId).catch((err) => {
            logger.warn("Knowledge base update error (non-fatal)", { error: String(err) });
          });
        }

        // Fire-and-forget: refresh cross-competitor market synthesis
        refreshMarketSynthesis(orgId).catch((err) => {
          logger.warn("Market synthesis error (non-fatal)", { error: String(err) });
        });
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        await setScanError(scanId, errorMsg);
        emit(scanId, "error", errorMsg);
        emit(scanId, "done", null);
        logger.error("Scan failed", { scanId, error: errorMsg });
        throw err; // rethrow so BullMQ handles retries
      }
    },
    {
      connection: { url: config.REDIS_URL },
      concurrency: 3,
    }
  );

  worker.on("failed", (job, err) => {
    logger.error("Worker job failed", { jobId: job?.id, error: String(err) });
  });

  logger.info("Scan worker started (concurrency: 3)");
  return worker;
}

// ── Market synthesis refresh ──────────────────────────────────
// Called fire-and-forget after each scan completes.
// Skips if < 2 valid analyses exist or if ran within last 2 mins.

export async function refreshMarketSynthesis(orgId: string): Promise<void> {
  // Debounce: skip if ran within last 2 minutes
  const existing = await getMarketAnalysis(orgId);
  if (existing) {
    const ageMs = Date.now() - new Date(existing.generated_at).getTime();
    if (ageMs < 2 * 60 * 1000) {
      logger.info("Market synthesis skipped — ran recently", { orgId, ageMs });
      return;
    }
  }

  const [userCompany, allCompetitors] = await Promise.all([
    getUserCompany(orgId),
    listCompetitors(orgId),
  ]);

  if (!userCompany) return;

  // Gather latest complete scans, filter out insufficient data
  const validAnalyses = (
    await Promise.all(
      allCompetitors.map((c) => getLatestScan(c.id, orgId))
    )
  )
    .filter(
      (scan) =>
        scan?.status === "complete" &&
        scan.result != null &&
        scan.completeness_tier !== "insufficient"
    )
    .map((scan) => scan!.result!);

  if (validAnalyses.length < 2) {
    logger.info("Market synthesis skipped — insufficient data", {
      orgId,
      validCount: validAnalyses.length,
    });
    return;
  }

  logger.info("Running market synthesis", {
    orgId,
    competitorCount: validAnalyses.length,
  });

  const analysis = await synthesizeMarket(validAnalyses, userCompany);
  if (analysis) {
    await saveMarketAnalysis(orgId, analysis);
    logger.info("Market synthesis complete", {
      orgId,
      marketPosition: analysis.market_position,
      signalCount: analysis.market_signals.length,
    });
  }
}

// ── Knowledge base update ─────────────────────────────────────
// Called fire-and-forget after each competitor scan completes.
// Extracts 1-5 narrative intelligence documents and saves them.
// Entries accumulate per competitor — forming a knowledge trail.

export async function updateKnowledgeBase(
  scanId: string,
  result: import("../types/index.js").CompetitorAnalysis,
  competitor: import("../types/index.js").Competitor,
  userCompany: import("../types/index.js").UserCompany,
  orgId: string
): Promise<void> {
  logger.info("Extracting knowledge base entries", { scanId, competitorId: competitor.id });

  const entries = await extractKnowledgeEntries(result, competitor, userCompany);
  if (!entries || entries.length === 0) {
    logger.warn("Knowledge extraction returned no entries", { scanId });
    return;
  }

  await saveKnowledgeEntries(orgId, competitor.id, scanId, entries);
  logger.info("Knowledge base updated", {
    scanId,
    competitorId: competitor.id,
    count: entries.length,
  });
}

// ── Department briefs refresh ─────────────────────────────────
// Called fire-and-forget after each scan completes.
// Patches department_briefs into the already-saved result.

export async function refreshDepartmentBriefs(
  scanId: string,
  result: import("../types/index.js").CompetitorAnalysis,
  userCompany: import("../types/index.js").UserCompany
): Promise<void> {
  logger.info("Generating department briefs", { scanId });

  const briefs = await generateDepartmentBriefs(result, userCompany);
  if (!briefs) {
    logger.warn("Department briefs generation returned null", { scanId });
    return;
  }

  const updatedResult = { ...result, department_briefs: briefs };
  await updateScanResult(scanId, updatedResult);

  logger.info("Department briefs saved", {
    scanId,
    generatedAt: briefs.generated_at,
  });
}

// Suppress unused import warnings
void generateId;
