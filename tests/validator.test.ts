import { describe, it, expect } from "vitest";
import { buildDataBlocks, scoreCompleteness } from "../src/agent/validator.js";
import type { RawResult } from "../src/agent/validator.js";

describe("buildDataBlocks", () => {
  it("marks successful extractions as complete", () => {
    const results: RawResult[] = [
      {
        source: "pricing",
        url: "https://example.com/pricing",
        success: true,
        data: { tiers: [{ name: "Starter" }, { name: "Pro" }], has_free_tier: false, trial_days: 14, pricing_model: "per_seat" },
      },
    ];
    const blocks = buildDataBlocks(results);
    expect(blocks[0].status).toBe("complete");
    expect(blocks[0].source).toBe("pricing");
  });

  it("marks failed extractions", () => {
    const results: RawResult[] = [
      { source: "pricing", url: "https://example.com/pricing", success: false, data: null, error: "Timeout" },
    ];
    const blocks = buildDataBlocks(results);
    expect(blocks[0].status === "failed" || blocks[0].status === "partial").toBe(true);
  });

  it("returns one block per result", () => {
    const results: RawResult[] = [
      { source: "pricing", url: "https://example.com/pricing", success: true, data: { tiers: [] } },
      { source: "jobs", url: "https://example.com/careers", success: false, data: null },
    ];
    const blocks = buildDataBlocks(results);
    expect(blocks).toHaveLength(2);
  });
});

describe("scoreCompleteness", () => {
  it("returns sufficient tier for high-quality data", () => {
    const results: RawResult[] = [
      { source: "pricing", url: "https://example.com/pricing", success: true, data: { tiers: [{ name: "Starter", price_monthly: 49, features: ["a"] }, { name: "Pro", price_monthly: 99, features: ["a","b","c"] }], has_free_tier: false, trial_days: 14, pricing_model: "per_seat" } },
      { source: "jobs", url: "https://example.com/careers", success: true, data: { total_open_roles: 25, department_breakdown: { Engineering: 10 }, notable_roles: [], is_actively_hiring: true } },
      { source: "changelog", url: "https://example.com/changelog", success: true, data: { recent_releases: [{ title: "v2", date: "2024-01", type: "feature", summary: "new stuff" }, { title: "v1.9", date: "2023-12", type: "improvement", summary: "fixes" }, { title: "v1.8", date: "2023-11", type: "fix", summary: "bug" }, { title: "v1.7", date: "2023-10", type: "feature", summary: "auth" }, { title: "v1.6", date: "2023-09", type: "feature", summary: "api" }], release_velocity: 4, recent_focus_areas: ["AI"] } },
    ];
    const blocks = buildDataBlocks(results);
    const { tier } = scoreCompleteness(blocks);
    expect(tier).toBe("sufficient");
  });

  it("returns insufficient for all failures", () => {
    const results: RawResult[] = [
      { source: "pricing", url: "https://example.com/pricing", success: false, data: null },
      { source: "jobs", url: "https://example.com/careers", success: false, data: null },
    ];
    const blocks = buildDataBlocks(results);
    const { tier, score } = scoreCompleteness(blocks);
    expect(tier).toBe("insufficient");
    expect(score).toBeLessThan(30);
  });

  it("returns score between 0 and 100", () => {
    const results: RawResult[] = [
      { source: "pricing", url: "https://example.com/pricing", success: true, data: { tiers: [], has_free_tier: true } },
    ];
    const blocks = buildDataBlocks(results);
    const { score } = scoreCompleteness(blocks);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
  });
});
