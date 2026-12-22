// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  appleDownloads,
  daysBetween,
  decodePlayReport,
  mergeReviews,
  mergeStoreRatings,
  monthsBetween,
  playActiveDevices,
  playInstalls,
  playRating,
  playReview,
  usageOf,
} from "../../scripts/lib/store-stats.mjs";

/**
 * What the daily collection (scripts/collect-stats.mjs) reads in the reports
 * of the stores: a column misread would show a wrong number of downloads
 * without anything failing.
 */

const apple = (...rows: string[][]) =>
  [
    ["Provider", "SKU", "Product Type Identifier", "Units", "Country Code", "Apple Identifier"],
    ...rows,
  ]
    .map((row) => row.join("\t"))
    .join("\n");

describe("App Store sales reports", () => {
  it("counts first downloads by country, not updates, redownloads or other apps", () => {
    const report = apple(
      ["APPLE", "pj", "1F", "3", "FR", "6798778029"],
      ["APPLE", "pj", "1", "2", "FR", "6798778029"],
      ["APPLE", "pj", "1T", "1", "IL", "6798778029"],
      ["APPLE", "pj", "7F", "40", "FR", "6798778029"],
      ["APPLE", "pj", "3F", "5", "FR", "6798778029"],
      ["APPLE", "other", "1F", "9", "FR", "111"],
    );
    expect(appleDownloads(report, "6798778029")).toEqual({ FR: 5, IL: 1 });
  });

  it("reads an empty report as no download", () => {
    expect(appleDownloads("", "6798778029")).toEqual({});
  });

  it("fails by name when Apple renames a column: a day read as zero is never read again", () => {
    expect(() => appleDownloads("Apple ID\tUnits\n6798778029\t3", "6798778029")).toThrow(
      /apple identifier/,
    );
  });
});

describe("Play Console reports", () => {
  const csv = [
    "Date,Package Name,Country,Daily Device Installs,Daily User Installs",
    "2026-12-01,fr.petitejerusalem.app,FR,4,3",
    "2026-12-01,fr.petitejerusalem.app,IL,1,1",
    "2026-12-02,fr.petitejerusalem.app,FR,0,0",
  ].join("\n");

  it("reads UTF-16 files, as the Play Console writes them", () => {
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(csv, "utf16le")]);
    expect(playInstalls(decodePlayReport(utf16))).toEqual({
      "2026-12-01": { FR: 3, IL: 1 },
      "2026-12-02": {},
    });
    expect(playInstalls(decodePlayReport(Buffer.from(csv)))["2026-12-01"]).toEqual({
      FR: 3,
      IL: 1,
    });
  });

  it("fails by name when Google renames a column, rather than counting zero", () => {
    expect(() => playInstalls(csv.replace("Daily User Installs", "New users"))).toThrow(
      /daily user installs/,
    );
  });

  it("reads the devices that have the app, and the latest average rating", () => {
    expect(playActiveDevices("Date,Active Device Installs\n2026-12-01,150")).toEqual({
      "2026-12-01": 150,
    });
    const ratings =
      "Date,Daily Average Rating,Total Average Rating\n2026-12-01,NA,4.5\n2026-12-02,5,4.75";
    expect(playRating(ratings)).toEqual({ average: 4.75 });
    expect(playRating("Date,Total Average Rating\n2026-12-01,NA")).toBeNull();
  });
});

describe("reviews and ratings", () => {
  it("keeps the reviews Google no longer returns, and updates the ones it does", () => {
    const review = (seconds: number, text: string) =>
      playReview({
        reviewId: "a",
        authorName: "Sarah",
        comments: [
          { userComment: { text, starRating: 5, lastModified: { seconds: String(seconds) } } },
          { developerComment: { text: " Merci " } },
        ],
      });
    const old = { ...review(10, "ancien"), id: "android-b" };
    const merged = mergeReviews([old, review(20, "avant")], [review(30, "après")]);
    expect(merged.map((r: { id: string; text: string }) => [r.id, r.text])).toEqual([
      ["android-a", "après"],
      ["android-b", "ancien"],
    ]);
    expect(merged[0]).toMatchObject({ rating: 5, reply: "Merci", at: 30000, author: "Sarah" });
  });

  it("weighs each storefront of the App Store by its number of ratings", () => {
    expect(mergeStoreRatings([{ average: 5, count: 12 }, { average: 3, count: 4 }, null])).toEqual({
      average: 4.5,
      count: 16,
    });
    expect(mergeStoreRatings([null, { average: 0, count: 0 }])).toBeNull();
  });
});

it("walks days and months across a year's end", () => {
  expect(daysBetween("2026-12-30", "2027-01-02")).toHaveLength(4);
  expect(daysBetween("2027-01-02", "2027-01-01")).toEqual([]);
  expect(monthsBetween("2026-11-30", "2027-01-01")).toEqual(["202611", "202612", "202701"]);
});

it("folds the rows of the PostHog endpoint", () => {
  expect(
    usageOf([
      ["day", "2026-12-20", "ios", 10],
      ["day", "2026-12-20", "web", "7"],
      ["last30", "all", "all", 353],
      ["previous30", "ios", "ios", 114],
    ]),
  ).toEqual({
    days: { "2026-12-20": { ios: 10, web: 7 } },
    last30: { all: 353 },
    previous30: { ios: 114 },
  });
});
