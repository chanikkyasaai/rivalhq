import { describe, it, expect } from "vitest";
import { buildGoal, getBrowserProfile, getSourceUrl } from "../src/agent/extractor.js";
import type { DataSource } from "../src/types/index.js";

describe("buildGoal", () => {
  const allSources: DataSource[] = [
    "pricing", "jobs", "changelog", "reviews_g2", "reviews_trustpilot",
    "blog", "news", "reddit", "producthunt", "crunchbase", "linkedin_company",
    "features", "customers", "integrations",
  ];

  it("returns a non-empty goal for every known source", () => {
    for (const source of allSources) {
      const goal = buildGoal(source);
      expect(goal.length).toBeGreaterThan(20);
    }
  });

  it("returns fallback for unknown source", () => {
    const goal = buildGoal("unknown_source" as DataSource);
    expect(goal).toContain("JSON");
  });
});

describe("getBrowserProfile", () => {
  it("returns stealth for external review platforms", () => {
    expect(getBrowserProfile("reviews_g2")).toBe("stealth");
    expect(getBrowserProfile("reviews_trustpilot")).toBe("stealth");
    expect(getBrowserProfile("reddit")).toBe("stealth");
  });

  it("returns lite for internal pages", () => {
    expect(getBrowserProfile("pricing")).toBe("lite");
    expect(getBrowserProfile("jobs")).toBe("lite");
    expect(getBrowserProfile("features")).toBe("lite");
    expect(getBrowserProfile("customers")).toBe("lite");
    expect(getBrowserProfile("integrations")).toBe("lite");
  });
});

describe("getSourceUrl", () => {
  const base = "https://example.com";
  const name = "Example Corp";

  it("builds correct G2 search URL using domain", () => {
    const url = getSourceUrl(base, "reviews_g2", name);
    expect(url).toContain("g2.com");
    expect(url).toContain("example.com");
  });

  it("builds correct Trustpilot search URL using domain", () => {
    const url = getSourceUrl(base, "reviews_trustpilot", name);
    expect(url).toContain("trustpilot.com");
  });

  it("appends /pricing for pricing source", () => {
    const url = getSourceUrl(base, "pricing", name);
    expect(url).toBe("https://example.com/pricing");
  });

  it("appends /features for features source", () => {
    const url = getSourceUrl(base, "features", name);
    expect(url).toBe("https://example.com/features");
  });

  it("appends /customers for customers source", () => {
    const url = getSourceUrl(base, "customers", name);
    expect(url).toBe("https://example.com/customers");
  });

  it("appends /integrations for integrations source", () => {
    const url = getSourceUrl(base, "integrations", name);
    expect(url).toBe("https://example.com/integrations");
  });
});
