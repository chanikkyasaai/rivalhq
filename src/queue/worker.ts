// ─────────────────────────────────────────────────────────────
// RivalHQ — Scan Worker (in-memory queue, no Redis/BullMQ)
// ─────────────────────────────────────────────────────────────

import type { ScanJobData } from "./index.js";
import { registerJobHandler } from "./index.js";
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
  getPreviousNCompletedScans,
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
import { config } from "../config/index.js";
import type { SSEEventType, AgentLogEntry } from "../types/index.js";

// Suppress unused import warning
void generateId;

async function processScanJob(data: ScanJobData): Promise<void> {
  const { scanId, competitorId, orgId, isSelfScan = false } = data;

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

    // Trend analysis — detect patterns across previous scans
    if (!isSelfScan) {
      try {
        const prevScans = await getPreviousNCompletedScans(competitorId, orgId, scanId, 3);
        if (prevScans.length > 0) {
          const prevAnalyses = prevScans
            .map(s => s.result)
            .filter((r): r is import("../types/index.js").CompetitorAnalysis => r != null);
          if (prevAnalyses.length > 0) {
            const { analyzeTrends } = await import("../agent/trendAnalyzer.js");
            result.trend_signals = analyzeTrends(result, prevAnalyses);
            logger.info("Trend analysis complete", {
              scanId,
              trendCount: result.trend_signals.length,
              prevScans: prevAnalyses.length,
            });
          }
        }
      } catch (trendErr) {
        logger.warn("Trend analysis failed — continuing without trends", {
          error: String(trendErr),
        });
      }
    }

    await setScanResult(scanId, result, prevScanId);
    emit(scanId, "result", result);
    emit(scanId, "done", null);
    logger.info("Scan complete", { scanId });

    // Fire Slack alert for critical/high signals (non-blocking)
    const slackEnabled = (userCompany.slack_alerts_enabled && userCompany.slack_webhook_url) ||
      (!userCompany.slack_alerts_enabled && !!config.SLACK_WEBHOOK_URL);
    if (!isSelfScan && slackEnabled) {
      const critHighSignals = (result.signals ?? []).filter(
        s => s.severity === "critical" || s.severity === "high"
      );
      if (critHighSignals.length > 0) {
        import("../integrations/slack.js").then(({ sendCriticalSignalAlert }) => {
          const webhookOverride = userCompany.slack_webhook_url ?? undefined;
          sendCriticalSignalAlert(result, critHighSignals, webhookOverride).catch((err) => {
            logger.warn("Slack alert failed (non-fatal)", { error: String(err) });
          });
        }).catch(() => {});
      }
    }

    // Sync: if this was a self-scan and mirror analysis ran, persist self_analysis to company profile
    if (isSelfScan && result.self_analysis) {
      await saveSelfAnalysis(orgId, result.self_analysis).catch((err) => {
        logger.warn("Failed to save self-analysis to company profile", { error: String(err) });
      });
      logger.info("Mirror self-analysis saved to company profile", { orgId });
    }

    // Background Groq calls run AFTER a delay to avoid TPM rate limits
    // when multiple scans complete close together
    const POST_SCAN_DELAY = 30_000; // 30s cooldown before background calls
    setTimeout(() => {
      // Generate department-specific intelligence briefs
      refreshDepartmentBriefs(scanId, result, userCompany).catch((err) => {
        logger.warn("Department briefs error (non-fatal)", { error: String(err) });
      });

      // Extract knowledge base entries (competitor scans only)
      if (!isSelfScan) {
        updateKnowledgeBase(scanId, result, competitor, userCompany, orgId).catch((err) => {
          logger.warn("Knowledge base update error (non-fatal)", { error: String(err) });
        });
      }

      // Refresh cross-competitor market synthesis
      refreshMarketSynthesis(orgId).catch((err) => {
        logger.warn("Market synthesis error (non-fatal)", { error: String(err) });
      });

      // Generate ICP positioning matrix (competitor scans only)
      if (!isSelfScan) {
        refreshPositioningMatrix(scanId, result, userCompany).catch((err) => {
          logger.warn("Positioning matrix error (non-fatal)", { error: String(err) });
        });
      }
    }, POST_SCAN_DELAY);
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    await setScanError(scanId, errorMsg);
    emit(scanId, "error", errorMsg);
    emit(scanId, "done", null);
    logger.error("Scan failed", { scanId, error: errorMsg });
    throw err;
  }
}

export function createScanHandler() {
  return processScanJob;
}

export function startWorker() {
  registerJobHandler(processScanJob);
  logger.info("Scan worker started (in-memory queue, concurrency: 3)");
}

// ── Market synthesis refresh ──────────────────────────────────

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

// ── ICP Positioning Matrix refresh ───────────────────────────

export async function refreshPositioningMatrix(
  scanId: string,
  result: import("../types/index.js").CompetitorAnalysis,
  userCompany: import("../types/index.js").UserCompany
): Promise<void> {
  logger.info("Generating ICP positioning matrix", { scanId });

  const { generatePositioningMatrix } = await import("../agent/icpPositioning.js");
  const matrix = await generatePositioningMatrix(result, userCompany);
  if (!matrix) {
    logger.warn("ICP positioning matrix returned null", { scanId });
    return;
  }

  const updatedResult = { ...result, positioning_matrix: matrix };
  await updateScanResult(scanId, updatedResult);

  logger.info("ICP positioning matrix saved", {
    scanId,
    winConditions: matrix.win_conditions.length,
    lossConditions: matrix.loss_conditions.length,
  });
}
