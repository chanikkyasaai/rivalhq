import { describe, it, expect } from "vitest";
import { isReconStale } from "../src/agent/recon.js";

describe("isReconStale", () => {
  it("returns false for a recent timestamp (1 hour ago)", () => {
    const recent = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    expect(isReconStale(recent)).toBe(false);
  });

  it("returns false for a timestamp 29 days ago", () => {
    const almostStale = new Date(Date.now() - 29 * 24 * 60 * 60 * 1000).toISOString();
    expect(isReconStale(almostStale)).toBe(false);
  });

  it("returns true for a timestamp 31 days ago", () => {
    const stale = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString();
    expect(isReconStale(stale)).toBe(true);
  });

  it("returns true for a very old timestamp", () => {
    const veryOld = new Date("2020-01-01").toISOString();
    expect(isReconStale(veryOld)).toBe(true);
  });
});
