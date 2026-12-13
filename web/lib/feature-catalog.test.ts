import { describe, expect, it } from "vitest";
import { FEATURES, FEATURE_LIMITATIONS, FEATURE_REQUIREMENTS } from "./feature-catalog";

describe("public feature catalog contract", () => {
  it("provides unique readable anchors and one leading featured entry", () => {
    expect(new Set(FEATURES.map((feature) => feature.id)).size).toBe(FEATURES.length);
    for (const feature of FEATURES) expect(feature.id).toMatch(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
    const featured = FEATURES.filter((feature) => feature.featured);
    expect(featured).toHaveLength(1);
    expect(FEATURES[0]).toBe(featured[0]);
    expect(featured[0]).toMatchObject({ id: "post-workout-reports", status: "new" });
  });

  it("keeps entries within presentation limits and resolves every requirement", () => {
    for (const feature of FEATURES) {
      expect(feature.title.length).toBeGreaterThan(0);
      expect(feature.title.length).toBeLessThanOrEqual(48);
      expect(feature.summary.length).toBeGreaterThan(0);
      expect(feature.summary.length).toBeLessThanOrEqual(160);
      expect(feature.details.length).toBeGreaterThanOrEqual(2);
      expect(feature.details.length).toBeLessThanOrEqual(4);
      expect(feature.details.every((detail) => detail.trim().length > 0 && detail.length <= 180)).toBe(true);
      expect(new Set(feature.requirements).size).toBe(feature.requirements.length);
      for (const requirement of feature.requirements) {
        expect(FEATURE_REQUIREMENTS[requirement].label.trim()).not.toBe("");
        expect(FEATURE_REQUIREMENTS[requirement].description.trim()).not.toBe("");
      }
    }
  });

  it("makes setup requirements explicit rather than treating a public page as public app access", () => {
    for (const feature of FEATURES) expect(feature.requirements).toContain("invite");
    expect(FEATURES[0].requirements).toEqual(["invite", "hevy-connection", "workout-reports"]);
    expect(FEATURE_REQUIREMENTS["hevy-connection"].description).toContain("approve access");
    expect(FEATURE_REQUIREMENTS["workout-reports"].description).toContain("no webhook copy-pasting");
    expect(FEATURE_REQUIREMENTS.invite.description).toContain("invite-only");
    expect(FEATURE_LIMITATIONS.join(" ")).toContain("Everyone can browse this page");
  });

  it("describes reports and opt-in browser notifications without promising email or guaranteed outcomes", () => {
    const copy = FEATURES.flatMap((feature) => [feature.title, feature.summary, ...feature.details]).join(" ");
    expect(copy).not.toMatch(/\bemail notifications?\b|\boffline\b|\bguaranteed\b|\bsubscription tiers?\b/i);
    expect(FEATURES[0].details.join(" ")).toContain("optional browser notifications on supported devices");
    expect(FEATURES[0].details.join(" ")).toContain("Tap Felt strong, Tough day or Plan my next session");
    expect(FEATURE_LIMITATIONS.join(" ")).toContain("device support and permission");
    expect(FEATURE_LIMITATIONS.join(" ")).toContain("not historical backfill");
    expect(FEATURE_LIMITATIONS.join(" ")).not.toContain("features require Hevy Pro");
    expect(FEATURE_LIMITATIONS.join(" ")).toContain("Report emails are not available");
    expect(FEATURE_LIMITATIONS.join(" ")).toContain("not medical assessments");
  });
});
