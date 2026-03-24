// ─────────────────────────────────────────────────────────────
// RivalHQ — Scan Scheduler (node-cron)
// Checks for due scans every 5 minutes.
// ─────────────────────────────────────────────────────────────

import cron from "node-cron";
import { getDueSchedules, markScheduleRan, createScan } from "../storage/index.js";
import { addScanJob } from "./index.js";
import { logger } from "../utils/logger.js";

export function startScheduler() {
  // Every 5 minutes
  const task = cron.schedule("*/5 * * * *", async () => {
    try {
      const now = new Date();
      const schedules = await getDueSchedules();

      const due = schedules.filter((s) => {
        if (!s.nextRunAt) return false;
        return new Date(s.nextRunAt) <= now;
      });

      if (due.length === 0) return;

      logger.info(`Scheduler: ${due.length} scan(s) due`);

      for (const schedule of due) {
        try {
          // We need the orgId from the competitor — fetch it
          const { db } = await import("../db/index.js");
          const { competitors } = await import("../db/schema.js");
          const { eq } = await import("drizzle-orm");

          const [competitor] = await db
            .select()
            .from(competitors)
            .where(eq(competitors.id, schedule.competitorId))
            .limit(1);

          if (!competitor) continue;

          const scan = await createScan(schedule.competitorId, competitor.orgId);
          await addScanJob(scan.id, schedule.competitorId, competitor.orgId);

          // Calculate next run
          const nextRun = new Date();
          if (schedule.frequency === "daily") {
            nextRun.setDate(nextRun.getDate() + 1);
          } else if (schedule.frequency === "weekly") {
            nextRun.setDate(nextRun.getDate() + 7);
          }

          await markScheduleRan(schedule.id, nextRun);
          logger.info("Scheduled scan queued", {
            competitorId: schedule.competitorId,
            scanId: scan.id,
          });
        } catch (err) {
          logger.error("Failed to queue scheduled scan", {
            scheduleId: schedule.id,
            error: String(err),
          });
        }
      }
    } catch (err) {
      logger.error("Scheduler tick failed", { error: String(err) });
    }
  });

  // Email digest scheduler — stub in demo mode (no Resend configured)
  cron.schedule("0 * * * *", async () => {
    try {
      // Only run digest if email is configured
      const { config } = await import("../config/index.js");
      if (!config.RESEND_API_KEY) return;
      const { runDigestCycle } = await import("../email/digestScheduler.js");
      await runDigestCycle();
    } catch (err) {
      logger.error("Digest cycle failed", { error: String(err) });
    }
  });

  logger.info("Scan scheduler started (every 5 minutes)");
  logger.info("Email digest scheduler started (hourly check)");
  return task;
}
