// ─────────────────────────────────────────────────────────────
// RivalHQ — Utilities
// ─────────────────────────────────────────────────────────────

import { randomBytes } from "crypto";

export function generateId(prefix = "scan"): string {
  const ts = Date.now().toString(36);
  const rand = randomBytes(4).toString("hex");
  return `${prefix}_${ts}_${rand}`;
}

export function normalizeUrl(raw: string): string {
  let url = raw.trim();
  if (!url.startsWith("http://") && !url.startsWith("https://")) {
    url = `https://${url}`;
  }
  return url.replace(/\/$/, "");
}

export function isValidUrl(url: string): boolean {
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

// Block SSRF targets — private/loopback ranges
export function checkSSRF(url: string): boolean {
  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return false; // invalid URL is blocked
  }

  const blocked = [
    /^localhost$/i,
    /^127\./,
    /^10\./,
    /^192\.168\./,
    /^172\.(1[6-9]|2[0-9]|3[01])\./,
    /^169\.254\./,
    /^::1$/,
    /^fc00:/i,
    /^fe80:/i,
  ];

  return !blocked.some((re) => re.test(hostname));
}

export function sanitizeString(input: string, maxLength = 4096): string {
  return String(input)
    .replace(/<[^>]*>/g, "")  // strip HTML tags
    .replace(/\0/g, "")        // strip null bytes
    .slice(0, maxLength)
    .trim();
}

export function sanitizeUrl(raw: string): string | null {
  const normalized = normalizeUrl(raw);
  try {
    const url = new URL(normalized);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    if (!checkSSRF(normalized)) return null;
    return normalized;
  } catch {
    return null;
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withTimeout<T>(
  fn: () => Promise<T>,
  ms: number,
  timeoutMessage = "Operation timed out"
): Promise<T> {
  return Promise.race([
    fn(),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error(timeoutMessage)), ms)
    ),
  ]);
}
