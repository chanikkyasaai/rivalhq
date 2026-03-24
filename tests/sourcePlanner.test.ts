import { describe, it, expect } from "vitest";
import { planSources } from "../src/agent/sourcePlanner.js";
import type { UrlMap, DataSource } from "../src/types/index.js";

const MOCK_URL_MAP: UrlMap = {
  pricing_url: "https://example.com/pricing",
  careers_url: "https://example.com/careers",
  blog_url: null,
  changelog_url: "https://example.com/changelog",
  g2_url: "https://g2.com/products/example",
  trustpilot_url: null,
  producthunt_url: null,
  crunchbase_url: null,
  linkedin_url: null,
  twitter_url: null,
  features_url: "https://example.com/features",
  customers_url: null,
  integrations_url: "https://example.com/integrations",
  discovered_at: new Date().toISOString(),
};

describe("planSources", () => {
  it("uses discovered URLs when available", () => {
    const sources: DataSource[] = ["pricing", "jobs", "changelog"];
    const planned = planSources(sources, MOCK_URL_MAP, "b2b_saas", "https://example.com", "Example");
    const pricingSource = planned.find(p => p.source === "pricing");
    expect(pricingSource?.url).toBe("https://example.com/pricing");
  });

  it("falls back to guessed URL for critical sources without discovered URL", () => {
    const urlMap: UrlMap = { ...MOCK_URL_MAP, careers_url: null };
    const planned = planSources(["jobs"], urlMap, "b2b_saas", "https://example.com", "Example");
    const jobsSource = planned.find(p => p.source === "jobs");
    expect(jobsSource).toBeDefined();
    expect(jobsSource?.url).toContain("example.com");
  });

  it("skips supplemental sources without discovered URL", () => {
    const urlMap: UrlMap = { ...MOCK_URL_MAP, blog_url: null };
    const planned = planSources(["blog"], urlMap, "b2b_saas", "https://example.com", "Example");
    const blogSource = planned.find(p => p.source === "blog");
    expect(blogSource).toBeUndefined();
  });

  it("sorts by priority: critical first, then important, then supplemental", () => {
    const sources: DataSource[] = ["blog", "news", "pricing", "jobs", "changelog", "reviews_g2"];
    const urlMap: UrlMap = { ...MOCK_URL_MAP, blog_url: "https://example.com/blog" };
    const planned = planSources(sources, urlMap, "b2b_saas", "https://example.com", "Example");
    const priorities = planned.map(p => p.priority);
    const criticalEnd = priorities.lastIndexOf("critical");
    const importantStart = priorities.indexOf("important");
    const importantEnd = priorities.lastIndexOf("important");
    const supplementalStart = priorities.indexOf("supplemental");
    if (importantStart !== -1 && criticalEnd !== -1) {
      expect(criticalEnd).toBeLessThan(importantStart);
    }
    if (supplementalStart !== -1 && importantEnd !== -1) {
      expect(importantEnd).toBeLessThan(supplementalStart);
    }
  });

  it("skips G2 reviews for B2C companies", () => {
    const planned = planSources(["reviews_g2"], MOCK_URL_MAP, "b2c", "https://example.com", "Example");
    expect(planned.find(p => p.source === "reviews_g2")).toBeUndefined();
  });

  it("includes discovered features_url", () => {
    const planned = planSources(["features"], MOCK_URL_MAP, "b2b_saas", "https://example.com", "Example");
    const featuresSource = planned.find(p => p.source === "features");
    expect(featuresSource?.url).toBe("https://example.com/features");
  });

  it("uses external search URL for review platforms without discovered URL", () => {
    const urlMap: UrlMap = { ...MOCK_URL_MAP, g2_url: null };
    const planned = planSources(["reviews_g2"], urlMap, "b2b_saas", "https://example.com", "Example");
    const g2Source = planned.find(p => p.source === "reviews_g2");
    expect(g2Source).toBeDefined();
    expect(g2Source?.url).toContain("g2.com");
  });

  it("handles null urlMap gracefully", () => {
    const planned = planSources(["pricing", "jobs"], null, "b2b_saas", "https://example.com", "Example");
    expect(planned.length).toBeGreaterThan(0);
  });

  it("returns empty array for empty source list", () => {
    const planned = planSources([], MOCK_URL_MAP, "b2b_saas", "https://example.com", "Example");
    expect(planned).toHaveLength(0);
  });
});
