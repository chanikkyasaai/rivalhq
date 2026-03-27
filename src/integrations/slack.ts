// ─────────────────────────────────────────────────────────────
// RivalHQ — Slack Integration
//
// Sends competitive intelligence alerts to Slack via
// incoming webhooks. No SDK — plain fetch to the webhook URL.
//
// Activated when SLACK_WEBHOOK_URL is set in .env.
// Gracefully no-ops without it (logs warning, no crash).
// ─────────────────────────────────────────────────────────────

import { config } from "../config/index.js";
import { logger } from "../utils/logger.js";
import type { StrategicSignal, CompetitorAnalysis } from "../types/index.js";

// Slack block kit color by severity
const SEVERITY_COLOR: Record<string, string> = {
  critical: "#FF3B30",
  high:     "#FF9500",
  medium:   "#007AFF",
  low:      "#8E8E93",
};

// Emoji prefix for signal type
const TYPE_EMOJI: Record<string, string> = {
  pricing_change:           "💰",
  aggressive_hiring:        "🚀",
  product_acceleration:     "⚡",
  enterprise_push:          "🏢",
  funding_signal:           "💵",
  market_expansion:         "🌍",
  customer_dissatisfaction: "😤",
  your_opportunity:         "🎯",
  competitor_weakness:      "🔓",
  technology_bet:           "🤖",
  channel_shift:            "🔄",
  partnership_signal:       "🤝",
  brand_repositioning:      "🎨",
};

interface SlackPayload {
  text: string;
  attachments?: SlackAttachment[];
  blocks?: unknown[];
}

interface SlackAttachment {
  color: string;
  blocks: unknown[];
  fallback: string;
}

export async function sendSlackAlert(payload: SlackPayload, webhookOverride?: string): Promise<boolean> {
  const webhookUrl = webhookOverride ?? config.SLACK_WEBHOOK_URL;
  if (!webhookUrl) {
    logger.warn("Slack webhook not configured — skipping notification");
    return false;
  }

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      logger.warn("Slack webhook returned error", { status: res.status, body });
      return false;
    }

    logger.info("Slack notification sent");
    return true;
  } catch (err) {
    logger.warn("Slack notification failed", { error: String(err) });
    return false;
  }
}

// ── High-priority signal alert ─────────────────────────────────
// Called when a scan completes and contains critical/high signals.

export async function sendCriticalSignalAlert(
  analysis: CompetitorAnalysis,
  topSignals: StrategicSignal[],
  webhookOverride?: string
): Promise<boolean> {
  const criticalSignals = topSignals.filter(s => s.severity === "critical" || s.severity === "high");
  if (criticalSignals.length === 0) return false;

  const signal = criticalSignals[0]!; // lead with the #1 signal
  const emoji = TYPE_EMOJI[signal.type] ?? "⚠️";
  const color = SEVERITY_COLOR[signal.severity] ?? "#8E8E93";

  const evidenceLines = (signal.evidence ?? []).slice(0, 2)
    .map(e => `• ${e}`)
    .join("\n");

  const payload: SlackPayload = {
    text: `${emoji} *${signal.severity.toUpperCase()} Signal Detected* — ${analysis.competitor_name}`,
    attachments: [
      {
        color,
        fallback: `${signal.severity.toUpperCase()}: ${signal.title}`,
        blocks: [
          {
            type: "section",
            text: {
              type: "mrkdwn",
              text: `*${signal.title}*\n${signal.description}`,
            },
          },
          ...(evidenceLines ? [{
            type: "section",
            text: {
              type: "mrkdwn",
              text: `*Evidence:*\n${evidenceLines}`,
            },
          }] : []),
          ...(signal.recommended_action ? [{
            type: "section",
            text: {
              type: "mrkdwn",
              text: `*Suggested action:* ${signal.recommended_action}`,
            },
          }] : []),
          {
            type: "context",
            elements: [
              {
                type: "mrkdwn",
                text: `RivalHQ · ${analysis.competitor_name} · ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · ${criticalSignals.length} signal${criticalSignals.length > 1 ? "s" : ""} detected`,
              },
            ],
          },
        ],
      },
    ],
  };

  return sendSlackAlert(payload, webhookOverride);
}

// ── Weekly/daily digest summary alert ─────────────────────────

export interface SlackDigestEntry {
  competitorName: string;
  headline: string;
  changeScore: number;
  topSignalTitle: string;
  topSignalSeverity: string;
}

export async function sendSlackDigestSummary(
  orgName: string,
  entries: SlackDigestEntry[]
): Promise<boolean> {
  if (entries.length === 0) return false;

  const lines = entries.map(e => {
    const bar = e.changeScore >= 60 ? "🔴" : e.changeScore >= 20 ? "🟡" : "🟢";
    return `${bar} *${e.competitorName}* — ${e.topSignalTitle} (${e.topSignalSeverity.toUpperCase()})`;
  }).join("\n");

  const payload: SlackPayload = {
    text: `📊 *RivalHQ Weekly Brief — ${orgName}*`,
    attachments: [
      {
        color: "#1C1C1E",
        fallback: `RivalHQ weekly brief for ${orgName}`,
        blocks: [
          {
            type: "section",
            text: {
              type: "mrkdwn",
              text: `*${entries.length} competitor${entries.length > 1 ? "s" : ""} with significant activity:*\n\n${lines}`,
            },
          },
          {
            type: "context",
            elements: [
              {
                type: "mrkdwn",
                text: `RivalHQ · Open your war room for full analysis →`,
              },
            ],
          },
        ],
      },
    ],
  };

  return sendSlackAlert(payload);
}
