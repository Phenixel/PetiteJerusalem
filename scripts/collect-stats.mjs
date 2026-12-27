#!/usr/bin/env node
/**
 * Collects once a day what /admin/statistiques shows: downloads and reviews
 * of both stores, active people from PostHog. Written to the `stats`
 * collection, which only the admin reads. Run by
 * .github/workflows/collect-stats.yml, where the store keys already live: no
 * key reaches the browser nor the Cloud Functions.
 *
 *   node scripts/collect-stats.mjs                dry run: says what it read
 *   node scripts/collect-stats.mjs --confirmer    writes to Firestore
 *   … --emulateur                                 into the local emulators
 *
 * Each source stands alone: one that is not configured is skipped, one that
 * fails keeps its last figures and says so on the page, and the run ends in
 * error once the others are done. Setup: docs/statistiques.md.
 */
import { createRequire } from "node:module";
import { gunzipSync } from "node:zlib";
import { createAscClient, findApp } from "./lib/asc-api.mjs";
import {
  appleDownloads,
  appleReview,
  daysBetween,
  decodePlayReport,
  FIRST_DAY,
  isoDay,
  mergeReviews,
  mergeStoreRatings,
  monthsBetween,
  playActiveDevices,
  playInstalls,
  playRating,
  playReview,
  usageOf,
} from "./lib/store-stats.mjs";

const PROJECT_ID = "petite-jerusalem-dev";
const APP_ID = "fr.petitejerusalem.app";
/** Play Console, Download reports, Statistics, "Copy Cloud Storage URI". */
const PLAY_REPORTS_BUCKET = "pubsite_prod_5299097554350633388";
const POSTHOG_URL = "https://eu.posthog.com/api/projects/233968/endpoints/backoffice-usage/run";
/** Pinned: a later edit of the query must not change these figures silently. */
const POSTHOG_ENDPOINT_VERSION = 1;

const apply = process.argv.includes("--confirmer");
const emulator = process.argv.includes("--emulateur");
if (emulator) process.env.FIRESTORE_EMULATOR_HOST = "localhost:8470";

// The admin SDK and Google sign-in of the functions, as scripts/admin.mjs does.
const requireFromFunctions = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp } = requireFromFunctions("firebase-admin/app");
const { getFirestore, FieldValue } = requireFromFunctions("firebase-admin/firestore");
initializeApp({ projectId: PROJECT_ID });
const stats = getFirestore().collection("stats");

const env = (name) => process.env[name]?.trim() || null;
const today = new Date();
const daysAgo = (n) => isoDay(new Date(today.getTime() - n * 86_400_000));
const stored = async (id) => (await stats.doc(id).get()).data() ?? {};

/**
 * Replaces the given fields whole and keeps the others: a plain merge would
 * go into the maps and keep a country a store has since corrected away.
 */
const save = (id, fields) => stats.doc(id).set(fields, { mergeFields: Object.keys(fields) });

let failures = 0;

/**
 * Runs one source: skipped without its settings, isolated when it fails.
 * `failure`: what a source could not read besides the fields it gives. These
 * are saved, and the run still ends in error.
 */
async function source(id, settings, collect) {
  const missing = settings.filter((name) => !env(name));
  if (missing.length) {
    console.log(`${id}: skipped, ${missing.join(", ")} not set`);
    return;
  }
  const failed = (error) => {
    failures++;
    const message = String(error?.message ?? error).slice(0, 500);
    console.error(`${id}: failed, ${message}`);
    return { message, at: FieldValue.serverTimestamp() };
  };
  try {
    const { fields, summary, failure } = await collect();
    console.log(`${id}: ${summary}`);
    const error = failure ? failed(failure) : null;
    if (apply) await save(id, { ...fields, updatedAt: FieldValue.serverTimestamp(), error });
  } catch (error) {
    const fields = { error: failed(error) };
    if (apply) await save(id, fields);
  }
}

const total = (days) =>
  Object.values(days)
    .flatMap((countries) => Object.values(countries))
    .reduce((sum, n) => sum + n, 0);

// ---- App Store ---------------------------------------------------------------

const ASC = ["ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_PRIVATE_KEY"];
async function appStore() {
  const { api, download } = createAscClient({
    keyId: env("ASC_KEY_ID"),
    issuerId: env("ASC_ISSUER_ID"),
    privateKeyPem: env("ASC_PRIVATE_KEY"),
  });
  const app = await findApp(api, APP_ID);
  if (!app) throw new Error(`no App Store app with bundle id ${APP_ID}`);
  return { api, download, appId: app.id };
}

/**
 * One report per day, and only the days not read yet: the first run reads
 * them all since the launch. A day without a single download has no report
 * (404), like a day Apple has not closed yet: past three days, it is a zero.
 */
await source("ios", [...ASC, "ASC_VENDOR_NUMBER"], async () => {
  const { download, appId } = await appStore();
  const days = { ...(await stored("ios")).days };
  for (const day of daysBetween(FIRST_DAY.ios, daysAgo(1))) {
    if (days[day]) continue;
    const query = new URLSearchParams({
      "filter[frequency]": "DAILY",
      "filter[reportType]": "SALES",
      "filter[reportSubType]": "SUMMARY",
      "filter[vendorNumber]": env("ASC_VENDOR_NUMBER"),
      "filter[reportDate]": day,
    });
    const report = await download(`/v1/salesReports?${query}`).catch((error) => {
      if (error.status === 404) return null;
      throw error;
    });
    if (report) days[day] = appleDownloads(gunzipSync(report).toString("utf8"), appId);
    else if (day <= daysAgo(4)) days[day] = {};
  }
  // Zeros are never read again: none is kept if everything reads as zero.
  if (total(days) === 0) throw new Error("no download in any report: check ASC_VENDOR_NUMBER");
  return { fields: { days }, summary: `${total(days)} downloads since ${FIRST_DAY.ios}` };
});

// ---- Play Store --------------------------------------------------------------

const PLAY = ["PLAY_SERVICE_ACCOUNT_JSON"];
async function playRequest(url) {
  const { GoogleAuth } = requireFromFunctions("google-auth-library");
  const auth = new GoogleAuth({
    credentials: JSON.parse(env("PLAY_SERVICE_ACCOUNT_JSON")),
    scopes: [
      "https://www.googleapis.com/auth/androidpublisher",
      "https://www.googleapis.com/auth/devstorage.read_only",
    ],
  });
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${await auth.getAccessToken()}` },
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`${new URL(url).pathname} → ${response.status} ${await response.text()}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

/** One monthly file of the Play Console bucket, or null when there is none. */
async function playReport(kind, month, dimension) {
  const name = `stats/${kind}/${kind}_${APP_ID}_${month}_${dimension}.csv`;
  const file = await playRequest(
    `https://storage.googleapis.com/storage/v1/b/${PLAY_REPORTS_BUCKET}/o/${encodeURIComponent(name)}?alt=media`,
  );
  return file && decodePlayReport(file);
}

/** The monthly files are corrected after the fact: all of them are read again. */
await source("android", PLAY, async () => {
  const { days: known, active: knownActive } = await stored("android");
  const days = { ...known };
  const active = { ...knownActive };
  for (const month of monthsBetween(FIRST_DAY.android, isoDay(today))) {
    const countries = await playReport("installs", month, "country");
    if (countries) Object.assign(days, playInstalls(countries));
    const overview = await playReport("installs", month, "overview");
    if (overview) Object.assign(active, playActiveDevices(overview));
  }
  if (Object.keys(days).length === 0) {
    throw new Error("no install report found: check the bucket and the account's access");
  }
  return { fields: { days, active }, summary: `${total(days)} installs since the launch` };
});

// ---- Ratings and reviews -------------------------------------------------------

/** The public rating of the App Store, storefront by storefront. */
async function appleRating(appId, countries) {
  return mergeStoreRatings(
    await Promise.all(
      countries.map(async (country) => {
        const response = await fetch(
          `https://itunes.apple.com/lookup?id=${appId}&country=${country}`,
        );
        if (!response.ok) return null;
        const app = (await response.json()).results?.[0];
        return app ? { average: app.averageUserRating, count: app.userRatingCount } : null;
      }),
    ),
  );
}

await source("reviewsIos", ASC, async () => {
  const { api, appId } = await appStore();
  const page = await api(
    "GET",
    `/v1/apps/${appId}/customerReviews?sort=-createdDate&limit=200&include=response`,
  );
  const replies = new Map((page.included ?? []).map((r) => [r.id, r.attributes.responseBody]));
  const items = page.data.map((review) =>
    appleReview(review, replies.get(review.relationships?.response?.data?.id)),
  );
  const downloads = (await stored("ios")).days ?? {};
  const countries = new Set(["FR", "IL", "US", "BE", "CH", "CA", "GB"]);
  for (const day of Object.values(downloads)) Object.keys(day).forEach((c) => countries.add(c));
  const rating = await appleRating(
    appId,
    [...countries].filter((c) => /^[A-Z]{2}$/.test(c)),
  );
  return {
    fields: { items, ...(rating ? { rating } : {}) },
    summary: `${items.length} reviews`,
  };
});

await source("reviewsAndroid", PLAY, async () => {
  const list = JSON.parse(
    String(
      (await playRequest(
        `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${APP_ID}/reviews?maxResults=100`,
      )) ?? "{}",
    ),
  );
  const items = mergeReviews(
    (await stored("reviewsAndroid")).items,
    (list.reviews ?? []).map(playReview),
  );
  const fields = { items };
  // The reviews come from another API, with another right: they are kept when
  // the reports answer 403. Google only gives the last week of them.
  let failure = null;
  try {
    // The current month has no file on its first days: look one month back.
    let rating = null;
    for (const month of monthsBetween(daysAgo(35), isoDay(today))) {
      const report = await playReport("ratings", month, "overview");
      rating = (report && playRating(report)) || rating;
    }
    // Once both are read: last month's alone would replace a newer one.
    if (rating) fields.rating = rating;
  } catch (error) {
    failure = error;
  }
  return { fields, summary: `${items.length} reviews`, failure };
});

// ---- PostHog -------------------------------------------------------------------

await source("usage", ["POSTHOG_ENDPOINT_KEY"], async () => {
  const response = await fetch(`${POSTHOG_URL}?version=${POSTHOG_ENDPOINT_VERSION}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env("POSTHOG_ENDPOINT_KEY")}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  if (!response.ok) throw new Error(`PostHog → ${response.status} ${await response.text()}`);
  const { results } = await response.json();
  const usage = usageOf(results);
  return { fields: usage, summary: `${usage.last30.all ?? 0} people over 30 days` };
});

if (!apply) console.log("Dry run: nothing written (--confirmer to write).");
process.exit(failures ? 1 : 0);
