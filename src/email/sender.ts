// ─────────────────────────────────────────────────────────────
// RivalHQ — Email Sender (Resend via plain fetch)
//
// Optional feature: if RESEND_API_KEY is not configured, all
// send calls return false and log a warning. The app runs
// fully without email configured.
// ─────────────────────────────────────────────────────────────

import { config } from "../config/index.js";
import { logger } from "../utils/logger.js";

const RESEND_API_URL = "https://api.resend.com/emails";
const DEFAULT_FROM = "RivalHQ <digest@rivalhq.com>";

export async function sendEmail(
  to: string,
  subject: string,
  html: string
): Promise<boolean> {
  if (!config.RESEND_API_KEY) {
    logger.warn("Email not configured — set RESEND_API_KEY to enable digest emails");
    return false;
  }

  const fromAddress = config.RESEND_FROM_EMAIL
    ? `RivalHQ <${config.RESEND_FROM_EMAIL}>`
    : DEFAULT_FROM;

  try {
    const response = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.RESEND_API_KEY}`,
      },
      body: JSON.stringify({ from: fromAddress, to, subject, html }),
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      logger.error("Resend API error", { status: response.status, body });
      return false;
    }

    logger.info("Email sent", { to, subject });
    return true;
  } catch (err) {
    logger.error("Email send failed", { error: String(err) });
    return false;
  }
}
