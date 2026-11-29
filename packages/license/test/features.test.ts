import { describe, expect, it } from "vitest";
import {
  EDITION_FEATURES,
  EDITION_QUOTAS,
  EDITIONS,
  FEATURE_LABELS,
  FEATURES,
  PAID_FEATURES,
  UNLIMITED,
  editionHas,
  isFeature,
  isPaidFeature,
  withinQuota,
} from "../src";

describe("editions", () => {
  it("lets any number of people use Community, each in a team of their own, with no paid features", () => {
    expect(EDITION_QUOTAS.community.users).toBe(UNLIMITED);
    expect(EDITION_QUOTAS.community.membersPerTeam).toBe(1);
    expect(EDITION_QUOTAS.community.teamsPerUser).toBe(1);
    for (const feature of PAID_FEATURES) expect(editionHas("community", feature)).toBe(false);
  });

  it("gives Registered its extras but none of the paid features", () => {
    expect(editionHas("registered", "automation_folders")).toBe(true);
    expect(editionHas("registered", "run_history_search")).toBe(true);
    for (const feature of PAID_FEATURES) expect(editionHas("registered", feature)).toBe(false);
  });

  it("gives Paid every feature and any team size", () => {
    for (const feature of FEATURES) expect(editionHas("paid", feature)).toBe(true);
    expect(EDITION_QUOTAS.paid.membersPerTeam).toBe(UNLIMITED);
    expect(EDITION_QUOTAS.paid.teamsPerUser).toBe(UNLIMITED);
  });

  it("only lists known features, each edition building on the one before", () => {
    for (const edition of EDITIONS)
      for (const f of EDITION_FEATURES[edition]) expect(isFeature(f)).toBe(true);
    expect(EDITION_FEATURES.registered).toEqual(
      expect.arrayContaining([...EDITION_FEATURES.community]),
    );
    expect(EDITION_FEATURES.paid).toEqual(expect.arrayContaining([...EDITION_FEATURES.registered]));
  });

  it("names every feature in Title Case", () => {
    for (const feature of FEATURES)
      expect(FEATURE_LABELS[feature]).toMatch(/^([A-Z][a-z]*)( [A-Z][a-z]*)*$/);
  });

  it("knows paid features and quotas", () => {
    expect(isPaidFeature("approvals")).toBe(true);
    expect(isPaidFeature("automation_folders")).toBe(false);
    expect(isFeature("teleport")).toBe(false);
    expect(withinQuota(1, 0)).toBe(true);
    expect(withinQuota(1, 1)).toBe(false);
    expect(withinQuota(UNLIMITED, 10_000)).toBe(true);
  });
});
