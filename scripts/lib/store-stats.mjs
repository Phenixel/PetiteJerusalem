/**
 * The pure part of scripts/collect-stats.mjs: reading the reports of the two
 * stores and of PostHog, and folding them into the documents of the `stats`
 * collection that /admin/statistiques reads. No network, no Firebase, so the
 * unit tests hold it (src/__tests__/storeStats.test.ts). See
 * docs/statistiques.md.
 */

/** First public day of each app: nothing to ask the stores before it. */
export const FIRST_DAY = { ios: "2026-08-20", android: "2026-07-20" };

/**
 * The App Store counts each download under a product type. Only these are
 * someone getting the app for the first time; 3x are downloads again on
 * another device or after a removal, 7x are updates.
 */
const FIRST_DOWNLOAD_TYPES = new Set(["1", "1F", "1T", "F1"]);

/** « 2026-12-22 », in UTC. */
export const isoDay = (date) => date.toISOString().slice(0, 10);

/** Every day from `first` to `last`, both included. */
export function daysBetween(first, last) {
  const days = [];
  const day = new Date(`${first}T00:00:00Z`);
  while (isoDay(day) <= last) {
    days.push(isoDay(day));
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return days;
}

/** A table with a header line, as a list of objects keyed by lower case title. */
function rowsOf(text, split) {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim());
  if (lines.length === 0) return [];
  const titles = split(lines[0]).map((title) => title.trim().toLowerCase());
  return lines.slice(1).map((line) => {
    const cells = split(line);
    return Object.fromEntries(titles.map((title, i) => [title, (cells[i] ?? "").trim()]));
  });
}

/** A CSV line: Google quotes the cells that hold a comma. */
function splitCsv(line) {
  const cells = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted && char === '"' && line[i + 1] === '"') {
      cell += '"';
      i++;
    } else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) {
      cells.push(cell);
      cell = "";
    } else cell += char;
  }
  return [...cells, cell];
}

const number = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** The value of a column, or an error naming it: a renamed one must not read as zero. */
function column(row, title) {
  if (!(title in row)) {
    throw new Error(`report without its "${title}" column: ${Object.keys(row).join(", ")}`);
  }
  return row[title];
}

/** First downloads by country, from one daily App Store sales report (TSV). */
export function appleDownloads(report, appleId) {
  const countries = {};
  for (const row of rowsOf(report, (line) => line.split("\t"))) {
    if (column(row, "apple identifier") !== appleId) continue;
    if (!FIRST_DOWNLOAD_TYPES.has(column(row, "product type identifier"))) continue;
    const country = column(row, "country code") || "??";
    countries[country] = (countries[country] ?? 0) + number(column(row, "units"));
  }
  return countries;
}

/** A Play Console report: UTF-16 with its byte order mark, or plain UTF-8. */
export function decodePlayReport(buffer) {
  const utf16 = buffer[0] === 0xff && buffer[1] === 0xfe;
  return new TextDecoder(utf16 ? "utf-16le" : "utf-8").decode(buffer);
}

/**
 * New installs by day and country, from an `installs_…_country.csv` report.
 *
 * @returns {Record<string, Record<string, number>>}
 */
export function playInstalls(csv) {
  const days = {};
  for (const row of rowsOf(csv, splitCsv)) {
    const installs = number(column(row, "daily user installs"));
    const day = (days[column(row, "date")] ??= {});
    const country = column(row, "country") || "??";
    if (installs > 0) day[country] = (day[country] ?? 0) + installs;
  }
  return days;
}

/** Devices that have the app, by day, from an `installs_…_overview.csv` report. */
export function playActiveDevices(csv) {
  return Object.fromEntries(
    rowsOf(csv, splitCsv).map((row) => [
      column(row, "date"),
      number(column(row, "active device installs")),
    ]),
  );
}

/** The latest average rating of a `ratings_…_overview.csv` report, or null. */
export function playRating(csv) {
  const rated = rowsOf(csv, splitCsv).filter((row) => number(row["total average rating"]) > 0);
  const last = rated.sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  return last ? { average: number(last["total average rating"]) } : null;
}

/** « 202608 », « 202609 »…: the months of the Play reports, one file each. */
export function monthsBetween(first, last) {
  return [...new Set(daysBetween(first, last).map((day) => day.slice(0, 7).replace("-", "")))];
}

/** The App Store's rating, all storefronts together (each keeps its own). */
export function mergeStoreRatings(storefronts) {
  const rated = storefronts.filter((s) => s && s.count > 0);
  const count = rated.reduce((sum, s) => sum + s.count, 0);
  if (count === 0) return null;
  const total = rated.reduce((sum, s) => sum + s.average * s.count, 0);
  return { average: Math.round((total / count) * 100) / 100, count };
}

/** An App Store review (customerReviews), in the shape the page reads. */
export function appleReview({ id, attributes: a }, reply) {
  return {
    id: `ios-${id}`,
    store: "ios",
    rating: a.rating,
    title: a.title ?? "",
    text: a.body ?? "",
    author: a.reviewerNickname ?? "",
    at: Date.parse(a.createdDate),
    reply: reply ?? "",
  };
}

/**
 * A Play review (reviews.list): the person's comment, then ours if any.
 *
 * @param {{ reviewId: string, authorName?: string, comments?: any[] }} review
 */
export function playReview({ reviewId, authorName, comments = [] }) {
  const user = comments.find((c) => c.userComment)?.userComment ?? {};
  const team = comments.find((c) => c.developerComment)?.developerComment;
  return {
    id: `android-${reviewId}`,
    store: "android",
    rating: user.starRating ?? 0,
    title: "",
    text: (user.text ?? "").trim(),
    author: authorName ?? "",
    at: number(user.lastModified?.seconds) * 1000,
    reply: team?.text?.trim() ?? "",
  };
}

/**
 * The reviews to keep: Google only hands out those of the last week, so the
 * ones already stored stay, and a review read again replaces itself.
 */
export function mergeReviews(stored, fresh) {
  const byId = new Map((stored ?? []).map((review) => [review.id, review]));
  for (const review of fresh) byId.set(review.id, review);
  return [...byId.values()].sort((a, b) => b.at - a.at);
}

/** The rows of the PostHog endpoint (kind, key, platform, people), as a document. */
export function usageOf(rows) {
  const usage = { days: {}, last30: {}, previous30: {} };
  for (const [kind, key, platform, people] of rows) {
    if (kind === "day") (usage.days[key] ??= {})[platform] = number(people);
    else if (kind === "last30" || kind === "previous30") usage[kind][key] = number(people);
  }
  return usage;
}
