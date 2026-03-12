// ─────────────────────────────────────────────────────────────
// RivalHQ — Digest Send Cycle
//
// Called hourly by the scheduler. For each org with digest enabled,
// checks if it's time to send, gathers significant scan data since
// last send, builds the email, and dispatches it via Resend.
// ─────────────────────────────────────────────────────────────

import {
  getOrgsForDigest,
  getRecentSignificantScans,
  markDigestSent,
  getOrgOwnerEmail,
  getMarketAnalysis,
  getUserCompany,
} from "../storage/index.js";
import { buildDigest } from "./digest.js";
import type { DigestCompetitor } from "./digest.js";
import { sendEmail } from "./sender.js";
import { config } from "../config/index.js";
import { logger } from "../utils/logger.js";

const DAILY_THRESHOLD_MS  = 23 * 60 * 60 * 1000;  // 23 hours
const WEEKLY_THRESHOLD_MS = 6 * 24 * 60 * 60 * 1000; // 6 days

function isDue(frequency: string, lastSentAt: Date | null): boolean {
  if (!lastSentAt) return true;  // never sent → send now
  const ageMs = Date.now() - lastSentAt.getTime();
  if (frequency === "daily")  return ageMs >= DAILY_THRESHOLD_MS;
  if (frequency === "weekly") return ageMs >= WEEKLY_THRESHOLD_MS;
  return false;
}

export async function runDigestCycle(): Promise<void> {
  const orgs = await getOrgsForDigest();
  if (orgs.length === 0) return;

  logger.info("Digest cycle started", { orgsWithDigest: orgs.length });

  for (const org of orgs) {
    if (!isDue(org.frequency, org.lastSentAt)) {
      logger.debug("Digest not due yet", {
        orgId: org.orgId,
        frequency: org.frequency,
        lastSentAt: org.lastSentAt?.toISOString() ?? "never",
      });
      continue;
    }

    try {
      await sendDigestForOrg(org.orgId, org.frequency as "daily" | "weekly", org.lastSentAt);
    } catch (err) {
      logger.error("Failed to send digest for org", { orgId: org.orgId, error: String(err) });
    }
  }
}

async function sendDigestForOrg(
  orgId: string,
  frequency: "daily" | "weekly",
  lastSentAt: Date | null
): Promise<void> {
  // Determine the lookback window — use lastSentAt if available, else 7 days
  const since = lastSentAt ?? new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [scans, marketAnalysis, userCompany, ownerEmail] = await Promise.all([
    getRecentSignificantScans(orgId, since),
    getMarketAnalysis(orgId),
    getUserCompany(orgId),
    getOrgOwnerEmail(orgId),
  ]);

  if (scans.length === 0) {
    logger.info("Digest skipped — no significant changes since last send", { orgId });
    return;
  }

  if (!ownerEmail) {
    logger.warn("Digest skipped — no owner email found", { orgId });
    return;
  }

  if (!userCompany) {
    logger.warn("Digest skipped — no company profile", { orgId });
    return;
  }

  // Build competitor payloads from scan results
  const competitors: DigestCompetitor[] = scans
    .filter((s) => s.result != null)
    .map((s) => {
      const result = s.result!;
      return {
        name: result.competitor_name,
        base_url: result.base_url,
        change_headline: result.change_report?.headline ?? "Activity detected",
        change_score: result.change_report?.change_score ?? s.change_score ?? 20,
        top_signals: result.signals.slice(0, 3),
        summary: result.summary,
      };
    });

  if (competitors.length === 0) {
    logger.info("Digest skipped — scan results not available", { orgId });
    return;
  }

  const digestPayload: Parameters<typeof buildDigest>[0] = {
    orgName: userCompany.name,
    period: frequency,
    competitors,
    appUrl: config.BETTER_AUTH_URL,
  };
  if (marketAnalysis) digestPayload.marketAnalysis = marketAnalysis;

  const { subject, html } = buildDigest(digestPayload);

  const sent = await sendEmail(ownerEmail, subject, html);

  if (sent) {
    await markDigestSent(orgId);
    logger.info("Digest sent", {
      orgId,
      to: ownerEmail,
      competitorCount: competitors.length,
      frequency,
    });
  }
}
