/**
 * The figures of /admin/statistiques, from the `stats` documents the CI
 * writes once a day (scripts/collect-stats.mjs, docs/statistiques.md). Pure:
 * no Firebase here, tested in src/__tests__/adminStats.test.ts.
 */
import { millisOf } from "./support";

export type Store = "ios" | "android";
export type Platform = Store | "web";
export const STORES: Store[] = ["ios", "android"];
export const PLATFORMS: Platform[] = ["ios", "android", "web"];

/** « 2026-12-22 » → country → downloads. */
export type DownloadDays = Record<string, Record<string, number>>;

export interface StatsSource {
  /** Last successful reading, in milliseconds; 0 when it never happened. */
  updatedAt: number;
  /** Why the last reading failed, or null when it went through. */
  error: string | null;
}

export interface StoreStats extends StatsSource {
  days: DownloadDays;
  /** Android only: devices that have the app, day by day. */
  active: Record<string, number>;
}

export interface StoreReview {
  id: string;
  store: Store;
  rating: number;
  title: string;
  text: string;
  author: string;
  at: number;
  reply: string;
}

export interface ReviewStats extends StatsSource {
  items: StoreReview[];
  rating: { average: number; count: number | null } | null;
}

export interface UsageStats extends StatsSource {
  days: Record<string, Partial<Record<Platform, number>>>;
  last30: Partial<Record<Platform | "all", number>>;
  previous30: Partial<Record<Platform | "all", number>>;
}

export interface AdminStats {
  ios: StoreStats;
  android: StoreStats;
  usage: UsageStats;
  reviews: Record<Store, ReviewStats>;
}

type Doc = Record<string, unknown> | undefined;
const record = <T>(value: unknown): Record<string, T> =>
  value && typeof value === "object" ? (value as Record<string, T>) : {};

function sourceOf(doc: Doc): StatsSource {
  const error = record<unknown>(doc?.error);
  return {
    updatedAt: millisOf(doc?.updatedAt),
    error: typeof error.message === "string" ? error.message : null,
  };
}

const storeOf = (doc: Doc): StoreStats => ({
  ...sourceOf(doc),
  days: record(doc?.days),
  active: record(doc?.active),
});

function reviewsOf(doc: Doc): ReviewStats {
  const rating = record<unknown>(doc?.rating);
  return {
    ...sourceOf(doc),
    items: Array.isArray(doc?.items) ? (doc.items as StoreReview[]) : [],
    rating:
      typeof rating.average === "number"
        ? {
            average: rating.average,
            count: typeof rating.count === "number" ? rating.count : null,
          }
        : null,
  };
}

/** The `stats` collection, by document id; a missing one reads as empty. */
export function parseStats(docs: Record<string, Doc>): AdminStats {
  return {
    ios: storeOf(docs.ios),
    android: storeOf(docs.android),
    usage: {
      ...sourceOf(docs.usage),
      days: record(docs.usage?.days),
      last30: record(docs.usage?.last30),
      previous30: record(docs.usage?.previous30),
    },
    reviews: { ios: reviewsOf(docs.reviewsIos), android: reviewsOf(docs.reviewsAndroid) },
  };
}

const sum = (values: number[]) => values.reduce((total, n) => total + n, 0);
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const DAY_MS = 86_400_000;

/** Downloads from `from` to `to`, both included; without bounds, since the launch. */
export function downloadsIn(days: DownloadDays, from = "", to = "9999"): number {
  return sum(
    Object.entries(days)
      .filter(([day]) => day >= from && day <= to)
      .flatMap(([, countries]) => Object.values(countries)),
  );
}

const TREND_DAYS = 30;

/**
 * The last thirty days read, and the thirty before. They end on the last day
 * the store reported, not today: Google is several days late, and counting
 * those as empty would show a drop that never happened.
 */
export function downloadTrend(days: DownloadDays): { current: number; previous: number } {
  const last = Date.parse(Object.keys(days).sort().pop() ?? "");
  if (Number.isNaN(last)) return { current: 0, previous: 0 };
  const back = (n: number) => isoDay(last - n * DAY_MS);
  return {
    current: downloadsIn(days, back(TREND_DAYS - 1)),
    previous: downloadsIn(days, back(2 * TREND_DAYS - 1), back(TREND_DAYS)),
  };
}

export interface ChartPoint<K extends string = string> {
  /** First day of the bucket (« 2026-12-21 »). */
  day: string;
  values: Record<K, number>;
}

/** The Monday of a day's week. */
function weekOf(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  return isoDay(date.getTime() - ((date.getUTCDay() + 6) % 7) * DAY_MS);
}

/** Downloads by week and store, without a hole: a week at zero is a point too. */
export function weeklyDownloads(stats: Pick<AdminStats, Store>): ChartPoint<Store>[] {
  const all = STORES.flatMap((store) => Object.keys(stats[store].days)).sort();
  if (all.length === 0) return [];
  const points = new Map<string, ChartPoint<Store>>();
  const last = weekOf(all[all.length - 1]);
  for (let week = weekOf(all[0]); week <= last; week = isoDay(Date.parse(week) + 7 * DAY_MS)) {
    points.set(week, { day: week, values: { ios: 0, android: 0 } });
  }
  for (const store of STORES) {
    for (const [day, countries] of Object.entries(stats[store].days)) {
      points.get(weekOf(day))!.values[store] += sum(Object.values(countries));
    }
  }
  return [...points.values()];
}

/** People seen each day, by platform. */
export function dailyPeople(usage: Pick<UsageStats, "days">): ChartPoint<Platform>[] {
  return Object.entries(usage.days)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, people]) => ({
      day,
      values: { ios: people.ios ?? 0, android: people.android ?? 0, web: people.web ?? 0 },
    }));
}

export interface CountryRow {
  /** ISO code, or null for the countries folded together. */
  code: string | null;
  ios: number;
  android: number;
  total: number;
}

/** Downloads by country since the launch, the smallest folded into one row. */
export function topCountries(stats: Pick<AdminStats, Store>, max = 8): CountryRow[] {
  const rows = new Map<string, CountryRow>();
  for (const store of STORES) {
    for (const countries of Object.values(stats[store].days)) {
      for (const [code, n] of Object.entries(countries)) {
        const row = rows.get(code) ?? { code, ios: 0, android: 0, total: 0 };
        row[store] += n;
        row.total += n;
        rows.set(code, row);
      }
    }
  }
  const sorted = [...rows.values()].filter((r) => r.total > 0).sort((a, b) => b.total - a.total);
  if (sorted.length <= max) return sorted;
  const rest = sorted.slice(max - 1);
  return [
    ...sorted.slice(0, max - 1),
    {
      code: null,
      ios: sum(rest.map((r) => r.ios)),
      android: sum(rest.map((r) => r.android)),
      total: sum(rest.map((r) => r.total)),
    },
  ];
}

/** The latest count of devices that have the Android app, or null. */
export function activeDevices(stats: StoreStats): number | null {
  const last = Object.keys(stats.active).sort().pop();
  return last ? stats.active[last] : null;
}

/** Both stores' reviews, the latest first. */
export function allReviews(stats: Pick<AdminStats, "reviews">): StoreReview[] {
  return STORES.flatMap((store) => stats.reviews[store].items).sort((a, b) => b.at - a.at);
}

/** A round top for a chart's axis, and its step: 47 → 60 by 20. */
export function axisOf(max: number): { top: number; step: number } {
  if (max <= 4) return { top: 4, step: 1 };
  const power = 10 ** Math.floor(Math.log10(max / 3));
  const step = [1, 2, 5, 10].map((n) => n * power).find((s) => max / s <= 4)!;
  return { top: Math.ceil(max / step) * step, step };
}
