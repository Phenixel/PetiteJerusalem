import { describe, expect, it } from "vitest";
import {
  activeDevices,
  axisOf,
  downloadsIn,
  downloadTrend,
  parseStats,
  topCountries,
  weeklyDownloads,
} from "../services/adminStats";

/** The figures of /admin/statistiques (docs/statistiques.md). */

const NOW = Date.UTC(2026, 11, 22, 12);

const stats = parseStats({
  ios: {
    days: { "2026-12-21": { FR: 2 }, "2026-11-23": { FR: 1 }, "2026-11-22": { US: 4 } },
    updatedAt: new Date(NOW),
  },
  android: {
    days: { "2026-12-08": { FR: 3, IL: 1 } },
    active: { "2026-12-07": 148, "2026-12-08": 150 },
    error: { message: "403" },
  },
});

describe("reading the documents", () => {
  it("tells a source never read from one that failed", () => {
    expect(stats.ios).toMatchObject({ updatedAt: NOW, error: null });
    expect(stats.android).toMatchObject({ updatedAt: 0, error: "403" });
    expect(stats.usage).toMatchObject({ updatedAt: 0, error: null, days: {} });
    expect(stats.reviews.ios).toMatchObject({ items: [], rating: null });
  });
});

describe("downloads", () => {
  it("adds up since the launch, and compares thirty days with the thirty before", () => {
    expect(downloadsIn(stats.ios.days)).toBe(7);
    // Nov 23 is the first of the last thirty days, Nov 22 the last of those before.
    const { days } = stats.ios;
    const read = { ...days, "2026-12-22": {} };
    expect(downloadTrend(read)).toEqual({ current: 3, previous: 4 });
    // Ended on the last day read, whatever today is: a late store is not a drop.
    expect(downloadTrend(days)).toEqual({ current: 7, previous: 0 });
    expect(downloadTrend({})).toEqual({ current: 0, previous: 0 });
  });

  it("groups by week from Monday, and keeps the empty weeks", () => {
    const weeks = weeklyDownloads(stats);
    expect(weeks.map((week) => [week.day, week.values.ios, week.values.android])).toEqual([
      ["2026-11-16", 4, 0],
      ["2026-11-23", 1, 0],
      ["2026-11-30", 0, 0],
      ["2026-12-07", 0, 4],
      ["2026-12-14", 0, 0],
      ["2026-12-21", 2, 0],
    ]);
    expect(weeklyDownloads(parseStats({}))).toEqual([]);
  });

  it("ranks the countries and folds the smallest into one row", () => {
    expect(topCountries(stats)).toEqual([
      { code: "FR", ios: 3, android: 3, total: 6 },
      { code: "US", ios: 4, android: 0, total: 4 },
      { code: "IL", ios: 0, android: 1, total: 1 },
    ]);
    expect(topCountries(stats, 2)[1]).toEqual({ code: null, ios: 4, android: 1, total: 5 });
  });

  it("gives the latest count of devices", () => {
    expect(activeDevices(stats.android)).toBe(150);
    expect(activeDevices(stats.ios)).toBeNull();
  });
});

it("rounds the axis to figures one can read", () => {
  expect(axisOf(0)).toEqual({ top: 4, step: 1 });
  expect(axisOf(47)).toEqual({ top: 60, step: 20 });
  expect(axisOf(9)).toEqual({ top: 10, step: 5 });
  for (const max of [5, 13, 99, 100, 101, 1234]) {
    const { top, step } = axisOf(max);
    expect(top).toBeGreaterThanOrEqual(max);
    expect(top / step).toBeLessThanOrEqual(4);
  }
});
