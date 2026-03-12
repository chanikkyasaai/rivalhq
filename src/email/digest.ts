// ─────────────────────────────────────────────────────────────
// RivalHQ — Email Digest Builder (pure function, no AI, no I/O)
//
// Formats existing scan data (change reports, signals, summaries,
// market analysis) into a clean HTML email. No new AI calls needed
// — all content was already generated during the scan pipeline.
// ─────────────────────────────────────────────────────────────

import type { StrategicSignal, MarketAnalysis } from "../types/index.js";

// ── Types ─────────────────────────────────────────────────────

export interface DigestCompetitor {
  name: string;
  base_url: string;
  change_headline: string;
  change_score: number;
  top_signals: StrategicSignal[];
  summary: string;
}

export interface DigestPayload {
  orgName: string;
  period: "daily" | "weekly";
  competitors: DigestCompetitor[];   // only those with has_significant_changes = true
  marketAnalysis?: MarketAnalysis;
  appUrl: string;
}

// ── Helpers ───────────────────────────────────────────────────

function esc(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function severityColor(severity: string): string {
  switch (severity) {
    case "critical": return "#dc2626";
    case "high":     return "#d97706";
    case "medium":   return "#2563eb";
    default:         return "#6b7280";
  }
}

function changeScoreLabel(score: number): { label: string; color: string } {
  if (score >= 70) return { label: "Major Changes", color: "#dc2626" };
  if (score >= 40) return { label: "Significant Changes", color: "#d97706" };
  return { label: "Minor Changes", color: "#2563eb" };
}

function formatDate(): string {
  return new Date().toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

// ── Competitor section ────────────────────────────────────────

function renderCompetitorSection(comp: DigestCompetitor, appUrl: string): string {
  const { label, color } = changeScoreLabel(comp.change_score);
  const topSignals = comp.top_signals.slice(0, 3);

  const signalRows = topSignals
    .map(
      (s) => `
        <tr>
          <td style="padding:6px 0;vertical-align:top">
            <span style="display:inline-block;padding:2px 7px;border-radius:3px;font-size:10px;font-weight:700;letter-spacing:0.05em;text-transform:uppercase;background:${severityColor(s.severity)}20;color:${severityColor(s.severity)};font-family:monospace">${esc(s.severity)}</span>
          </td>
          <td style="padding:6px 0 6px 10px;vertical-align:top;font-size:14px;color:#1a1a2e">
            <strong>${esc(s.title)}</strong><br>
            <span style="color:#6b7280;font-size:13px">${esc(s.description)}</span>
          </td>
        </tr>`
    )
    .join("");

  return `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden">
      <tr>
        <td style="padding:16px 20px;background:#f9fafb;border-bottom:1px solid #e5e7eb">
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td>
                <span style="font-size:16px;font-weight:700;color:#1a1a2e">${esc(comp.name)}</span>
                <span style="font-size:12px;color:#9ca3af;margin-left:8px">${esc(comp.base_url)}</span>
              </td>
              <td align="right">
                <span style="display:inline-block;padding:3px 10px;border-radius:4px;font-size:11px;font-weight:700;background:${color}20;color:${color}">${esc(label)} · ${comp.change_score}/100</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 20px">
          <p style="margin:0 0 12px;font-size:13px;color:#374151;font-style:italic">${esc(comp.change_headline)}</p>
          ${topSignals.length > 0 ? `
          <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:12px">
            ${signalRows}
          </table>` : ""}
          <p style="margin:0 0 12px;font-size:13px;color:#4b5563;line-height:1.5">${esc(comp.summary)}</p>
          <a href="${esc(appUrl)}/#/warroom" style="display:inline-block;padding:8px 16px;background:#1a1a2e;color:#ffffff;text-decoration:none;border-radius:5px;font-size:13px;font-weight:600">View Full Analysis →</a>
        </td>
      </tr>
    </table>`;
}

// ── Market section ────────────────────────────────────────────

function renderMarketSection(market: MarketAnalysis): string {
  return `
    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:24px;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden">
      <tr>
        <td style="padding:16px 20px;background:#f0fdf4;border-bottom:1px solid #e5e7eb">
          <span style="font-size:15px;font-weight:700;color:#166534">Market Overview</span>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 20px">
          <p style="margin:0 0 12px;font-size:14px;color:#374151;line-height:1.5">${esc(market.overall_narrative)}</p>
          <table width="100%" cellpadding="0" cellspacing="0" style="background:#f0fdf4;border-radius:6px">
            <tr>
              <td style="padding:12px 16px">
                <span style="font-size:11px;font-weight:700;color:#166534;text-transform:uppercase;letter-spacing:0.05em">Your best opportunity</span><br>
                <span style="font-size:13px;color:#1a1a2e;margin-top:4px;display:block">${esc(market.your_best_opportunity)}</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`;
}

// ── Main export ───────────────────────────────────────────────

export function buildDigest(payload: DigestPayload): { subject: string; html: string } {
  const periodLabel = payload.period === "daily" ? "Daily" : "Weekly";
  const competitorCount = payload.competitors.length;
  const subject =
    competitorCount === 1
      ? `${periodLabel} Intel: ${payload.competitors[0]?.name ?? "Competitor"} had significant activity`
      : `${periodLabel} Intel: ${competitorCount} competitor${competitorCount !== 1 ? "s" : ""} had significant changes`;

  const competitorSections = payload.competitors
    .map((c) => renderCompetitorSection(c, payload.appUrl))
    .join("");

  const marketSection = payload.marketAnalysis
    ? renderMarketSection(payload.marketAnalysis)
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:24px 0">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">

          <!-- Header -->
          <tr>
            <td style="padding:0 0 20px">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#1a1a2e;border-radius:8px;padding:24px">
                <tr>
                  <td>
                    <span style="font-size:20px;font-weight:800;color:#ffffff;letter-spacing:-0.02em">RivalHQ</span>
                    <span style="font-size:12px;color:#6b7280;margin-left:12px;font-family:monospace">${esc(periodLabel.toUpperCase())} DIGEST</span>
                  </td>
                  <td align="right">
                    <span style="font-size:11px;color:#9ca3af">${esc(formatDate())}</span>
                  </td>
                </tr>
                <tr>
                  <td colspan="2" style="padding-top:12px">
                    <span style="font-size:14px;color:#9ca3af">${esc(payload.orgName)} — competitive intelligence update</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Summary line -->
          <tr>
            <td style="padding:0 0 20px">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;border:1px solid #e5e7eb">
                <tr>
                  <td style="padding:14px 20px">
                    <span style="font-size:14px;color:#374151"><strong>${competitorCount} competitor${competitorCount !== 1 ? "s" : ""}</strong> had significant activity since your last digest.</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Competitor sections -->
          <tr>
            <td>
              ${competitorSections}
            </td>
          </tr>

          <!-- Market section -->
          ${marketSection ? `<tr><td>${marketSection}</td></tr>` : ""}

          <!-- Footer -->
          <tr>
            <td style="padding:20px 0 0">
              <table width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:8px;border:1px solid #e5e7eb">
                <tr>
                  <td style="padding:16px 20px" align="center">
                    <a href="${esc(payload.appUrl)}/#/warroom" style="font-size:13px;color:#1a1a2e;text-decoration:none;font-weight:600">Open War Room</a>
                    <span style="color:#d1d5db;margin:0 8px">·</span>
                    <a href="${esc(payload.appUrl)}/#/settings" style="font-size:13px;color:#6b7280;text-decoration:none">Manage email preferences</a>
                  </td>
                </tr>
                <tr>
                  <td style="padding:0 20px 16px" align="center">
                    <span style="font-size:11px;color:#9ca3af">You're receiving this because you enabled email digests in RivalHQ settings.</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html };
}
